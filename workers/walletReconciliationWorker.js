require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { supabase } = require('../config/supabase');
const {
  submitPayoutForCashout,
  fetchRazorpayPayout,
  isTerminalFailureStatus,
  isImmediateRazorpayValidationError,
  enqueueReconciliationTask,
} = require('../services/walletPayoutService');

const SUBMITTED_SLA_MINUTES = parseInt(process.env.WALLET_RECONCILE_SUBMITTED_SLA_MINUTES || '30', 10);
const RESERVED_RETRY_MINUTES = parseInt(process.env.WALLET_RECONCILE_RESERVED_RETRY_MINUTES || '5', 10);
const BATCH_SIZE = parseInt(process.env.WALLET_RECONCILE_BATCH_SIZE || '25', 10);

async function reconcileSubmittedCashouts() {
  const submittedBefore = new Date(Date.now() - SUBMITTED_SLA_MINUTES * 60 * 1000).toISOString();

  const { data: cashouts, error } = await supabase
    .from('cashout_requests')
    .select('id, guide_id, amount, payout_id, status, payout_submitted_at')
    .eq('status', 'submitted')
    .not('payout_id', 'is', null)
    .lt('payout_submitted_at', submittedBefore)
    .limit(BATCH_SIZE);

  if (error) {
    console.error('Wallet reconciler: failed to load submitted cashouts:', error.message);
    return { checked: 0, finalized: 0 };
  }

  let finalized = 0;

  for (const cashout of cashouts || []) {
    try {
      const payout = await fetchRazorpayPayout(cashout.payout_id);
      const normalized = String(payout.status || '').toLowerCase();

      if (normalized === 'processed') {
        await supabase.rpc('finalize_cashout_paid', { p_payout_id: cashout.payout_id });
        finalized += 1;
      } else if (isTerminalFailureStatus(normalized)) {
        await supabase.rpc('finalize_cashout_failed', {
          p_payout_id: cashout.payout_id,
          p_reason: payout.failure_reason || `Razorpay status ${normalized}`,
        });
        finalized += 1;
      }
    } catch (err) {
      await enqueueReconciliationTask({
        cashoutId: cashout.id,
        payoutId: cashout.payout_id,
        reason: `submitted_reconcile_error:${err.message}`,
      });
    }
  }

  return {
    checked: (cashouts || []).length,
    finalized,
  };
}

async function reconcileReservedCashouts() {
  const reservedBefore = new Date(Date.now() - RESERVED_RETRY_MINUTES * 60 * 1000).toISOString();

  const { data: cashouts, error } = await supabase
    .from('cashout_requests')
    .select('*')
    .in('status', ['created', 'reserved'])
    .lt('created_at', reservedBefore)
    .order('created_at', { ascending: true })
    .limit(BATCH_SIZE);

  if (error) {
    console.error('Wallet reconciler: failed to load reserved cashouts:', error.message);
    return { checked: 0, submitted: 0, failed: 0 };
  }

  let submitted = 0;
  let failed = 0;

  for (const cashout of cashouts || []) {
    try {
      await submitPayoutForCashout(cashout);
      submitted += 1;
    } catch (err) {
      if (isImmediateRazorpayValidationError(err)) {
        await supabase.rpc('finalize_cashout_failed_by_id', {
          p_cashout_id: cashout.id,
          p_reason: err.message,
        });
        failed += 1;
      } else {
        await enqueueReconciliationTask({
          cashoutId: cashout.id,
          payoutId: null,
          reason: `reserved_submit_retry_error:${err.message}`,
        });
      }
    }
  }

  return {
    checked: (cashouts || []).length,
    submitted,
    failed,
  };
}

