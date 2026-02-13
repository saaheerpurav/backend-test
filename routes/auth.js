const express = require('express');
const { supabase, supabaseAnon } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');
const { authSchemas } = require('../validation/schemas');
const router = express.Router();

/**
 * @swagger
 * /api/auth/send-otp:
 *   post:
 *     summary: Send OTP for authentication
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - contact
 *               - type
 *             properties:
 *               contact:
 *                 type: string
 *                 description: Phone number or email address
 *                 example: "+1234567890"
 *               type:
 *                 type: string
 *                 enum: [phone, email]
 *                 description: Type of contact method
 *     responses:
 *       200:
 *         description: OTP sent successfully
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
 *                   example: OTP sent to your phone
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/send-otp', async (req, res) => {
  try {
    const { error: validationError } = authSchemas.sendOtp.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { type } = req.body;
    const contact = req.body[type]; // Get phone or email based on type

    console.log(`🔐 Sending OTP to ${type}: ${contact}`);

    // Send OTP using Supabase (use anon client for auth operations)
    const { data, error } = await supabaseAnon.auth.signInWithOtp({
      [type]: contact,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: undefined, // Don't redirect for OTP
        data: {
          contact_method: type,
          app_name: 'MentorEDGE',
        },
      },
    });

    if (error) {
      console.error('Supabase OTP error:', error);
      return res.status(400).json({
        success: false,
        error: error.message,
      });
    }

    console.log('✅ OTP sent successfully:', data);
    const hint = type === 'email'
      ? ' It may take a few minutes; check your spam folder if you don\'t see it.'
      : ' It may take a minute to arrive.';
    res.json({
      success: true,
      message: `OTP sent to your ${type}.${hint}`,
      data: {
        contact_method: type,
        masked_contact: type === 'email'
          ? contact.replace(/(.{2})(.*)(@.*)/, '$1***$3')
          : contact.replace(/(\+\d{2})(\d*)(\d{4})/, '$1***$3'),
      },
    });

  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/auth/verify-otp:
 *   post:
 *     summary: Verify OTP and authenticate user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - contact
 *               - type
 *               - otp
 *             properties:
 *               contact:
 *                 type: string
 *                 description: Phone number or email address
 *               type:
 *                 type: string
 *                 enum: [phone, email]
 *               otp:
 *                 type: string
 *                 description: 6-digit OTP code
 *     responses:
 *       200:
 *         description: OTP verified successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       400:
 *         description: Invalid OTP or input
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/verify-otp', async (req, res) => {
  try {
    const { error: validationError } = authSchemas.verifyOtp.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { type, token } = req.body;
    const contact = req.body[type]; // Get phone or email based on type

    console.log(`🔐 Verifying OTP for ${type}: ${contact} with token: ${token}`);

    // Verify OTP using Supabase (use anon client for auth operations)
    const { data, error } = await supabaseAnon.auth.verifyOtp({
      [type]: contact,
      token: token,
      type: type === 'email' ? 'email' : 'sms',
    });

    if (error) {
      console.error('Supabase OTP verification error:', error);
      return res.status(400).json({
        success: false,
        error: error.message || 'Invalid OTP',
      });
    }

    if (!data.user) {
      return res.status(400).json({
        success: false,
        error: 'Verification failed',
      });
    }

    console.log('✅ OTP verified successfully:', data.user.id);

    // Check if user exists in our database
    console.log('🔍 Checking if user exists in database...');
    const { data: existingUser, error: fetchError } = await supabase
      .from('users')
      .select('*')
      .eq('id', data.user.id)
      .single();

    console.log('📋 Database query result:');
    console.log('- existingUser:', existingUser ? 'found' : 'null');
    console.log('- fetchError:', fetchError ? fetchError.code : 'none');

    if (fetchError && fetchError.code !== 'PGRST116') {
      console.error('Database fetch error:', fetchError);
      throw fetchError;
    }

    const isNewUser = !existingUser;
    console.log('🔄 User status:', isNewUser ? 'NEW USER' : 'EXISTING USER');

    // If this is a new user, create them in our users table
    let userProfile = existingUser;
    if (isNewUser) {
      console.log('🆕 Creating new user profile in database...');

      // Determine contact info from auth user
      const phoneNumber = data.user.phone;
      const userEmail = data.user.email || null; // Convert empty string to null (email has UNIQUE constraint)
      const primaryContactType = phoneNumber ? 'phone' : 'email';

      const { data: newUser, error: createError } = await supabase
        .from('users')
        .insert({
          id: data.user.id,
          phone_number: phoneNumber,
          email: userEmail,
          primary_contact_type: primaryContactType,
        })
        .select()
        .single();

      if (createError) {
        console.error('Failed to create user profile:', createError);
        // Continue anyway - user can complete profile later
        userProfile = null;
      } else {
        console.log('✅ User profile created successfully:', newUser.id);
        userProfile = newUser;
      }
    } else {
      console.log('📋 Existing user profile:', userProfile);

      // Update existing user's contact info if needed
      const phoneNumber = data.user.phone;
      const needsPhoneUpdate = phoneNumber && (!userProfile.phone_number || userProfile.phone_number !== phoneNumber);
      const needsContactTypeUpdate = phoneNumber && userProfile.primary_contact_type !== 'phone';

      if (needsPhoneUpdate || needsContactTypeUpdate) {
        console.log('🔄 Updating user contact information...');
        const { data: updatedUser, error: updateError } = await supabase
          .from('users')
          .update({
            phone_number: phoneNumber,
            primary_contact_type: phoneNumber ? 'phone' : userProfile.primary_contact_type || 'email',
          })
          .eq('id', data.user.id)
          .select()
          .single();

        if (!updateError && updatedUser) {
          userProfile = updatedUser;
        }
      }
    }

    // Determine if user needs onboarding based on role and onboarded status
    const needsOnboarding = isNewUser || !userProfile?.role || !userProfile?.onboarded;
    console.log('🎯 Needs onboarding:', needsOnboarding, '(isNewUser:', isNewUser, 'role:', userProfile?.role, 'onboarded:', userProfile?.onboarded, ')');

    res.json({
      success: true,
      message: 'OTP verified successfully',
      data: {
        user: data.user,
        session: data.session,
        is_new_user: isNewUser,
        needs_role_selection: needsOnboarding,
        user_profile: userProfile,
      },
    });

  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/auth/select-role:
 *   post:
 *     summary: Select user role after OTP verification
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - role
 *               - contact
 *               - contact_method
 *             properties:
 *               role:
 *                 type: string
 *                 enum: [student, guide]
 *                 description: User role selection
 *               contact:
 *                 type: string
 *                 description: Phone number or email address
 *               contact_method:
 *                 type: string
 *                 enum: [phone, email]
 *     responses:
 *       200:
 *         description: Role selected successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/select-role', authenticateToken, async (req, res) => {
  try {
    const { error: validationError } = authSchemas.selectRole.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { role } = req.body;
    const userId = req.user.id;
    const now = new Date().toISOString();

    // Contact info from JWT user (set at verify-otp)
    const phone_number = req.user.phone || null;
    const email = req.user.email || null;
    const primary_contact_type = phone_number ? 'phone' : (email ? 'email' : null);
    // Fallback name for users table if it has NOT NULL name (set properly at onboarding)
    const nameFallback = email ? (email.split('@')[0].trim() || 'User') : 'User';

    // Check if user row already exists (e.g. created at verify-otp)
    const { data: existingUser, error: fetchError } = await supabase
      .from('users')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle();

    if (fetchError) {
      console.error('Database fetch error (select-role):', fetchError);
      return res.status(500).json({
        success: false,
        error: 'Failed to create user profile',
      });
    }

    let userProfile;

    if (existingUser) {
      // Update existing row with role
      const updatePayload = {
        role,
      };
      const { data: updated, error: updateError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('id', userId)
        .select()
        .single();

      if (updateError) {
        console.error('Database update error (select-role):', updateError);
        return res.status(400).json({
          success: false,
          error: 'Failed to create user profile',
          details: updateError.message,
          code: updateError.code,
        });
      }
      userProfile = updated;
    } else {
      // Insert new user row. Only columns that exist in users table.
      const insertPayload = {
        id: userId,
        name: nameFallback,
        role,
      };
      if (phone_number) insertPayload.phone_number = phone_number;
      if (email) insertPayload.email = email;
      if (primary_contact_type) insertPayload.primary_contact_type = primary_contact_type;

      const { data: inserted, error: insertError } = await supabase
        .from('users')
        .insert(insertPayload)
        .select()
        .single();

      if (insertError) {
        console.error('Database insert error (select-role):', insertError);
        return res.status(400).json({
          success: false,
          error: 'Failed to create user profile',
          details: insertError.message,
          code: insertError.code,
        });
      }
      userProfile = inserted;
    }

    res.json({
      success: true,
      message: 'Role selected successfully',
      data: {
        user_profile: userProfile,
        needs_onboarding: true,
        role: role,
      },
    });

  } catch (error) {
    console.error('Select role error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/auth/verify-token:
 *   get:
 *     summary: Verify authentication token and return user data
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Token is valid
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       401:
 *         description: Invalid or expired token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.get('/verify-token', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    console.log('🔍 Verify-token: Starting verification for user:', userId);

    // Get user profile from database
    const { data: userProfile, error: fetchError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single();

    if (fetchError) {
      console.error('❌ Verify-token: Failed to fetch user profile:', fetchError);
      // Token is valid but user profile not found
      return res.json({
        success: true,
        message: 'Token is valid',
        data: {
          user: req.user,
          user_profile: null,
          needs_onboarding: true,
        },
      });
    }

    console.log('✅ Verify-token: User profile fetched successfully');

    // Determine if user needs onboarding
    const needsOnboarding = !userProfile?.role || !userProfile?.onboarded;

    res.json({
      success: true,
      message: 'Token is valid',
      data: {
        user: req.user,
        user_profile: userProfile,
        needs_onboarding: needsOnboarding,
      },
    });

  } catch (error) {
    console.error('❌ Verify-token: Token verification error:', error);
    console.error('❌ Verify-token: Error stack:', error.stack);
    console.error('❌ Verify-token: Error details:', JSON.stringify(error, null, 2));
    res.status(500).json({
      success: false,
      error: `Internal server error: ${error.message || 'Unknown error'}`,
    });
  }
});

/**
 * @swagger
 * /api/auth/logout:
 *   post:
 *     summary: Logout user (server-side session cleanup)
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Logged out successfully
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
 *                   example: Logged out successfully
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/logout', authenticateToken, (req, res) => {
  try {
    const userId = req.user.id;

    console.log(`🔓 User ${userId} logging out`);

    // Note: With JWT tokens, we can't invalidate them server-side
    // The client will clear the token from storage
    // In the future, you could implement a token blacklist here

    res.json({
      success: true,
      message: 'Logged out successfully',
    });

  } catch (error) {
    console.error('Logout error:', error);
    // Return success anyway since client will clear token
    res.json({
      success: true,
      message: 'Logged out successfully',
    });
  }
});

/**
 * @swagger
 * /api/auth/complete-onboarding:
 *   post:
 *     summary: Complete user onboarding process
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - full_name
 *             properties:
 *               full_name:
 *                 type: string
 *                 description: User's full name
 *               age:
 *                 type: integer
 *                 minimum: 13
 *                 description: User's age
 *               location:
 *                 type: string
 *                 description: User's location
 *               bio:
 *                 type: string
 *                 description: User's bio
 *     responses:
 *       200:
 *         description: Onboarding completed successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/complete-onboarding', authenticateToken, async (req, res) => {
  try {
    const { error: validationError } = authSchemas.completeOnboarding.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { full_name, age, location, bio } = req.body;
    const userId = req.user.id;

    // Update user profile with onboarding data
    const { data: updatedUser, error: updateError } = await supabase
      .from('users')
      .update({
        full_name: full_name,
        age: age,
        location: location,
        bio: bio,
        status: 'active',
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select()
      .single();

    if (updateError) {
      console.error('Database update error:', updateError);
      return res.status(400).json({
        success: false,
        error: 'Failed to complete onboarding',
      });
    }

    res.json({
      success: true,
      message: 'Onboarding completed successfully',
      data: {
        user_profile: updatedUser,
        is_complete: true,
      },
    });

  } catch (error) {
    console.error('Complete onboarding error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

module.exports = router;
