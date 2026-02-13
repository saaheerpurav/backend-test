const express = require('express');
const multer = require('multer');
const { supabase } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');
const crypto = require('crypto');
const router = express.Router();

// Configuration
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPE = 'application/pdf';
const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46]; // %PDF
const STORAGE_BUCKET = 'resumes';
const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365; // Signed URL expiry duration

// Configure multer for PDF upload
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== ALLOWED_MIME_TYPE) {
      return cb(new Error('Only PDF files are allowed'), false);
    }
    if (!file.originalname.toLowerCase().endsWith('.pdf')) {
      return cb(new Error('File must have .pdf extension'), false);
    }
    cb(null, true);
  },
});

// Validate PDF magic bytes for security
const validatePDF = (buffer) => {
  return buffer.slice(0, 4).every((byte, index) => byte === PDF_MAGIC_BYTES[index]);
};

// Generate storage path: userId/timestamp_uuid.pdf
const generateStoragePath = (userId) => {
  const timestamp = Date.now();
  const uuid = crypto.randomUUID();
  return `${userId}/${timestamp}_${uuid}.pdf`;
};

// Get profile table based on user role
const _getProfileTable = (role) => {
  if (role === 'guide') { return 'guide_profiles'; }
  if (role === 'scholar') { return 'scholar_profiles'; }
  return null;
};

/**
 * @swagger
 * /api/upload/resume/upload:
 *   post:
 *     summary: Upload PDF resume
 *     tags: [Upload]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               resume:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Resume uploaded successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     resume_url:
 *                       type: string
 *                     file_name:
 *                       type: string
 *       400:
 *         description: Invalid file or format
 *       403:
 *         description: Access denied (Guides/Scholars only)
 *       500:
 *         description: Internal server error
 */