async function reconcileQueuedLinkageFailures() {
  const { data: queued, error } = await supabase
    .from('wallet_reconciliation_queue')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(BATCH_SIZE);

  if (error) {
    console.error('Wallet reconciler: failed to load queue:', error.message);
    return { checked: 0, resolved: 0 };
  }

  let resolved = 0;

  for (const item of queued || []) {
    try {
      if (item.payout_id) {
        await supabase
          .from('cashout_requests')
          .update({
            payout_id: item.payout_id,
            status: 'submitted',
            payout_submitted_at: new Date().toISOString(),
          })
          .eq('id', item.cashout_id)
          .in('status', ['created', 'reserved']);
      }

      await supabase
        .from('wallet_reconciliation_queue')
        .update({
          status: 'resolved',
          attempts: Number(item.attempts || 0) + 1,
        })
        .eq('id', item.id);

      resolved += 1;
    } catch (err) {
      await supabase
        .from('wallet_reconciliation_queue')
        .update({
          status: 'failed',
          attempts: Number(item.attempts || 0) + 1,
          reason: `${item.reason};last_error=${err.message}`,
        })
        .eq('id', item.id);
    }
  }

  return {
    checked: (queued || []).length,
    resolved,
  };
}

async function runWalletReconciliation() {
  const start = Date.now();

  const queueStats = await reconcileQueuedLinkageFailures();
  const reservedStats = await reconcileReservedCashouts();
  const submittedStats = await reconcileSubmittedCashouts();

  const durationMs = Date.now() - start;

  return {
    success: true,
    durationMs,
    queue: queueStats,
    reserved: reservedStats,
    submitted: submittedStats,
  };
}

async function reconcileCashoutById(cashoutId) {
  if (!cashoutId) {
    throw new Error('cashoutId is required');
  }

  const { data: cashout, error } = await supabase
    .from('cashout_requests')
    .select('*')
    .eq('id', cashoutId)
    .single();

  if (error || !cashout) {
    throw new Error(`Cashout not found: ${cashoutId}`);
  }

  const status = String(cashout.status || '').toLowerCase();
  if (['paid', 'failed', 'cancelled'].includes(status)) {
    return {
      cashoutId,
      status,
      action: 'no_op_terminal',
    };
  }

  if (cashout.payout_id) {
    const payout = await fetchRazorpayPayout(cashout.payout_id);
    const payoutStatus = String(payout.status || '').toLowerCase();

    if (payoutStatus === 'processed') {
      await supabase.rpc('finalize_cashout_paid', { p_payout_id: cashout.payout_id });
      return {
        cashoutId,
        payoutId: cashout.payout_id,
        payoutStatus,
        action: 'finalized_paid',
      };
    }

    if (isTerminalFailureStatus(payoutStatus)) {
      await supabase.rpc('finalize_cashout_failed', {
        p_payout_id: cashout.payout_id,
        p_reason: payout.failure_reason || `Razorpay status ${payoutStatus}`,
      });
      return {
        cashoutId,
        payoutId: cashout.payout_id,
        payoutStatus,
        action: 'finalized_failed',
      };
    }

    return {
      cashoutId,
      payoutId: cashout.payout_id,
      payoutStatus,
      action: 'non_terminal_submitted',
    };
  }

  try {
    const payout = await submitPayoutForCashout(cashout);
    return {
      cashoutId,
      payoutId: payout.id,
      payoutStatus: String(payout.status || '').toLowerCase(),
      action: 'submitted_or_finalized',
    };
  } catch (err) {
    if (isImmediateRazorpayValidationError(err)) {
      await supabase.rpc('finalize_cashout_failed_by_id', {
        p_cashout_id: cashout.id,
        p_reason: err.message,
      });
      return {
        cashoutId,
        action: 'finalized_failed_immediate_validation',
        error: err.message,
      };
    }

    await enqueueReconciliationTask({
      cashoutId: cashout.id,
      payoutId: null,
      reason: `manual_reconcile_submit_error:${err.message}`,
    });

    return {
      cashoutId,
      action: 'queued_for_retry',
      error: err.message,
    };
  }
}

module.exports = {
  runWalletReconciliation,
  reconcileQueuedLinkageFailures,
  reconcileReservedCashouts,
  reconcileSubmittedCashouts,
  reconcileCashoutById,
};

if (require.main === module) {
  runWalletReconciliation()
    .then((result) => {
      console.log('Wallet reconciliation result:', result);
      process.exit(0);
    })
    .catch((error) => {
      console.error('Wallet reconciliation failed:', error);
      process.exit(1);
    });
}
