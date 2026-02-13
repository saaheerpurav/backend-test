/**
 * Twilio Video Webhook Handler
 *
 * Receives StatusCallback events from Twilio Video Rooms:
 *   - room-created, room-ended
 *   - participant-connected, participant-disconnected
 *   - recording-started, recording-completed, recording-failed
 *
 * Reference: https://www.twilio.com/docs/video/api/status-callbacks
 *
 * IMPORTANT:
 *   1. Verify the X-Twilio-Signature header before processing.
 *   2. Respond with 200 quickly — Twilio retries on non-2xx.
 *   3. Processing is idempotent (same event delivered > once is safe).
 */

const express = require('express');
const { supabase } = require('../../config/supabase');
const twilioService = require('../../services/twilioService');

const router = express.Router();

/**
 * Middleware: verify Twilio webhook signature.
 * Twilio sends Content-Type: application/x-www-form-urlencoded.
 */
function verifyTwilioSignature(req, res, next) {
    // In development, optionally skip verification
    if (process.env.NODE_ENV === 'development' && process.env.SKIP_WEBHOOK_VERIFICATION === 'true') {
        console.warn('⚠️  Skipping Twilio webhook signature verification (dev mode)');
        return next();
    }

    const signature = req.headers['x-twilio-signature'];
    if (!signature) {
        console.error('Missing X-Twilio-Signature header');
        return res.status(403).json({ error: 'Missing signature' });
    }

    // Reconstruct the full URL Twilio used to call us
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['host'];
    const fullUrl = `${protocol}://${host}${req.originalUrl}`;

    const isValid = twilioService.validateWebhookSignature(signature, fullUrl, req.body);
    if (!isValid) {
        console.error('Invalid Twilio webhook signature');
        return res.status(403).json({ error: 'Invalid signature' });
    }

    next();
}

/**
 * POST /webhooks/twilio/video/room-events
 *
 * Single endpoint that receives all Room StatusCallback events.
 * Twilio sends form-encoded POST bodies.
 */
