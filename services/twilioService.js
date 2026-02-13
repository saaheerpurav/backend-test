/**
 * Twilio Video Service
 *
 * Server-side helper for Twilio Programmable Video:
 * - Access Token generation (VideoGrant)
 * - Room lifecycle (create, fetch, end)
 * - Participant management (list, kick)
 * - Recording management (list, fetch media)
 * - Webhook signature verification
 *
 * Reference: https://www.twilio.com/docs/video/api
 */

const Twilio = require('twilio');

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const apiKey = process.env.TWILIO_API_KEY;
const apiSecret = process.env.TWILIO_API_SECRET;

// Lazy-init the REST client so the module can load even when credentials
// are missing (e.g. during tests).  Methods that need the client will
// throw a clear error instead of crashing at import time.
let _client = null;
function getClient() {
    if (!_client) {
        if (!accountSid || !authToken) {
            throw new Error(
                'Twilio credentials missing. Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN.'
            );
        }
        _client = Twilio(accountSid, authToken);
    }
    return _client;
}

const AccessToken = Twilio.jwt.AccessToken;
const VideoGrant = AccessToken.VideoGrant;

class TwilioService {
    // ================================================================
    // Token Generation
    // ================================================================

    /**
     * Generate a short-lived Access Token with a VideoGrant scoped to a room.
     * @param {string} identity  - Unique user identifier (userId)
     * @param {string} roomName  - Twilio Room UniqueName
     * @returns {{ token: string, expiresAt: string }}
     */
    generateToken(identity, roomName) {
        if (!accountSid || !apiKey || !apiSecret) {
            if (process.env.NODE_ENV === 'production') {
                throw new Error(
                    'Twilio token generation is unavailable: missing TWILIO_ACCOUNT_SID, TWILIO_API_KEY, or TWILIO_API_SECRET in production.'
                );
            }
            // Non-production fallback for local UI testing.
            console.warn('⚠️ Twilio credentials missing. Using MOCK token generation.');
            return {
                token: 'mock-jwt-token-for-testing',
                expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
            };
        }

        const videoGrant = new VideoGrant({ room: roomName });

        const token = new AccessToken(accountSid, apiKey, apiSecret, {
            identity,
            ttl: 3600, // 1 hour
        });

        token.addGrant(videoGrant);

        return {
            token: token.toJwt(),
            expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        };
    }

    // ================================================================
    // Room Lifecycle
    // ================================================================

    /**
     * Create (or return existing) Twilio Video Room.
     * Sets StatusCallback so Twilio sends room/recording webhook events.
     * @param {string} roomName - UniqueName for the room
     * @returns {Promise<object>} Twilio Room resource
     */
    async createRoom(roomName) {
        const client = getClient();

        // Build the webhook URL.  In production this comes from an env var;
        // in dev it may be an ngrok/cloudflare tunnel URL.
        const statusCallbackUrl = process.env.TWILIO_STATUS_CALLBACK_URL || null;

        const createOpts = {
            uniqueName: roomName,
            type: 'group',
            // Auto-record all participant tracks when they connect
            recordParticipantsOnConnect: process.env.TWILIO_RECORD_SESSIONS === 'true',
        };

        if (statusCallbackUrl) {
            createOpts.statusCallback = statusCallbackUrl;
            createOpts.statusCallbackMethod = 'POST';
        }

        try {
            const room = await client.video.v1.rooms.create(createOpts);
            return room;
        } catch (error) {
            // 53113 = Room already exists — just return a stub
            if (error.code === 53113) {
                return { uniqueName: roomName };
            }
            throw error;
        }
    }

    /**
     * Fetch a Room by name or SID.
     * @param {string} roomNameOrSid
     * @returns {Promise<object>} Twilio Room resource
     */
    async getRoom(roomNameOrSid) {
        const client = getClient();
        return client.video.v1.rooms(roomNameOrSid).fetch();
    }

    /**
     * Force-complete a Room (ends the call for everyone).
     * Per Twilio docs you POST with Status=completed.
     * @param {string} roomNameOrSid
     * @returns {Promise<object>}
     */
    async endRoom(roomNameOrSid) {
        const client = getClient();
        return client.video.v1.rooms(roomNameOrSid).update({ status: 'completed' });
    }

