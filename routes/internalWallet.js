const express = require('express');
const { supabase } = require('../config/supabase');
const { walletSchemas } = require('../validation/schemas');

const router = express.Router();

function isAuthorizedInternalRequest(req) {
  const expectedSecret = process.env.INTERNAL_WALLET_SECRET;
  if (!expectedSecret) {
    return false;
  }

  const provided = req.headers['x-internal-wallet-secret'];
  return typeof provided === 'string' && provided === expectedSecret;
}

router.post('/credit', async (req, res, next) => {
  try {
    if (!isAuthorizedInternalRequest(req)) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized internal request',
      });
    }

    const { error: validationError, value } = walletSchemas.internalCredit.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { data, error } = await supabase.rpc('credit_wallet_from_settlement', {
      p_guide_id: value.guide_id,
      p_session_id: value.session_id,
      p_amount: value.amount,
      p_metadata: {
        description: value.description || 'Session settlement credit',
        ...(value.metadata || {}),
      },
    });

    if (error) {
      throw error;
    }

    if (!data?.success) {
      return res.status(400).json({
        success: false,
        error: data?.error || 'Settlement credit rejected',
      });
    }

    return res.json({
      success: true,
      message: data.idempotent ? 'Settlement already credited (idempotent)' : 'Wallet credited from settlement',
      data,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
