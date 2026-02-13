/**
 * Sessions Routes
 * 
 * API endpoints for video session management:
 * - Create and schedule sessions
 * - Get session details
 * - List user's sessions
 * - Cancel sessions
 * - Get join tokens (Twilio Video)
 * - End sessions / kick participants
 * - Recordings via Twilio REST API
 * - Get recording URLs
 */

const express = require('express');
const Joi = require('joi');
const { supabase } = require('../config/supabase');
const { authenticateToken, requireRole } = require('../middleware/auth');
const twilioService = require('../services/twilioService');
const openaiService = require('../services/openaiService');

const router = express.Router();

// ============================================================================
// Validation Schemas
// ============================================================================

const createSessionSchema = Joi.object({
    mentor_id: Joi.string().uuid().required(),
    scheduled_start: Joi.date().iso().required(),
    scheduled_end: Joi.date().iso().required(),
    title: Joi.string().max(255).optional(),
    description: Joi.string().max(2000).optional(),
});

const updateSessionSchema = Joi.object({
    scheduled_start: Joi.date().iso().optional(),
    scheduled_end: Joi.date().iso().optional(),
    title: Joi.string().max(255).optional(),
    description: Joi.string().max(2000).optional(),
});

const createChatMessageSchema = Joi.object({
    message: Joi.string().trim().min(1).max(4000).required(),
    client_message_id: Joi.string().max(128).optional(),
    sent_at: Joi.date().iso().optional(),
});

const createPollSchema = Joi.object({
    question: Joi.string().trim().min(3).max(500).required(),
    options: Joi.array().items(Joi.string().trim().min(1).max(200)).min(2).max(6).required(),
    closes_at: Joi.date().iso().optional(),
});

const castVoteSchema = Joi.object({
    option_index: Joi.number().integer().min(0).required(),
});

const transcriptEventSchema = Joi.object({
    sequence_number: Joi.number().integer().min(0).optional(),
    participant_sid: Joi.string().allow(null, '').optional(),
    participant_identity: Joi.string().allow(null, '').optional(),
    track_sid: Joi.string().allow(null, '').optional(),
    timestamp: Joi.date().iso().optional(),
    partial_results: Joi.boolean().optional(),
    stability: Joi.number().min(0).max(1).optional(),
    language_code: Joi.string().max(16).optional(),
    transcription: Joi.string().trim().min(1).required(),
    type: Joi.string().max(64).optional(),
});

