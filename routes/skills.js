const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const router = express.Router();
const { supabase } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');

// Configuration for skill certificates
const CERT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const CERT_ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
const CERT_STORAGE_BUCKET = 'skill_certificates';

// Configure multer for certificate upload
const certUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CERT_MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    if (!CERT_ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(new Error('Only PDF and image files (JPG, PNG) are allowed'), false);
    }
    cb(null, true);
  },
});

// Generate storage path for certificates: userId/skillId_timestamp_uuid.ext
const generateCertStoragePath = (userId, skillId, originalName) => {
  const timestamp = Date.now();
  const uuid = crypto.randomUUID();
  const ext = originalName.split('.').pop() || 'pdf';
  return `${userId}/${skillId}_${timestamp}_${uuid}.${ext}`;
};

// Validate URL format
const isValidUrl = (urlString) => {
  try {
    const url = new URL(urlString);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * @swagger
 * /api/skills:
 *   get:
 *     summary: Get list of skills with filtering
 *     tags: [Skills]
 *     parameters:
 *       - in: query
 *         name: domain
 *         schema:
 *           type: string
 *       - in: query
 *         name: specialty
 *         schema:
 *           type: string
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Search query
 *     responses:
 *       200:
 *         description: List of skills retrieved successfully
 *       500:
 *         description: Internal server error
 */
router.get('/', async (req, res) => {
  try {
    const { domain, specialty, q } = req.query;
    let query = supabase.from('skills').select('*');

    if (domain) { query = query.eq('domain', domain); }
    if (specialty) { query = query.eq('specialty', specialty); }
    if (q) { query = query.ilike('name', `%${q}%`); }

    const { data, error } = await query.order('name', { ascending: true });
    if (error) { return res.status(500).json({ success: false, error: error.message }); }

    res.json({ success: true, skills: data });
  } catch (err) {
    console.error('GET /api/skills error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

/**
 * @swagger
 * /api/skills/me:
 *   get:
 *     summary: Get user's skill ratings with certificates
 *     tags: [Skills]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User skill ratings retrieved successfully
 *       500:
 *         description: Internal server error
 */
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;

    const { data: ratings, error: ratingsError } = await supabase
      .from('user_skill_ratings')
      .select('id, skill_id, rating, note, certificate_url, created_at, updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (ratingsError) { return res.status(500).json({ success: false, error: ratingsError.message }); }

    const skillIds = ratings.map((r) => r.skill_id);
    let skillsMap = {};
    if (skillIds.length > 0) {
      const { data: skills, error: skillsError } = await supabase.from('skills').select('*').in('id', skillIds);
      if (skillsError) { return res.status(500).json({ success: false, error: skillsError.message }); }
      skillsMap = skills.reduce((acc, s) => { acc[s.id] = s; return acc; }, {});
    }

    const result = ratings.map((r) => ({ ...r, skill: skillsMap[r.skill_id] || null }));

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('GET /api/skills/me error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

/**
 * @swagger
 * /api/skills/certificate:
 *   post:
 *     summary: Upload skill certificate to storage
 *     tags: [Skills]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               certificate:
 *                 type: string
 *                 format: binary
 *               skill_id:
 *                 type: string
 *     responses:
 *       200:
 *         description: Certificate uploaded successfully
 *       400:
 *         description: Invalid file or missing skill_id
 *       500:
 *         description: Internal server error
 */
router.post('/certificate', authenticateToken, certUpload.single('certificate'), async (req, res) => {
  try {
    const userId = req.userId;
    const file = req.file;
    const { skill_id } = req.body;

    console.log('📜 Certificate upload - User:', userId, 'Skill:', skill_id);

    if (!file) {
      return res.status(400).json({ success: false, error: 'No certificate file provided' });
    }

    if (!skill_id) {
      return res.status(400).json({ success: false, error: 'skill_id is required' });
    }

    // Generate storage path
    const storagePath = generateCertStoragePath(userId, skill_id, file.originalname);

    // Upload to Supabase storage
    const { data: _uploadData, error: uploadError } = await supabase.storage
      .from(CERT_STORAGE_BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (uploadError) {
      console.error('❌ Certificate upload failed:', uploadError);
      return res.status(500).json({ success: false, error: 'Failed to upload certificate' });
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from(CERT_STORAGE_BUCKET)
      .getPublicUrl(storagePath);

    console.log('✅ Certificate uploaded:', storagePath);

    res.json({
      success: true,
      data: {
        certificate_url: urlData.publicUrl,
        file_name: file.originalname,
        file_size: file.size,
      },
    });

  } catch (error) {
    console.error('❌ Certificate upload error:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /api/skills/me:
 *   post:
 *     summary: Upsert user's skill ratings (requires certificate for 5-star rating)
 *     tags: [Skills]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: array
 *             items:
 *               type: object
 *               required:
 *                 - skill_id
 *                 - rating
 *               properties:
 *                 skill_id:
 *                   type: string
 *                 rating:
 *                   type: integer
 *                   minimum: 1
 *                   maximum: 5
 *                 note:
 *                   type: string
 *                 certificate_url:
 *                   type: string
 *                   description: Required if rating is 5
 *     responses:
 *       200:
 *         description: Skill ratings updated successfully
 *       400:
 *         description: Invalid input or missing certificate for 5-star rating
 *       500:
 *         description: Internal server error
 */
router.post('/me', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const items = Array.isArray(req.body) ? req.body : [];

    if (items.length === 0) { return res.status(400).json({ success: false, error: 'Empty payload' }); }

    // Fetch existing ratings to check for existing certificates
    const { data: existingRatings } = await supabase
      .from('user_skill_ratings')
      .select('skill_id, certificate_url')
      .eq('user_id', userId);

    const existingCertMap = {};
    if (existingRatings) {
      existingRatings.forEach(r => {
        if (r.certificate_url) {
          existingCertMap[r.skill_id] = r.certificate_url;
        }
      });
    }

    // Validate and normalize
    const toUpsert = [];
    for (const it of items) {
      const skill_id = it.skill_id;
      const rating = parseInt(it.rating, 10);
      const note = it.note || null;
      const certificate_url = it.certificate_url || existingCertMap[skill_id] || null;

      if (!skill_id || Number.isNaN(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ success: false, error: 'Invalid skill_id or rating (must be 1..5)' });
      }

      // Require certificate for 5-star rating
      if (rating === 5 && !certificate_url) {
        return res.status(400).json({
          success: false,
          error: `Certification required for 5-star rating on skill ${skill_id}`,
        });
      }

      // Validate certificate URL format if provided
      if (certificate_url && !isValidUrl(certificate_url)) {
        return res.status(400).json({
          success: false,
          error: `Invalid certificate URL format for skill ${skill_id}. URL must be a valid HTTP/HTTPS URL.`,
        });
      }

      toUpsert.push({
        user_id: userId,
        skill_id,
        rating,
        note,
        certificate_url: rating === 5 ? certificate_url : null, // Only store cert for 5-star
      });
    }

    // Upsert requires unique constraint on (user_id, skill_id)
    const { data, error } = await supabase
      .from('user_skill_ratings')
      .upsert(toUpsert, { onConflict: 'user_id,skill_id' })
      .select();

    if (error) { return res.status(500).json({ success: false, error: error.message }); }

    res.json({ success: true, data });
  } catch (err) {
    console.error('POST /api/skills/me error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// Multer error handling for certificate uploads
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        error: 'File too large. Maximum size is 5MB',
      });
    }
  }

  if (error.message) {
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }

  next(error);
});

module.exports = router;