router.post('/room-events', verifyTwilioSignature, async (req, res) => {
    // Always respond 200 immediately to prevent Twilio retries
    res.status(200).json({ received: true });

    const {
        StatusCallbackEvent: eventType,
        RoomName: roomName,
        RoomSid: roomSid,
        RoomStatus: roomStatus,
        ParticipantSid: participantSid,
        ParticipantIdentity: participantIdentity,
        ParticipantStatus: participantStatus,
        RecordingSid: recordingSid,
        RecordingDuration: recordingDuration,
        RecordingStatus: recordingStatus,
        RecordingType: recordingType,
        RecordingTrackName: recordingTrackName,
        RecordingCodec: recordingCodec,
        RecordingContainer: recordingContainer,
        RecordingSourceSid: recordingSourceSid,
        RecordingMediaUri: recordingMediaUri,
        RecordingExternalLocation: recordingExternalLocation,
        ParticipantTrackSid: participantTrackSid,
        RecordingSize: recordingSize,
        Timestamp: timestamp,
    } = req.body;

    console.log(`📹 Twilio webhook: ${eventType} for room ${roomName || roomSid}`);

    try {
        // Extract sessionId from room name (format: "session_{uuid}")
        const sessionId = roomName ? roomName.replace('session_', '') : null;

        // Validate sessionId looks like a UUID before issuing DB writes
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const validSession = sessionId && UUID_RE.test(sessionId);

        switch (eventType) {
            // ── Room Events ──────────────────────────────────────────
            case 'room-created':
                if (validSession) {
                    const { error } = await supabase
                        .from('sessions')
                        .update({
                            status: 'in_progress',
                            twilio_room_sid: roomSid,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', sessionId);
                    if (error) console.error(`  ❌ DB error (room-created): ${error.message}`);
                    else console.log(`  ✅ Session ${sessionId} → in_progress`);
                }
                break;

            case 'room-ended':
                if (validSession) {
                    const { error } = await supabase
                        .from('sessions')
                        .update({
                            status: 'completed',
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', sessionId);
                    if (error) console.error(`  ❌ DB error (room-ended): ${error.message}`);
                    else console.log(`  ✅ Session ${sessionId} → completed`);
                }
                break;

            // ── Participant Events ───────────────────────────────────
            case 'participant-connected':
                console.log(`  👤 ${participantIdentity} connected to ${roomName}`);
                break;

            case 'participant-disconnected':
                console.log(`  👤 ${participantIdentity} disconnected from ${roomName}`);
                break;

            // ── Recording Events ─────────────────────────────────────
            case 'recording-started':
                if (validSession) {
                    if (recordingSid) {
                        const { error: upsertErr } = await supabase
                            .from('session_recordings')
                            .upsert({
                                session_id: sessionId,
                                recording_sid: recordingSid,
                                participant_sid: participantSid || null,
                                source_sid: recordingSourceSid || null,
                                track_name: recordingTrackName || participantTrackSid || null,
                                kind: recordingType || null,
                                codec: recordingCodec || null,
                                container: recordingContainer || null,
                                recording_uri: recordingMediaUri || null,
                                media_external_location: recordingExternalLocation || null,
                                status: 'recording',
                            }, { onConflict: 'recording_sid' });
                        if (upsertErr) {
                            console.error(`  ❌ DB error (recording-started upsert): ${upsertErr.message}`);
                        }
                    }

                    const { error } = await supabase
                        .from('sessions')
                        .update({
                            recording_status: 'recording',
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', sessionId);
                    if (error) console.error(`  ❌ DB error (recording-started): ${error.message}`);
                    else console.log(`  🔴 Recording started for session ${sessionId}`);
                }
                break;

            case 'recording-completed':
                if (validSession) {
                    if (recordingSid) {
                        const { error: upsertErr } = await supabase
                            .from('session_recordings')
                            .upsert({
                                session_id: sessionId,
                                recording_sid: recordingSid,
                                participant_sid: participantSid || null,
                                source_sid: recordingSourceSid || null,
                                track_name: recordingTrackName || participantTrackSid || null,
                                kind: recordingType || null,
                                codec: recordingCodec || null,
                                container: recordingContainer || null,
                                recording_uri: recordingMediaUri || null,
                                media_external_location: recordingExternalLocation || null,
                                duration_sec: recordingDuration ? Number.parseInt(recordingDuration, 10) : null,
                                size_bytes: recordingSize ? Number.parseInt(recordingSize, 10) : null,
                                status: recordingStatus || 'completed',
                                completed_at: new Date().toISOString(),
                            }, { onConflict: 'recording_sid' });
                        if (upsertErr) {
                            console.error(`  ❌ DB error (recording-completed upsert): ${upsertErr.message}`);
                        }
                    }

                    const { error } = await supabase
                        .from('sessions')
                        .update({
                            recording_status: 'completed',
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', sessionId);
                    if (error) console.error(`  ❌ DB error (recording-completed): ${error.message}`);
                    else console.log(`  ✅ Recording completed for session ${sessionId} (${recordingDuration}s)`);
                }
                break;

            case 'recording-failed':
                if (validSession) {
                    if (recordingSid) {
                        const { error: upsertErr } = await supabase
                            .from('session_recordings')
                            .upsert({
                                session_id: sessionId,
                                recording_sid: recordingSid,
                                participant_sid: participantSid || null,
                                source_sid: recordingSourceSid || null,
                                track_name: recordingTrackName || participantTrackSid || null,
                                kind: recordingType || null,
                                codec: recordingCodec || null,
                                container: recordingContainer || null,
                                recording_uri: recordingMediaUri || null,
                                media_external_location: recordingExternalLocation || null,
                                status: 'failed',
                            }, { onConflict: 'recording_sid' });
                        if (upsertErr) {
                            console.error(`  ❌ DB error (recording-failed upsert): ${upsertErr.message}`);
                        }
                    }

                    const { error } = await supabase
                        .from('sessions')
                        .update({
                            recording_status: 'failed',
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', sessionId);
                    if (error) console.error(`  ❌ DB error (recording-failed): ${error.message}`);
                    else console.error(`  ❌ Recording failed for session ${sessionId}`);
                }
                break;

            default:
                console.log(`  ℹ️  Unhandled event type: ${eventType}`);
                break;
        }
    } catch (err) {
        // Log but don't fail — we already sent 200
        console.error('Error processing Twilio webhook:', err);
    }
});

module.exports = router;