const ingestTranscriptSchema = Joi.object({
    events: Joi.array().items(transcriptEventSchema).min(1).required(),
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Check if user is participant in session
 */
function isSessionParticipant(session, userId) {
    return session.mentor_id === userId || session.mentee_id === userId;
}

/**
 * Check if session is within join window (5 min before to session end)
 */
function isWithinJoinWindow(session) {
    const now = new Date();
    const start = new Date(session.scheduled_start);
    const end = new Date(session.scheduled_end);

    // Allow joining 5 minutes before scheduled start
    const joinWindowStart = new Date(start.getTime() - 5 * 60 * 1000);

    return now >= joinWindowStart && now <= end;
}

/**
 * Build vote totals for a poll from vote rows.
 */
function buildPollVoteTotals(options, votes) {
    const safeOptions = Array.isArray(options) ? options : [];
    const totals = safeOptions.map(() => 0);
    (votes || []).forEach((vote) => {
        const idx = Number(vote.option_index);
        if (Number.isInteger(idx) && idx >= 0 && idx < totals.length) {
            totals[idx] += 1;
        }
    });
    return totals;
}

/**
 * Parse positive integer query value with default and max bounds.
 */
function parsePositiveInt(value, fallback, maxValue) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    if (maxValue && parsed > maxValue) {
        return maxValue;
    }
    return parsed;
}

/**
 * Load a session and ensure the caller is one of the participants.
 */
async function getSessionIfParticipant(sessionId, userId) {
    const { data: session, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('id', sessionId)
        .single();

    if (error || !session) {
        return { session: null, status: 404, error: 'Session not found' };
    }

    if (!isSessionParticipant(session, userId)) {
        return { session: null, status: 403, error: 'You do not have access to this session' };
    }

    return { session, status: 200, error: null };
}


// ============================================================================
// Routes
// ============================================================================

/**
 * @swagger
 * /api/sessions:
 *   post:
 *     summary: Create and schedule a new session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - mentor_id
 *               - scheduled_start
 *               - scheduled_end
 *             properties:
 *               mentor_id:
 *                 type: string
 *                 format: uuid
 *                 description: Guide's user ID
 *               scheduled_start:
 *                 type: string
 *                 format: date-time
 *                 description: Session start time (ISO 8601)
 *               scheduled_end:
 *                 type: string
 *                 format: date-time
 *                 description: Session end time (ISO 8601)
 *               title:
 *                 type: string
 *                 description: Optional session title
 *               description:
 *                 type: string
 *                 description: Optional session description
 *     responses:
 *       201:
 *         description: Session created successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.post('/', authenticateToken, async (req, res) => {
    try {
        // Validate request body
        const { error, value } = createSessionSchema.validate(req.body);
        if (error) {
            return res.status(400).json({
                success: false,
                error: error.details[0].message,
            });
        }

        const menteeId = req.userId;
        const { mentor_id: mentorId, scheduled_start, scheduled_end, title, description } = value;

        // Validate time range
        const startTime = new Date(scheduled_start);
        const endTime = new Date(scheduled_end);

        if (endTime <= startTime) {
            return res.status(400).json({
                success: false,
                error: 'End time must be after start time',
            });
        }

        if (startTime < new Date()) {
            return res.status(400).json({
                success: false,
                error: 'Cannot schedule sessions in the past',
            });
        }

        // Require accepted mentor-mentee connection for video chat (pay-to-use flow)
        const { data: connection } = await supabase
            .from('mentor_mentee_connections')
            .select('id')
            .eq('mentor_id', mentorId)
            .eq('mentee_id', menteeId)
            .eq('status', 'accepted')
            .single();
        if (!connection) {
            return res.status(403).json({
                success: false,
                error: 'Connect with this mentor first from Find a Mentor, then you can schedule video chat.',
            });
        }

        // Create initial session record
        const { data: session, error: insertError } = await supabase
            .from('sessions')
            .insert({
                mentor_id: mentorId,
                mentee_id: menteeId,
                scheduled_start: startTime.toISOString(),
                scheduled_end: endTime.toISOString(),
                title: title || 'MentorEDGE Session',
                description,
                status: 'creating',
                recording_status: 'not_checked',
            })
            .select()
            .single();

        if (insertError) {
            console.error('Session insert error:', insertError);
            return res.status(500).json({
                success: false,
                error: 'Failed to create session',
            });
        }

        // Mark session as scheduled
        // (Twilio rooms are created on-demand when users join)
        const { data: updatedSession, error: updateError } = await supabase
            .from('sessions')
            .update({
                status: 'scheduled',
            })
            .eq('id', session.id)
            .select()
            .single();

        if (updateError) {
            console.error('Session update error:', updateError);
        }

        return res.status(201).json({
            success: true,
            data: updatedSession || session,
            message: 'Session scheduled successfully',
        });

    } catch (err) {
        console.error('Create session error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions:
 *   get:
 *     summary: Get list of user's sessions
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [creating, scheduled, in_progress, completed, cancelled]
 *         description: Filter by session status
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *           enum: [mentor, mentee]
 *         description: Filter by user's role in session
 *       - in: query
 *         name: upcoming
 *         schema:
 *           type: boolean
 *         description: Only show upcoming sessions
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Maximum number of sessions to return
 *     responses:
 *       200:
 *         description: List of sessions
 *       401:
 *         description: Unauthorized
 */
router.get('/', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;
        const { status, role, upcoming, limit = 20 } = req.query;

        let query = supabase
            .from('sessions')
            .select('*')
            .order('scheduled_start', { ascending: true })
            .limit(parseInt(limit, 10));

        // Filter by user participation
        if (role === 'mentor') {
            query = query.eq('mentor_id', userId);
        } else if (role === 'mentee') {
            query = query.eq('mentee_id', userId);
        } else {
            query = query.or(`mentor_id.eq.${userId},mentee_id.eq.${userId}`);
        }

        // Filter by status
        if (status) {
            query = query.eq('status', status);
        }

        // Filter upcoming + ongoing: include sessions that haven't ended yet
        if (upcoming === 'true') {
            query = query
                .gte('scheduled_end', new Date().toISOString())
                .in('status', ['scheduled', 'in_progress']);
        }

        const { data: sessions, error } = await query;

        if (error) {
            console.error('Sessions fetch error:', error);
            return res.status(500).json({
                success: false,
                error: 'Failed to fetch sessions',
            });
        }

        // Enrich sessions with participant names from profile tables
        let enrichedSessions = sessions || [];
        if (enrichedSessions.length > 0) {
            const mentorIds = [...new Set(enrichedSessions.map(s => s.mentor_id).filter(Boolean))];
            const menteeIds = [...new Set(enrichedSessions.map(s => s.mentee_id).filter(Boolean))];

            // Fetch guide names from guide_profiles
            const { data: guideProfiles } = await supabase
                .from('guide_profiles')
                .select('user_id, full_name')
                .in('user_id', mentorIds);

            // Fetch scholar names from scholar_profiles
            const { data: scholarProfiles } = await supabase
                .from('scholar_profiles')
                .select('user_id, full_name')
                .in('user_id', menteeIds);

            const guideMap = {};
            (guideProfiles || []).forEach(p => {
                guideMap[p.user_id] = p.full_name || null;
            });

            const scholarMap = {};
            (scholarProfiles || []).forEach(p => {
                scholarMap[p.user_id] = p.full_name || null;
            });

            enrichedSessions = enrichedSessions.map(s => ({
                ...s,
                mentor_name: guideMap[s.mentor_id] || 'Guide',
                mentee_name: scholarMap[s.mentee_id] || 'Scholar',
            }));
        }

        return res.json({
            success: true,
            data: enrichedSessions,
            count: enrichedSessions.length,
        });

    } catch (err) {
        console.error('List sessions error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

// ============================================================================
// GET /api/sessions/stats - Get session stats for the authenticated user
// ============================================================================
router.get('/stats', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;

        // Fetch ALL sessions where user is a participant
        const { data: allSessions, error: sessionsError } = await supabase
            .from('sessions')
            .select('status, scheduled_start, scheduled_end')
            .or(`mentor_id.eq.${userId},mentee_id.eq.${userId}`);

        if (sessionsError) {
            console.error('Stats sessions error:', sessionsError);
        }

        const sessionList = allSessions || [];
        const now = new Date();
        const completedSessions = sessionList.filter(s => {
            if (s.status === 'completed') return true;
            // If end time is in the past and not cancelled, treat as completed
            if (s.status !== 'cancelled' && s.scheduled_end && new Date(s.scheduled_end) < now) return true;
            return false;
        });
        const scheduledSessions = sessionList.filter(s => {
            if (s.status === 'cancelled') return false;
            if (s.status === 'completed') return false;
            // Only upcoming if end time is in the future
            if (s.scheduled_end && new Date(s.scheduled_end) < now) return false;
            return true;
        });
        const cancelledSessions = sessionList.filter(s => s.status === 'cancelled');

        // Calculate total hours from completed sessions
        let totalHours = 0;
        completedSessions.forEach(s => {
            if (s.scheduled_start && s.scheduled_end) {
                const start = new Date(s.scheduled_start);
                const end = new Date(s.scheduled_end);
                totalHours += (end - start) / (1000 * 60 * 60);
            }
        });

        // Count expert consultations (qa_questions asked by user)
        const { count: expertCount, error: qaError } = await supabase
            .from('qa_questions')
            .select('id', { count: 'exact', head: true })
            .eq('asker_id', userId);

        if (qaError) {
            console.error('Stats QA error:', qaError);
        }

        return res.json({
            success: true,
            data: {
                mockVivas: completedSessions.length,
                doubtSessions: 0,
                expertConsultations: expertCount || 0,
                hoursEngaged: Math.round(totalHours * 10) / 10,
                scheduledSessions: scheduledSessions.length,
                cancelledSessions: cancelledSessions.length,
                totalSessions: sessionList.length,
            },
        });

    } catch (err) {
        console.error('Stats error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions/{id}:
 *   get:
 *     summary: Get session details
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *     responses:
 *       200:
 *         description: Session details
 *       403:
 *         description: Not authorized to view this session
 *       404:
 *         description: Session not found
 */
router.get('/:id', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;
        const sessionId = req.params.id;

        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', sessionId)
            .single();

        if (error || !session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found',
            });
        }

        // Check authorization
        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({
                success: false,
                error: 'Not authorized to view this session',
            });
        }

        // Add joinability and recording availability info
        const canJoin = isWithinJoinWindow(session) &&
            ['scheduled', 'in_progress'].includes(session.status);
        const recordingAvailable = session.recording_status === 'uploaded' &&
            (session.recording_url || session.recording_storage_uri);

        return res.json({
            success: true,
            data: {
                ...session,
                canJoin,
                recordingAvailable,
            },
        });

    } catch (err) {
        console.error('Get session error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/join-token:
 *   post:
 *     summary: Get Twilio Video token to join session
 *     description: >
 *       Returns a Twilio join token for the session participant.
 *       When recording enforcement is enabled (`TWILIO_ENFORCE_RECORDING=true` or production default),
 *       this endpoint fails if recording rules cannot be applied before token issuance.
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *     responses:
 *       200:
 *         description: Join token for video session
 *       403:
 *         description: Not authorized or not within join window
 *       404:
 *         description: Session not found
 */
router.post('/:id/join-token', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;
        const sessionId = req.params.id;

        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', sessionId)
            .single();

        if (error || !session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found',
            });
        }

        // Check authorization
        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({
                success: false,
                error: 'Not authorized to join this session',
            });
        }

        // Check session status
        if (session.status === 'cancelled') {
            return res.status(400).json({
                success: false,
                error: 'Session has been cancelled',
            });
        }

        if (session.status === 'completed') {
            return res.status(400).json({
                success: false,
                error: 'Session has already ended',
            });
        }

        // Check join window
        if (!isWithinJoinWindow(session)) {
            return res.status(403).json({
                success: false,
                error: 'Session is not available to join yet. You can join 5 minutes before the scheduled start time.',
                data: {
                    scheduled_start: session.scheduled_start,
                    scheduled_end: session.scheduled_end
                }
            });
        }

        // Twilio Room Name (stable)
        const roomName = `session_${session.id}`;

        // Ensure room exists (idempotent)
        try {
            await twilioService.createRoom(roomName);
        } catch (roomError) {
            console.error('Failed to ensure Twilio room:', roomError);
            // Fallback: Client might still be able to join if room auto-creation is enabled on Twilio Console
            // But we prefer explicit creation.
        }

        // Enforce server-side recording rules so sessions are automatically recorded.
        // - Production: strict enforcement (join fails if recording cannot be enabled)
        // - Non-production: strict only when TWILIO_ENFORCE_RECORDING=true
        const recordingOptOut = process.env.TWILIO_ENFORCE_RECORDING === 'false';
        const strictRecordingEnforcement = process.env.NODE_ENV === 'production' || process.env.TWILIO_ENFORCE_RECORDING === 'true';
        if (!recordingOptOut) {
            try {
                const roomNameOrSid = session.twilio_room_sid || roomName;
                await twilioService.updateRecordingRules(roomNameOrSid, [{ type: 'include', all: true }]);
            } catch (recordingError) {
                console.error('Failed to enforce automatic recording rules:', recordingError);
                if (strictRecordingEnforcement) {
                    return res.status(500).json({
                        success: false,
                        error: 'Unable to enable mandatory session recording. Please retry in a moment.',
                    });
                }
            }
        }

        // Generate Token
        try {
            const { token, expiresAt } = twilioService.generateToken(userId, roomName);

            // Fetch participant names for display
            const participantIds = [session.mentor_id, session.mentee_id];
            const { data: participants } = await supabase
                .from('users')
                .select('id, full_name, email')
                .in('id', participantIds);

            const mentorInfo = participants?.find(p => p.id === session.mentor_id);
            const menteeInfo = participants?.find(p => p.id === session.mentee_id);

            return res.json({
                success: true,
                data: {
                    sessionId: session.id,
                    roomName,
                    token,
                    expiresAt,
                    participantRole: session.mentor_id === userId ? 'guide' : 'scholar',
                    participants: {
                        mentor: {
                            id: session.mentor_id,
                            name: mentorInfo?.full_name || mentorInfo?.email || 'Guide',
                            role: 'guide',
                        },
                        mentee: {
                            id: session.mentee_id,
                            name: menteeInfo?.full_name || menteeInfo?.email || 'Scholar',
                            role: 'scholar',
                        },
                    },
                },
            });
        } catch (tokenError) {
            console.error('Failed to generate Twilio token:', tokenError);
            return res.status(500).json({
                success: false,
                error: 'Failed to generate video access token. Check server configuration.',
            });
        }

    } catch (err) {
        console.error('Get join token error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/cancel:
 *   patch:
 *     summary: Cancel a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason:
 *                 type: string
 *                 description: Cancellation reason
 *     responses:
 *       200:
 *         description: Session cancelled
 *       403:
 *         description: Not authorized to cancel this session
 *       404:
 *         description: Session not found
 */
router.patch('/:id/cancel', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;
        const sessionId = req.params.id;
        const { reason } = req.body;

        // Fetch session
        const { data: session, error: fetchError } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', sessionId)
            .single();

        if (fetchError || !session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found',
            });
        }

        // Check authorization
        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({
                success: false,
                error: 'Not authorized to cancel this session',
            });
        }

        // Check if already cancelled or completed
        if (session.status === 'cancelled') {
            return res.status(400).json({
                success: false,
                error: 'Session is already cancelled',
            });
        }

        if (session.status === 'completed') {
            return res.status(400).json({
                success: false,
                error: 'Cannot cancel a completed session',
            });
        }

        // Update session status
        const { data: updatedSession, error: updateError } = await supabase
            .from('sessions')
            .update({
                status: 'cancelled',
                description: reason
                    ? `${session.description || ''}\n\n[Cancelled: ${reason}]`
                    : session.description,
            })
            .eq('id', sessionId)
            .select()
            .single();

        if (updateError) {
            console.error('Session update error:', updateError);
            return res.status(500).json({
                success: false,
                error: 'Failed to cancel session',
            });
        }

        return res.json({
            success: true,
            data: updatedSession,
            message: 'Session cancelled successfully',
        });

    } catch (err) {
        console.error('Cancel session error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/recording:
 *   get:
 *     summary: Get session recording URL
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Session ID
 *     responses:
 *       200:
 *         description: Recording URL
 *       403:
 *         description: Not authorized to view this recording
 *       404:
 *         description: Session or recording not found
 */
router.get('/:id/recording', authenticateToken, async (req, res) => {
    try {
        const userId = req.userId;
        const sessionId = req.params.id;

        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', sessionId)
            .single();

        if (error || !session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found',
            });
        }

        // Check authorization
        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({
                success: false,
                error: 'Not authorized to view this recording',
            });
        }

        const { data: latestRecording } = await supabase
            .from('session_recordings')
            .select('*')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (latestRecording?.recording_sid) {
            try {
                const mediaUrl = await twilioService.getRecordingMediaUrl(latestRecording.recording_sid);
                return res.json({
                    success: true,
                    data: {
                        recordingSid: latestRecording.recording_sid,
                        status: latestRecording.status,
                        durationSec: latestRecording.duration_sec || null,
                        mediaUrl,
                        source: 'twilio',
                    },
                });
            } catch (twilioErr) {
                console.error('Failed to resolve Twilio recording media URL:', twilioErr.message);
            }
        }

        return res.status(404).json({
            success: false,
            error: 'Recording not available',
            recordingStatus: session.recording_status,
        });

    } catch (err) {
        console.error('Get recording error:', err);
        return res.status(500).json({
            success: false,
            error: 'Internal server error',
        });
    }
});