    /**
     * List active (in-progress) rooms.
     * @returns {Promise<object[]>}
     */
    async listActiveRooms() {
        const client = getClient();
        return client.video.v1.rooms.list({ status: 'in-progress' });
    }

    // ================================================================
    // Participant Management
    // ================================================================

    /**
     * List participants in a room.
     * @param {string} roomNameOrSid
     * @param {string} [status] - 'connected' | 'disconnected'
     * @returns {Promise<object[]>}
     */
    async listParticipants(roomNameOrSid, status) {
        const client = getClient();
        const opts = status ? { status } : {};
        return client.video.v1.rooms(roomNameOrSid).participants.list(opts);
    }

    /**
     * Kick (disconnect) a specific participant from a room.
     * Per Twilio docs you POST with Status=disconnected.
     * @param {string} roomNameOrSid
     * @param {string} participantSid
     * @returns {Promise<object>}
     */
    async kickParticipant(roomNameOrSid, participantSid) {
        const client = getClient();
        return client.video.v1
            .rooms(roomNameOrSid)
            .participants(participantSid)
            .update({ status: 'disconnected' });
    }

    // ================================================================
    // Recordings
    // ================================================================

    /**
     * List recordings for a given Room SID.
     * @param {string} roomSid
     * @returns {Promise<object[]>}
     */
    async listRecordings(roomSid) {
        const client = getClient();
        return client.video.v1.recordings.list({ groupingSid: [roomSid] });
    }

    /**
     * Fetch a single recording's metadata.
     * @param {string} recordingSid
     * @returns {Promise<object>}
     */
    async getRecording(recordingSid) {
        const client = getClient();
        return client.video.v1.recordings(recordingSid).fetch();
    }

    /**
     * Get the temporary media download URL for a recording.
     * Twilio returns a 302 redirect; the SDK resolves to the
     * redirect_to URL.
     * @param {string} recordingSid
     * @returns {Promise<string>} Temporary download URL
     */
    async getRecordingMediaUrl(recordingSid) {
        const client = getClient();
        const media = await client.video.v1
            .recordings(recordingSid)
            .media()
            .fetch();
        return media.redirectTo || media.uri;
    }

    /**
     * Resolve a room SID from a room SID or uniqueName.
     * @param {string} roomNameOrSid
     * @returns {Promise<string>}
     */
    async resolveRoomSid(roomNameOrSid) {
        if (!roomNameOrSid) {
            throw new Error('roomNameOrSid is required');
        }

        if (/^RM[a-zA-Z0-9]{32}$/.test(roomNameOrSid)) {
            return roomNameOrSid;
        }

        const room = await this.getRoom(roomNameOrSid);
        if (!room?.sid) {
            throw new Error('Unable to resolve Twilio Room SID');
        }
        return room.sid;
    }

    /**
     * Update Twilio Recording Rules for a room.
     * See: https://www.twilio.com/docs/video/api/recording-rules
     * @param {string} roomNameOrSid
     * @param {Array} rules
     * @returns {Promise<object>}
     */
    async updateRecordingRules(roomNameOrSid, rules) {
        const client = getClient();
        const roomSid = await this.resolveRoomSid(roomNameOrSid);
        const roomContext = client.video.v1.rooms(roomSid);
        const recordingRulesContext = typeof roomContext.recordingRules === 'function'
            ? roomContext.recordingRules()
            : roomContext.recordingRules;

        if (!recordingRulesContext || typeof recordingRulesContext.update !== 'function') {
            throw new Error('Twilio recording rules API is unavailable in the current SDK/client shape');
        }

        return recordingRulesContext.update({ rules });
    }

    // ================================================================
    // Webhook Verification
    // ================================================================

    /**
     * Verify that an incoming request really came from Twilio.
     * @param {string} twilioSignature - X-Twilio-Signature header
     * @param {string} url            - Full request URL
     * @param {object} params         - POST body params
     * @returns {boolean}
     */
    validateWebhookSignature(twilioSignature, url, params) {
        if (!authToken) {
            console.warn('⚠️ Cannot verify webhook — TWILIO_AUTH_TOKEN is missing.');
            return false;
        }
        return Twilio.validateRequest(authToken, twilioSignature, url, params);
    }
}

module.exports = new TwilioService();