router.post('/resume/upload', authenticateToken, upload.single('resume'), async (req, res) => {
  try {
    const { user } = req;
    const file = req.file;

    console.log('🔍 Upload attempt - User ID:', user.id);
    console.log('🔍 Upload attempt - File:', file ? `${file.originalname} (${file.size} bytes)` : 'No file');

    // Determine user role by checking which profile table has this user
    let userRole = null;
    let profileTable = null;

    // Check if user is a guide
    const { data: guideProfile } = await supabase
      .from('guide_profiles')
      .select('user_id')
      .eq('user_id', user.id)
      .single();

    if (guideProfile) {
      userRole = 'guide';
      profileTable = 'guide_profiles';
    } else {
      // Check if user is a scholar
      const { data: scholarProfile } = await supabase
        .from('scholar_profiles')
        .select('user_id')
        .eq('user_id', user.id)
        .single();

      if (scholarProfile) {
        userRole = 'scholar';
        profileTable = 'scholar_profiles';
      }
    }

    console.log('🔍 Upload attempt - User role:', userRole);
    console.log('🔍 Upload attempt - Profile table:', profileTable);

    // Validate user role
    if (!profileTable) {
      return res.status(403).json({
        success: false,
        error: 'Resume upload is only available for guides and scholars. Please complete your profile setup first.',
      });
    }

    // Validate file upload
    if (!file) {
      return res.status(400).json({
        success: false,
        error: 'No resume file provided',
      });
    }

    // Validate PDF format
    if (!validatePDF(file.buffer)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid PDF file format',
      });
    }

    // Generate storage path
    const storagePath = generateStoragePath(user.id);

    // Get current resume for cleanup
    const { data: currentProfile } = await supabase
      .from(profileTable)
      .select('resume_url')
      .eq('user_id', user.id)
      .single();

    // Upload to Supabase storage
    const { data: _uploadData, error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: ALLOWED_MIME_TYPE,
        upsert: false,
      });

    if (uploadError) {
      console.error('Resume upload failed:', uploadError);
      return res.status(500).json({
        success: false,
        error: 'Failed to upload resume',
      });
    }

    // Get signed URL for private bucket
    const { data: urlData, error: urlError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(storagePath, ONE_YEAR_IN_SECONDS);

    if (urlError) {
      console.error('Failed to generate signed URL:', urlError);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate file URL',
      });
    }

    // Update profile with new resume URL
    const { error: updateError } = await supabase
      .from(profileTable)
      .update({ resume_url: urlData.signedUrl })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('Profile update failed:', updateError);
      return res.status(500).json({
        success: false,
        error: 'Failed to update profile',
      });
    }

    // Cleanup old resume file
    if (currentProfile?.resume_url) {
      try {
        let oldStoragePath = null;

        // Check if it's a full URL or just a path
        if (currentProfile.resume_url.startsWith('http')) {
          // It's a full URL, extract the path
          const urlPath = new URL(currentProfile.resume_url).pathname;
          const pathParts = urlPath.split('/');
          const bucketIndex = pathParts.findIndex(part => part === STORAGE_BUCKET);

          if (bucketIndex !== -1 && bucketIndex < pathParts.length - 1) {
            oldStoragePath = pathParts.slice(bucketIndex + 1).join('/');
          }
        } else {
          // It's already a path
          oldStoragePath = currentProfile.resume_url;
        }

        if (oldStoragePath) {
          await supabase.storage.from(STORAGE_BUCKET).remove([oldStoragePath]);
          console.log('✅ Old resume cleaned up:', oldStoragePath);
        }
      } catch (cleanupError) {
        console.warn('Failed to cleanup old resume:', cleanupError);
        // Don't fail the request for cleanup errors
      }
    }

    // Success response
    res.json({
      success: true,
      data: {
        resume_url: urlData.signedUrl,
        file_name: file.originalname,
        file_size: file.size,
        uploaded_at: new Date().toISOString(),
      },
    });

  } catch (error) {
    console.error('Resume upload error:', error);

    if (error.message.includes('PDF')) {
      return res.status(400).json({
        success: false,
        error: error.message,
      });
    }

    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/upload/resume:
 *   get:
 *     summary: Get current resume
 *     tags: [Upload]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Resume retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     resume_url:
 *                       type: string
 *                     file_name:
 *                       type: string
 *                     download_url:
 *                       type: string
 *       404:
 *         description: No resume found
 *       500:
 *         description: Internal server error
 */
router.get('/resume', authenticateToken, async (req, res) => {
  try {
    const { user } = req;

    console.log('🔍 Get resume attempt - User ID:', user.id);

    // Determine user role by checking which profile table has this user
    let userRole = null;
    let profileTable = null;

    // Check if user is a guide
    const { data: guideProfile } = await supabase
      .from('guide_profiles')
      .select('user_id')
      .eq('user_id', user.id)
      .single();

    if (guideProfile) {
      userRole = 'guide';
      profileTable = 'guide_profiles';
    } else {
      // Check if user is a scholar
      const { data: scholarProfile } = await supabase
        .from('scholar_profiles')
        .select('user_id')
        .eq('user_id', user.id)
        .single();

      if (scholarProfile) {
        userRole = 'scholar';
        profileTable = 'scholar_profiles';
      }
    }

    console.log('🔍 Get resume attempt - User role:', userRole);
    console.log('🔍 Get resume attempt - Profile table:', profileTable);

    // Validate user role
    if (!profileTable) {
      return res.status(403).json({
        success: false,
        error: 'Resume access is only available for guides and scholars. Please complete your profile setup first.',
      });
    }

    // Get user's resume
    const { data: profile, error } = await supabase
      .from(profileTable)
      .select('resume_url')
      .eq('user_id', user.id)
      .single();

    if (error) {
      console.error('❌ Database error fetching resume:', error);
      return res.status(500).json({
        success: false,
        error: 'Database error fetching resume',
      });
    }

    if (!profile?.resume_url) {
      return res.status(404).json({
        success: false,
        error: 'No resume found',
      });
    }

    let resumeUrl = profile.resume_url;
    let fileName = 'resume.pdf';

    // Check if stored value is a path or full URL
    if (!resumeUrl.startsWith('http')) {
      // It's a storage path, generate signed URL
      console.log('📂 Stored value is a path, generating signed URL...');
      const { data: urlData, error: urlError } = await supabase.storage
        .from('resumes')
        .createSignedUrl(resumeUrl, 31536000); // 1 year

      if (urlError) {
        console.error('❌ Failed to generate signed URL:', urlError);
        return res.status(500).json({
          success: false,
          error: 'Failed to generate download URL',
        });
      }

      resumeUrl = urlData.signedUrl;
      console.log('✅ Generated signed URL from path');
    }

    // Extract file name safely
    try {
      const urlPath = new URL(resumeUrl).pathname;
      fileName = urlPath.split('/').pop() || 'resume.pdf';
    } catch (urlError) {
      console.error('⚠️ Error parsing resume URL, using default filename:', urlError);
      // Try to extract filename from the URL string directly
      const pathParts = resumeUrl.split('/');
      if (pathParts.length > 0) {
        const lastPart = pathParts[pathParts.length - 1];
        // Extract filename before query parameters
        fileName = lastPart.split('?')[0] || 'resume.pdf';
      }
    }

    res.json({
      success: true,
      data: {
        resume_url: resumeUrl,
        file_name: fileName,
        download_url: resumeUrl,
      },
    });

  } catch (error) {
    console.error('Resume retrieval error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/upload/resume:
 *   delete:
 *     summary: Delete current resume
 *     tags: [Upload]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Resume deleted successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *       404:
 *         description: No resume found
 *       500:
 *         description: Internal server error
 */
router.delete('/resume', authenticateToken, async (req, res) => {
  try {
    const { user } = req;

    console.log('🔍 Delete resume attempt - User ID:', user.id);

    // Determine user role by checking which profile table has this user
    let userRole = null;
    let profileTable = null;

    // Check if user is a guide
    const { data: guideProfile } = await supabase
      .from('guide_profiles')
      .select('user_id')
      .eq('user_id', user.id)
      .single();

    if (guideProfile) {
      userRole = 'guide';
      profileTable = 'guide_profiles';
    } else {
      // Check if user is a scholar
      const { data: scholarProfile } = await supabase
        .from('scholar_profiles')
        .select('user_id')
        .eq('user_id', user.id)
        .single();

      if (scholarProfile) {
        userRole = 'scholar';
        profileTable = 'scholar_profiles';
      }
    }

    console.log('🔍 Delete resume attempt - User role:', userRole);
    console.log('🔍 Delete resume attempt - Profile table:', profileTable);

    // Validate user role
    if (!profileTable) {
      return res.status(403).json({
        success: false,
        error: 'Resume deletion is only available for guides and scholars. Please complete your profile setup first.',
      });
    }

    // Get current resume
    const { data: profile, error: fetchError } = await supabase
      .from(profileTable)
      .select('resume_url')
      .eq('user_id', user.id)
      .single();

    if (fetchError || !profile?.resume_url) {
      return res.status(404).json({
        success: false,
        error: 'No resume found to delete',
      });
    }

    // Extract storage path - handle both URL and path formats
    let storagePath = null;

    if (profile.resume_url.startsWith('http')) {
      // It's a full URL, extract the path
      try {
        const urlPath = new URL(profile.resume_url).pathname;
        const pathParts = urlPath.split('/');
        const bucketIndex = pathParts.findIndex(part => part === STORAGE_BUCKET);

        if (bucketIndex !== -1 && bucketIndex < pathParts.length - 1) {
          storagePath = pathParts.slice(bucketIndex + 1).join('/');
        }
      } catch (urlError) {
        console.error('❌ Failed to parse resume URL:', urlError);
        return res.status(500).json({
          success: false,
          error: 'Failed to parse resume URL',
        });
      }
    } else {
      // It's already a storage path
      storagePath = profile.resume_url;
    }

    if (storagePath) {
      // Delete from storage
      const { error: deleteError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([storagePath]);

      if (deleteError) {
        console.warn('Failed to delete file from storage:', deleteError);
        // Continue with database update
      } else {
        console.log('✅ Resume file deleted from storage:', storagePath);
      }
    }

    // Clear resume URL in profile
    const { error: updateError } = await supabase
      .from(profileTable)
      .update({ resume_url: null })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('Profile update failed:', updateError);
      return res.status(500).json({
        success: false,
        error: 'Failed to update profile',
      });
    }

    res.json({
      success: true,
      message: 'Resume deleted successfully',
    });

  } catch (error) {
    console.error('Resume deletion error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

// Multer error handling middleware
router.use((error, req, res, _next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        error: 'File too large. Maximum size is 10MB',
      });
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        success: false,
        error: 'Use "resume" field for file upload',
      });
    }
  }

  if (error.message) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }

  res.status(500).json({
    success: false,
    error: 'Upload failed',
  });
});

module.exports = router;