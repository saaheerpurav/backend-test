#!/usr/bin/env node
/**
 * Smoke check for session join-token flow against a deployed backend.
 *
 * Usage:
 *   BACKEND_URL=https://mentoredge-backend-1.onrender.com \
 *   BEARER_TOKEN=<jwt> \
 *   SESSION_ID=<uuid> \
 *   node backend/scripts/smokeJoinToken.js
 */

const REQUIRED = ['BACKEND_URL', 'BEARER_TOKEN', 'SESSION_ID'];
const missing = REQUIRED.filter((key) => !process.env[key]);
if (missing.length) {
    console.error(`Missing env vars: ${missing.join(', ')}`);
    process.exit(1);
}

const BACKEND_URL = process.env.BACKEND_URL.replace(/\/$/, '');
const SESSION_ID = process.env.SESSION_ID;
const BEARER_TOKEN = process.env.BEARER_TOKEN;
const fetch = (...args) => import('node-fetch').then(({ default: fetchImpl }) => fetchImpl(...args));

const run = async () => {
    const healthRes = await fetch(`${BACKEND_URL}/health`);
    const healthJson = await healthRes.json();
    console.log('health_status=', healthRes.status);
    console.log('health_release=', healthJson?.release || null);
    console.log('health_twilio=', healthJson?.services?.twilioVideo || null);

    const joinRes = await fetch(`${BACKEND_URL}/api/sessions/${SESSION_ID}/join-token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${BEARER_TOKEN}`,
        },
        body: '{}',
    });
    const joinJson = await joinRes.json();
    console.log('join_status=', joinRes.status);
    console.log('join_success=', Boolean(joinJson?.success));
    if (joinJson?.error) {
        console.log('join_error=', joinJson.error);
    }

    if (healthRes.status !== 200 || joinRes.status !== 200 || !joinJson?.success) {
        process.exit(1);
    }
};

run().catch((err) => {
    console.error('Smoke check failed:', err.message);
    process.exit(1);
});