/**
 * @swagger
 * /api/sessions/config/status:
 *   get:
 *     summary: Check video session configuration status
 *     tags: [Sessions]
 *     responses:
 *       200:
 *         description: Configuration status
 */
router.get('/config/status', (req, res) => {
    const twilioConfigured = !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_API_KEY && process.env.TWILIO_API_SECRET);

    return res.json({
        success: true,
        data: {
            videoConfigured: twilioConfigured,
            message: twilioConfigured
                ? 'Twilio Video is configured and ready'
                : 'Twilio Video is not configured',
        },
    });
});

// ============================================================================
// Active Session Controls
// ============================================================================

/**
 * @swagger
 * /api/sessions/{id}/active:
 *   get:
 *     summary: Get active session status
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/active', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({ success: false, error: 'Access denied' });
        }

        let isActive = false;
        try {
            // Try checking the actual Twilio Room status
            const roomName = `session_${session.id}`;
            const room = await twilioService.getRoom(roomName);
            isActive = room && room.status === 'in-progress';
        } catch (e) {
            // Room may not exist yet — fall back to time-based check
            const now = new Date();
            const start = new Date(session.scheduled_start);
            const end = new Date(session.scheduled_end);
            isActive = now >= start && now <= end && ['scheduled', 'in_progress'].includes(session.status);
        }

        return res.json({
            success: true,
            data: { isActive },
        });
    } catch (err) {
        console.error('Get active session error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/end:
 *   post:
 *     summary: End an active session by completing the Twilio Room
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/end', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        // Only guide can end the session
        if (session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can end the session' });
        }

        // End the Twilio Room (force-complete disconnects all participants)
        const roomName = `session_${session.id}`;
        try {
            await twilioService.endRoom(roomName);
        } catch (roomErr) {
            // Room may already be completed or never created — that's OK
            console.warn('Could not end Twilio room (may already be ended):', roomErr.message);
        }

        // Update session status
        await supabase
            .from('sessions')
            .update({ status: 'completed', updated_at: new Date().toISOString() })
            .eq('id', id);

        return res.json({
            success: true,
            message: 'Session ended successfully',
        });
    } catch (err) {
        console.error('End session error:', err);
        return res.status(500).json({ success: false, error: 'Failed to end session' });
    }
});

// ============================================================================
// Recordings API (Twilio Video Recordings)
// ============================================================================

/**
 * @swagger
 * /api/sessions/{id}/recordings:
 *   get:
 *     summary: List Twilio recordings for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/recordings', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        if (!isSessionParticipant(session, userId)) {
            return res.status(403).json({ success: false, error: 'Access denied' });
        }

        const { data: persistedRecordings, error: persistedError } = await supabase
            .from('session_recordings')
            .select('*')
            .eq('session_id', id)
            .order('created_at', { ascending: false });

        if (!persistedError && persistedRecordings && persistedRecordings.length > 0) {
            return res.json({
                success: true,
                data: {
                    recordings: persistedRecordings.map((r) => ({
                        sid: r.recording_sid,
                        duration: r.duration_sec,
                        size: r.size_bytes,
                        type: r.kind,
                        codec: r.codec,
                        status: r.status,
                        dateCreated: r.created_at,
                    })),
                },
            });
        }

        // Fallback: fetch live from Twilio if metadata is not persisted yet
        const roomName = `session_${session.id}`;
        try {
            const room = await twilioService.getRoom(roomName);
            const recordings = await twilioService.listRecordings(room.sid);
            return res.json({
                success: true,
                data: {
                    recordings: recordings.map((r) => ({
                        sid: r.sid,
                        duration: r.duration,
                        size: r.size,
                        type: r.type,
                        codec: r.codec,
                        status: r.status,
                        dateCreated: r.dateCreated,
                    })),
                    source: 'twilio-live',
                },
            });
        } catch (roomErr) {
            return res.json({
                success: true,
                data: { recordings: [], message: 'No recordings found for this session' },
            });
        }
    } catch (err) {
        console.error('Get recordings error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/recording/start:
 *   post:
 *     summary: Enable recording for a session (Twilio Recording Rules)
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/recording/start', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        // Only guide can start recording
        if (session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can start recording' });
        }

        const roomNameOrSid = session.twilio_room_sid || `session_${session.id}`;
        await twilioService.updateRecordingRules(roomNameOrSid, [{ type: 'include', all: true }]);

        await supabase
            .from('sessions')
            .update({ recording_status: 'recording', updated_at: new Date().toISOString() })
            .eq('id', session.id);

        return res.json({
            success: true,
            message: 'Recording started via Twilio Recording Rules.',
        });
    } catch (err) {
        console.error('Start recording error:', err);
        return res.status(500).json({ success: false, error: 'Failed to start recording' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/recording/stop:
 *   post:
 *     summary: Stop recording for a session (Twilio Recording Rules)
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/recording/stop', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        // Only guide can stop recording
        if (session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can stop recording' });
        }

        const roomNameOrSid = session.twilio_room_sid || `session_${session.id}`;
        await twilioService.updateRecordingRules(roomNameOrSid, [{ type: 'exclude', all: true }]);

        await supabase
            .from('sessions')
            .update({ recording_status: 'not_checked', updated_at: new Date().toISOString() })
            .eq('id', session.id);

        return res.json({
            success: true,
            message: 'Recording stopped via Twilio Recording Rules.',
        });
    } catch (err) {
        console.error('Stop recording error:', err);
        return res.status(500).json({ success: false, error: 'Failed to stop recording' });
    }
});

// ============================================================================
// Session Chat
// ============================================================================

/**
 * @swagger
 * /api/sessions/{id}/chat:
 *   get:
 *     summary: Get chat messages for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/chat', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;
        const limit = parsePositiveInt(req.query.limit, 50, 200);
        const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        let query = supabase
            .from('session_chat_messages')
            .select('id, session_id, sender_id, message, client_message_id, sent_at, created_at')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: false })
            .limit(limit + 1);

        if (cursor) {
            query = query.lt('created_at', cursor);
        }

        const { data: rows, error } = await query;
        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to load chat messages' });
        }

        const messages = rows || [];
        const hasMore = messages.length > limit;
        const page = hasMore ? messages.slice(0, limit) : messages;
        const ordered = page.reverse();

        return res.json({
            success: true,
            data: {
                messages: ordered,
                nextCursor: hasMore ? page[page.length - 1].created_at : null,
            },
        });
    } catch (err) {
        console.error('Get session chat error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/chat:
 *   post:
 *     summary: Add chat message to a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/chat', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;

        const { error: validationError, value } = createChatMessageSchema.validate(req.body);
        if (validationError) {
            return res.status(400).json({ success: false, error: validationError.details[0].message });
        }

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const payload = {
            session_id: sessionId,
            sender_id: userId,
            message: value.message,
            client_message_id: value.client_message_id || null,
            sent_at: value.sent_at || null,
        };

        const { data, error } = await supabase
            .from('session_chat_messages')
            .insert(payload)
            .select('*')
            .single();

        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to persist chat message' });
        }

        return res.status(201).json({
            success: true,
            data,
        });
    } catch (err) {
        console.error('Create session chat message error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/transcript:
 *   get:
 *     summary: Get transcript for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/transcript', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;
        const includePartials = req.query.include_partials === 'true';
        const minStabilityRaw = req.query.min_stability;
        const minStability = minStabilityRaw !== undefined
            ? Number.parseFloat(minStabilityRaw)
            : null;

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        let query = supabase
            .from('session_transcripts')
            .select('id, sequence_number, participant_sid, track_sid, timestamp_utc, partial_results, stability, language_code, transcription, created_at')
            .eq('session_id', sessionId)
            .order('timestamp_utc', { ascending: true });

        if (!includePartials) {
            query = query.eq('partial_results', false);
        }
        if (Number.isFinite(minStability)) {
            query = query.gte('stability', minStability);
        }

        const { data: rows, error } = await query;
        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to load transcript' });
        }

        const segments = rows || [];
        return res.json({
            success: true,
            data: {
                segments,
                transcript: segments.map((s) => s.transcription).join(' ').trim(),
            },
        });
    } catch (err) {
        console.error('Get transcript error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/transcript/events:
 *   post:
 *     summary: Ingest transcript events for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/transcript/events', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;

        const { error: validationError, value } = ingestTranscriptSchema.validate(req.body);
        if (validationError) {
            return res.status(400).json({ success: false, error: validationError.details[0].message });
        }

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const nowIso = new Date().toISOString();
        const rows = value.events.map((evt, idx) => ({
            session_id: sessionId,
            participant_sid: evt.participant_sid || evt.participant_identity || null,
            track_sid: evt.track_sid || 'unknown',
            sequence_number: Number.isInteger(evt.sequence_number) ? evt.sequence_number : idx + 1,
            timestamp_utc: evt.timestamp || nowIso,
            partial_results: !!evt.partial_results,
            stability: Number.isFinite(evt.stability) ? evt.stability : null,
            language_code: evt.language_code || null,
            transcription: evt.transcription,
            raw_json: evt,
        }));

        const { error } = await supabase
            .from('session_transcripts')
            .upsert(rows, { onConflict: 'session_id,track_sid,sequence_number' });

        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to ingest transcript events' });
        }

        return res.status(202).json({
            success: true,
            data: { ingested: rows.length },
        });
    } catch (err) {
        console.error('Ingest transcript events error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

// ============================================================================
// AI Summary, Kick Participant, Polls
// ============================================================================

/**
 * @swagger
 * /api/sessions/{id}/summary:
 *   post:
 *     summary: Trigger AI summary generation
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/summary', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;
        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const session = access.session;
        const { data: transcriptRows, error: transcriptError } = await supabase
            .from('session_transcripts')
            .select('transcription, partial_results, stability, timestamp_utc')
            .eq('session_id', sessionId)
            .eq('partial_results', false)
            .order('timestamp_utc', { ascending: true });

        if (transcriptError) {
            return res.status(500).json({ success: false, error: 'Failed to load transcript for summary' });
        }

        let segments = transcriptRows || [];
        if (segments.length === 0) {
            const { data: fallbackRows } = await supabase
                .from('session_transcripts')
                .select('transcription, partial_results, stability, timestamp_utc')
                .eq('session_id', sessionId)
                .eq('partial_results', true)
                .gte('stability', 0.9)
                .order('timestamp_utc', { ascending: true });
            segments = fallbackRows || [];
        }

        if (segments.length === 0) {
            return res.status(400).json({ success: false, error: 'No transcript data found to generate summary' });
        }

        const transcriptText = segments
            .map((r) => r.transcription)
            .join(' ')
            .trim()
            .slice(0, 12000);

        const title = session.title || 'MentorEDGE session';
        let summaryText = '';
        let source = 'fallback';
        let model = null;

        if (openaiService.isOpenAIConfigured()) {
            try {
                const completion = await openaiService.generateChatCompletion([
                    {
                        role: 'system',
                        content: 'You are an academic mentor assistant. Produce concise, structured session summaries with key takeaways and action items.',
                    },
                    {
                        role: 'user',
                        content: `Create a concise summary for this session.\n\nSession title: ${title}\n\nTranscript:\n${transcriptText}`,
                    },
                ], {
                    model: 'gpt-4',
                    temperature: 0.3,
                    max_tokens: 600,
                });
                summaryText = completion.content || '';
                source = 'openai';
                model = 'gpt-4';
            } catch (openaiErr) {
                console.warn('OpenAI summary generation failed; using fallback summary:', openaiErr.message);
            }
        }

        if (!summaryText) {
            const preview = transcriptText.slice(0, 800);
            summaryText = `Summary for "${title}": ${preview}${transcriptText.length > 800 ? '...' : ''}`;
        }

        const { data: savedSummary, error: saveError } = await supabase
            .from('session_summaries')
            .upsert({
                session_id: sessionId,
                summary_text: summaryText,
                action_items_json: [],
                risks_json: [],
                source,
                model,
                generated_at: new Date().toISOString(),
                created_by: userId,
                updated_at: new Date().toISOString(),
            }, { onConflict: 'session_id' })
            .select('*')
            .single();

        if (saveError) {
            return res.status(500).json({ success: false, error: 'Failed to store session summary' });
        }

        return res.json({
            success: true,
            data: {
                summary: savedSummary.summary_text,
                generatedAt: savedSummary.generated_at,
                source: savedSummary.source,
                model: savedSummary.model,
            },
        });
    } catch (err) {
        console.error('Generate summary error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/summary:
 *   get:
 *     summary: Get AI summary for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/summary', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;
        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const { data: summary, error } = await supabase
            .from('session_summaries')
            .select('*')
            .eq('session_id', sessionId)
            .maybeSingle();

        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to load session summary' });
        }
        if (!summary) {
            return res.status(404).json({ success: false, error: 'Summary not found' });
        }

        return res.json({
            success: true,
            data: {
                summary: summary.summary_text,
                generatedAt: summary.generated_at,
                source: summary.source,
                model: summary.model,
            },
        });
    } catch (err) {
        console.error('Get summary error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/kick:
 *   post:
 *     summary: Kick a participant from an active Twilio Room
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/kick', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { participantSid } = req.body;
        const userId = req.userId;

        if (!participantSid) {
            return res.status(400).json({ success: false, error: 'participantSid is required' });
        }

        // Get session
        const { data: session, error } = await supabase
            .from('sessions')
            .select('*')
            .eq('id', id)
            .single();

        if (error || !session) {
            return res.status(404).json({ success: false, error: 'Session not found' });
        }

        // Only guide can kick participants
        if (session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can kick participants' });
        }

        const roomName = `session_${session.id}`;
        await twilioService.kickParticipant(roomName, participantSid);

        return res.json({
            success: true,
            message: 'Participant removed from session',
        });
    } catch (err) {
        console.error('Kick participant error:', err);
        return res.status(500).json({ success: false, error: 'Failed to kick participant' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/poll:
 *   get:
 *     summary: List polls for a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id/poll', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;
        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const { data: polls, error: pollsError } = await supabase
            .from('session_polls')
            .select('*')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: false });

        if (pollsError) {
            return res.status(500).json({ success: false, error: 'Failed to load polls' });
        }

        const pollIds = (polls || []).map((p) => p.id);
        let votes = [];
        if (pollIds.length > 0) {
            const { data: voteRows } = await supabase
                .from('session_poll_votes')
                .select('poll_id, voter_id, option_index')
                .in('poll_id', pollIds);
            votes = voteRows || [];
        }

        const voteMap = {};
        votes.forEach((v) => {
            if (!voteMap[v.poll_id]) {
                voteMap[v.poll_id] = [];
            }
            voteMap[v.poll_id].push(v);
        });

        const data = (polls || []).map((poll) => {
            const options = Array.isArray(poll.options_json) ? poll.options_json : [];
            const pollVotes = voteMap[poll.id] || [];
            const myVote = pollVotes.find((v) => v.voter_id === userId);
            return {
                ...poll,
                totals: buildPollVoteTotals(options, pollVotes),
                my_vote: myVote ? myVote.option_index : null,
                vote_count: pollVotes.length,
            };
        });

        return res.json({ success: true, data });
    } catch (err) {
        console.error('Get polls error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

/**
 * @swagger
 * /api/sessions/{id}/poll:
 *   post:
 *     summary: Create a poll in a session
 *     tags: [Sessions]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/poll', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.userId;

        const { error: validationError, value } = createPollSchema.validate(req.body);
        if (validationError) {
            return res.status(400).json({ success: false, error: validationError.details[0].message });
        }

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        if (access.session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can create polls' });
        }

        const options = value.options.map((o) => o.trim());
        const { data: poll, error } = await supabase
            .from('session_polls')
            .insert({
                session_id: sessionId,
                created_by: userId,
                question: value.question.trim(),
                options_json: options,
                status: 'open',
                closes_at: value.closes_at || null,
            })
            .select('*')
            .single();

        if (error) {
            return res.status(500).json({ success: false, error: 'Failed to create poll' });
        }

        return res.status(201).json({
            success: true,
            data: {
                ...poll,
                totals: options.map(() => 0),
                vote_count: 0,
            },
        });
    } catch (err) {
        console.error('Create poll error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

router.post('/:id/poll/:pollId/vote', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const pollId = req.params.pollId;
        const userId = req.userId;

        const { error: validationError, value } = castVoteSchema.validate(req.body);
        if (validationError) {
            return res.status(400).json({ success: false, error: validationError.details[0].message });
        }

        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        const { data: poll, error: pollError } = await supabase
            .from('session_polls')
            .select('*')
            .eq('id', pollId)
            .eq('session_id', sessionId)
            .single();

        if (pollError || !poll) {
            return res.status(404).json({ success: false, error: 'Poll not found' });
        }
        if (poll.status !== 'open') {
            return res.status(400).json({ success: false, error: 'Poll is closed' });
        }

        const options = Array.isArray(poll.options_json) ? poll.options_json : [];
        if (value.option_index < 0 || value.option_index >= options.length) {
            return res.status(400).json({ success: false, error: 'Invalid poll option index' });
        }

        const { error: voteError } = await supabase
            .from('session_poll_votes')
            .upsert({
                poll_id: poll.id,
                session_id: sessionId,
                voter_id: userId,
                option_index: value.option_index,
                updated_at: new Date().toISOString(),
            }, { onConflict: 'poll_id,voter_id' });

        if (voteError) {
            return res.status(500).json({ success: false, error: 'Failed to submit vote' });
        }

        const { data: voteRows, error: votesError } = await supabase
            .from('session_poll_votes')
            .select('option_index')
            .eq('poll_id', poll.id);

        if (votesError) {
            return res.status(500).json({ success: false, error: 'Failed to calculate poll totals' });
        }

        return res.json({
            success: true,
            data: {
                pollId: poll.id,
                myVote: value.option_index,
                totals: buildPollVoteTotals(options, voteRows || []),
            },
        });
    } catch (err) {
        console.error('Vote on poll error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

router.post('/:id/poll/:pollId/close', authenticateToken, async (req, res) => {
    try {
        const sessionId = req.params.id;
        const pollId = req.params.pollId;
        const userId = req.userId;
        const access = await getSessionIfParticipant(sessionId, userId);
        if (!access.session) {
            return res.status(access.status).json({ success: false, error: access.error });
        }

        if (access.session.mentor_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the guide can close polls' });
        }

        const { data: poll, error: pollError } = await supabase
            .from('session_polls')
            .update({
                status: 'closed',
                closed_at: new Date().toISOString(),
            })
            .eq('id', pollId)
            .eq('session_id', sessionId)
            .select('*')
            .single();

        if (pollError || !poll) {
            return res.status(404).json({ success: false, error: 'Poll not found' });
        }

        const options = Array.isArray(poll.options_json) ? poll.options_json : [];
        const { data: voteRows } = await supabase
            .from('session_poll_votes')
            .select('option_index')
            .eq('poll_id', poll.id);

        return res.json({
            success: true,
            data: {
                pollId: poll.id,
                status: poll.status,
                totals: buildPollVoteTotals(options, voteRows || []),
            },
        });
    } catch (err) {
        console.error('Close poll error:', err);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

module.exports = router;
