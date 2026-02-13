const express = require('express');
const crypto = require('crypto');
const { supabase } = require('../config/supabase');

const router = express.Router();

function verifyWebhookSignature(rawBody, receivedSignature, secret) {
  if (!Buffer.isBuffer(rawBody) || !receivedSignature || !secret) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(String(receivedSignature), 'hex'),
      Buffer.from(expectedSignature, 'hex')
    );
  } catch {
    return false;
  }
}

function buildFallbackEventId(eventName, payoutId, rawBody) {
  const hash = crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16);
  return `fallback:${eventName || 'unknown'}:${payoutId || 'none'}:${hash}`;
}

router.post('/', async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.body;

    if (!verifyWebhookSignature(rawBody, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid webhook signature',
      });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({
        success: false,
        error: 'Invalid webhook payload',
      });
    }

    const eventName = payload?.event;
    const payoutEntity = payload?.payload?.payout?.entity;
    const payoutId = payoutEntity?.id || null;

    const eventId = req.headers['x-razorpay-event-id']
      || payload?.payload?.event?.id
      || buildFallbackEventId(eventName, payoutId, rawBody);

    const { error: eventInsertError } = await supabase
      .from('razorpay_webhook_events')
      .insert({
        event_id: String(eventId),
        event_name: String(eventName || 'unknown'),
        payout_id: payoutId,
        payload,
      });

    if (eventInsertError && eventInsertError.code === '23505') {
      return res.json({ success: true, duplicate: true });
    }

    if (eventInsertError) {
      throw eventInsertError;
    }

    if (!payoutId) {
      return res.json({ success: true, skipped: 'missing payout_id' });
    }

    if (eventName === 'payout.processed') {
      await supabase.rpc('finalize_cashout_paid', {
        p_payout_id: payoutId,
      });
    } else if (['payout.failed', 'payout.rejected', 'payout.reversed', 'payout.cancelled'].includes(eventName)) {
      await supabase.rpc('finalize_cashout_failed', {
        p_payout_id: payoutId,
        p_reason: payoutEntity?.failure_reason || `Webhook event ${eventName}`,
      });
    }

    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
