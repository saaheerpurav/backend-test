const express = require('express');
const rateLimit = require('express-rate-limit');
const { supabase } = require('../config/supabase');
const { walletSchemas } = require('../validation/schemas');
const { requireRole } = require('../middleware/auth');
const {
  validateUpiId,
  buildDestinationFromRequest,
  isImmediateRazorpayValidationError,
  enqueueReconciliationTask,
  submitPayoutForCashout,
} = require('../services/walletPayoutService');

const router = express.Router();

const WALLET_CONFIG = {
  MIN_CASHOUT_AMOUNT: 100,
  MAX_CASHOUT_AMOUNT: 50000,
  MAX_DAILY_CASHOUT: 100000,
};

const cashoutRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  keyGenerator: (req) => req.userId || req.ip,
  message: {
    success: false,
    error: 'Too many cashout requests. Maximum 3 requests per hour allowed.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/credit', (_req, res) => {
  return res.status(404).json({
    success: false,
    error: 'Endpoint removed. Wallet credits are settlement-driven and internal only.',
  });
});

router.get('/data', requireRole('guide'), async (req, res, next) => {
  try {
    const guideId = req.userId;

    const { data: wallet, error: walletError } = await supabase
      .from('guide_wallets')
      .select('*')
      .eq('guide_id', guideId)
      .single();

    if (walletError && walletError.code !== 'PGRST116') {
      throw walletError;
    }

    const { data: transactions, error: transactionError } = await supabase
      .from('wallet_transactions')
      .select('*')
      .eq('guide_id', guideId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (transactionError) {
      throw transactionError;
    }

    const { data: cashouts, error: cashoutError } = await supabase
      .from('cashout_requests')
      .select('*')
      .eq('guide_id', guideId)
      .order('requested_at', { ascending: false })
      .limit(20);

    if (cashoutError) {
      throw cashoutError;
    }

    const walletData = wallet || {
      guide_id: guideId,
      balance: 0,
      total_earned: 0,
      total_withdrawn: 0,
      updated_at: new Date().toISOString(),
    };

    res.json({
      success: true,
      data: {
        wallet: walletData,
        available_balance: walletData.balance,
        transactions: transactions || [],
        cashouts: cashouts || [],
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/cashout', requireRole('guide'), cashoutRateLimiter, async (req, res, next) => {
  try {
    const { error: validationError, value } = walletSchemas.cashoutRequest.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const guideId = req.userId;
    const amount = Number(value.amount);

    if (amount < WALLET_CONFIG.MIN_CASHOUT_AMOUNT) {
      return res.status(400).json({
        success: false,
        error: `Minimum cashout amount is ₹${WALLET_CONFIG.MIN_CASHOUT_AMOUNT}`,
      });
    }

    if (amount > WALLET_CONFIG.MAX_CASHOUT_AMOUNT) {
      return res.status(400).json({
        success: false,
        error: `Maximum cashout amount per transaction is ₹${WALLET_CONFIG.MAX_CASHOUT_AMOUNT}`,
      });
    }

    if (value.payout_method === 'upi' && !validateUpiId(value.upi_id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid UPI ID. Please enter a valid UPI address (e.g. name@bank).',
      });
    }

    const destination = buildDestinationFromRequest(value);

    const { data: reserveResult, error: reserveError } = await supabase.rpc('create_cashout_and_hold', {
      p_guide_id: guideId,
      p_amount: amount,
      p_destination_type: destination.destinationType,
      p_destination_snapshot: destination.snapshot,
      p_daily_limit: WALLET_CONFIG.MAX_DAILY_CASHOUT,
    });

    if (reserveError) {
      throw reserveError;
    }

    if (!reserveResult?.success) {
      return res.status(400).json({
        success: false,
        error: reserveResult?.error || 'Unable to reserve wallet balance for cashout',
      });
    }

    const cashoutId = reserveResult.cashout_id;

    const { data: cashoutRow, error: cashoutFetchError } = await supabase
      .from('cashout_requests')
      .select('*')
      .eq('id', cashoutId)
      .single();

    if (cashoutFetchError || !cashoutRow) {
      throw new Error('Cashout reservation created but row fetch failed');
    }

    try {
      const payout = await submitPayoutForCashout(cashoutRow);

      const payoutStatus = String(payout.status || '').toLowerCase();
      const responseStatus = payoutStatus === 'processed' ? 'paid' : payoutStatus;

      return res.json({
        success: true,
        message: 'Cashout request accepted',
        data: {
          cashout_id: cashoutRow.id,
          payout_id: payout.id,
          status: responseStatus,
          amount,
          method: value.payout_method,
        },
      });
    } catch (payoutError) {
      const payoutErrorMessage = payoutError instanceof Error ? payoutError.message : 'Unknown payout error';

      if (isImmediateRazorpayValidationError(payoutError)) {
        await supabase.rpc('finalize_cashout_failed_by_id', {
          p_cashout_id: cashoutRow.id,
          p_reason: payoutErrorMessage,
        });

        return res.status(400).json({
          success: false,
          error: `Payout failed: ${payoutErrorMessage}`,
        });
      }

      await enqueueReconciliationTask({
        cashoutId: cashoutRow.id,
        payoutId: null,
        reason: `submit_unknown_outcome:${payoutErrorMessage}`,
      });

      return res.status(502).json({
        success: false,
        error: 'Payout submission is pending confirmation. Reconciliation has been queued.',
        data: {
          cashout_id: cashoutRow.id,
          status: 'reserved',
        },
      });
    }
  } catch (error) {
    next(error);
  }
});

module.exports = router;
