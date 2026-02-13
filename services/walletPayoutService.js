const crypto = require('crypto');
const Razorpay = require('razorpay');
const { supabase } = require('../config/supabase');

const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@([a-zA-Z][a-zA-Z0-9]{1,63})$/;

const ALLOWED_UPI_HANDLES = process.env.UPI_ALLOWED_HANDLES
  ? process.env.UPI_ALLOWED_HANDLES.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
  : null;

const TERMINAL_FAILURE_STATUSES = new Set(['failed', 'rejected', 'cancelled', 'reversed']);

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

function normalizePhoneForRazorpay(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return '9999999999';
}

function normalizeUpiId(upiId) {
  return String(upiId || '').trim().toLowerCase();
}

function validateUpiId(upiId) {
  if (!upiId || typeof upiId !== 'string') {
    return false;
  }

  const normalized = normalizeUpiId(upiId);
  const match = normalized.match(UPI_ID_REGEX);
  if (!match) {
    return false;
  }

  if (ALLOWED_UPI_HANDLES) {
    return ALLOWED_UPI_HANDLES.includes(match[1].toLowerCase());
  }

  return true;
}

function maskAccountNumber(accountNumber) {
  const clean = String(accountNumber || '').replace(/\s+/g, '');
  if (clean.length < 4) {
    return null;
  }
  return clean.slice(-4);
}

function createDestinationFingerprint(destinationType, snapshot) {
  if (destinationType === 'upi') {
    return crypto
      .createHash('sha256')
      .update(`upi:${normalizeUpiId(snapshot.upi_id || '')}`)
      .digest('hex');
  }

  const bankFingerprintPayload = {
    account_holder_name: String(snapshot.account_holder_name || '').trim().toLowerCase(),
    bank_account: String(snapshot.bank_account || '').replace(/\s+/g, ''),
    ifsc_code: String(snapshot.ifsc_code || '').trim().toUpperCase(),
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(bankFingerprintPayload))
    .digest('hex');
}

async function getGuideIdentity(guideId) {
  const { data: user, error } = await supabase
    .from('users')
    .select('id, name, email, phone_number')
    .eq('id', guideId)
    .single();

  if (error || !user) {
    throw new Error('Guide identity not found for payout');
  }

  return {
    id: guideId,
    name: user.name || `Guide ${guideId}`,
    email: user.email || undefined,
    phone: normalizePhoneForRazorpay(user.phone_number),
  };
}

async function ensureRazorpayContact(guideId, identity) {
  const { data: wallet, error: walletError } = await supabase
    .from('guide_wallets')
    .select('guide_id, razorpay_contact_id')
    .eq('guide_id', guideId)
    .single();

  if (walletError || !wallet) {
    throw new Error('Guide wallet not found for Razorpay contact resolution');
  }

  if (wallet.razorpay_contact_id) {
    return wallet.razorpay_contact_id;
  }

  const contact = await razorpay.contacts.create({
    name: identity.name,
    email: identity.email,
    contact: identity.phone,
    type: 'employee',
    reference_id: guideId,
  });

  const { error: updateError } = await supabase
    .from('guide_wallets')
    .update({
      razorpay_contact_id: contact.id,
      razorpay_contact_updated_at: new Date().toISOString(),
    })
    .eq('guide_id', guideId);

  if (updateError) {
    throw new Error('Failed to persist Razorpay contact id');
  }

  return contact.id;
}

async function ensureRazorpayFundAccount({ guideId, contactId, destinationType, destinationSnapshot }) {
  const fingerprint = createDestinationFingerprint(destinationType, destinationSnapshot);

  const { data: cached, error: cachedError } = await supabase
    .from('guide_payout_destinations')
    .select('id, razorpay_fund_account_id')
    .eq('guide_id', guideId)
    .eq('destination_type', destinationType)
    .eq('destination_fingerprint', fingerprint)
    .eq('is_active', true)
    .maybeSingle();

  if (cachedError && cachedError.code !== 'PGRST116') {
    throw new Error('Failed to check cached payout destination');
  }

  if (cached?.razorpay_fund_account_id) {
    return {
      fundAccountId: cached.razorpay_fund_account_id,
      fingerprint,
    };
  }

  let fundAccountData = {
    contact_id: contactId,
  };

  if (destinationType === 'upi') {
    fundAccountData = {
      ...fundAccountData,
      account_type: 'vpa',
      vpa: {
        address: normalizeUpiId(destinationSnapshot.upi_id),
      },
    };
  } else {
    fundAccountData = {
      ...fundAccountData,
      account_type: 'bank_account',
      bank_account: {
        name: String(destinationSnapshot.account_holder_name || '').trim(),
        ifsc: String(destinationSnapshot.ifsc_code || '').trim().toUpperCase(),
        account_number: String(destinationSnapshot.bank_account || '').replace(/\s+/g, ''),
      },
    };
  }

  const fundAccount = await razorpay.fundAccount.create(fundAccountData);

  const { error: insertError } = await supabase
    .from('guide_payout_destinations')
    .upsert(
      {
        guide_id: guideId,
        destination_type: destinationType,
        destination_fingerprint: fingerprint,
        destination_last4: destinationType === 'bank' ? maskAccountNumber(destinationSnapshot.bank_account) : null,
        razorpay_contact_id: contactId,
        razorpay_fund_account_id: fundAccount.id,
        is_active: true,
      },
      {
        onConflict: 'guide_id,destination_type,destination_fingerprint',
      }
    );

  if (insertError) {
    throw new Error('Failed to cache payout destination');
  }

  return {
    fundAccountId: fundAccount.id,
    fingerprint,
  };
}

async function createRazorpayPayout({ fundAccountId, amountInr, cashoutId, payoutMode }) {
  if (!process.env.RAZORPAY_ACCOUNT_NUMBER) {
    throw new Error('RAZORPAY_ACCOUNT_NUMBER is not configured');
  }

  const payoutData = {
    account_number: process.env.RAZORPAY_ACCOUNT_NUMBER,
    fund_account_id: fundAccountId,
    amount: Math.round(Number(amountInr) * 100),
    currency: 'INR',
    mode: payoutMode,
    purpose: 'payout',
    queue_if_low_balance: true,
    reference_id: String(cashoutId),
  };

  return razorpay.payouts.create(payoutData, {
    'X-Payout-Idempotency': String(cashoutId),
  });
}

function isImmediateRazorpayValidationError(error) {
  const statusCode = Number(error?.statusCode || error?.status || 0);
  return statusCode >= 400 && statusCode < 500;
}

function isTerminalFailureStatus(status) {
  return TERMINAL_FAILURE_STATUSES.has(String(status || '').toLowerCase());
}

async function enqueueReconciliationTask({ cashoutId, payoutId, reason }) {
  try {
    const { error } = await supabase.from('wallet_reconciliation_queue').insert({
      cashout_id: cashoutId,
      payout_id: payoutId || null,
      reason: reason || 'unknown',
      status: 'pending',
    });

    if (error && error.code !== '23505') {
      console.error('Failed to enqueue reconciliation task:', error);
    }
  } catch (err) {
    console.error('Failed to enqueue reconciliation task:', err.message);
  }
}

function buildDestinationFromRequest(payload) {
  const destinationType = payload.payout_method;

  if (destinationType === 'upi') {
    return {
      destinationType,
      payoutMode: 'UPI',
      snapshot: {
        upi_id: normalizeUpiId(payload.upi_id),
      },
    };
  }

  return {
    destinationType,
    payoutMode: 'IMPS',
    snapshot: {
      account_holder_name: String(payload.account_holder_name || '').trim(),
      bank_account: String(payload.bank_account || '').replace(/\s+/g, ''),
      ifsc_code: String(payload.ifsc_code || '').trim().toUpperCase(),
    },
  };
}

async function submitPayoutForCashout(cashoutRow) {
  const destinationType = cashoutRow.destination_type || cashoutRow.payout_method;
  const destinationSnapshot = cashoutRow.destination_snapshot || {};

  const identity = await getGuideIdentity(cashoutRow.guide_id);
  const contactId = await ensureRazorpayContact(cashoutRow.guide_id, identity);
  const { fundAccountId } = await ensureRazorpayFundAccount({
    guideId: cashoutRow.guide_id,
    contactId,
    destinationType,
    destinationSnapshot,
  });

  const payoutMode = destinationType === 'upi' ? 'UPI' : 'IMPS';

  const payout = await createRazorpayPayout({
    fundAccountId,
    amountInr: cashoutRow.amount,
    cashoutId: cashoutRow.id,
    payoutMode,
  });

  const { data: linkage, error: linkageError } = await supabase
    .from('cashout_requests')
    .update({
      payout_id: payout.id,
      status: 'submitted',
      payout_submitted_at: new Date().toISOString(),
    })
    .eq('id', cashoutRow.id)
    .in('status', ['created', 'reserved'])
    .select('id')
    .maybeSingle();

  if (linkageError || !linkage) {
    await enqueueReconciliationTask({
      cashoutId: cashoutRow.id,
      payoutId: payout.id,
      reason: 'payout_created_but_linkage_persist_failed',
    });

    throw new Error('Payout created but DB linkage update failed');
  }

  if (String(payout.status || '').toLowerCase() === 'processed') {
    await supabase.rpc('finalize_cashout_paid', { p_payout_id: payout.id });
  } else if (isTerminalFailureStatus(payout.status)) {
    await supabase.rpc('finalize_cashout_failed', {
      p_payout_id: payout.id,
      p_reason: payout.failure_reason || `Razorpay payout ${payout.status}`,
    });
  }

  return payout;
}

async function fetchRazorpayPayout(payoutId) {
  return razorpay.payouts.fetch(payoutId);
}

module.exports = {
  razorpay,
  validateUpiId,
  normalizeUpiId,
  buildDestinationFromRequest,
  getGuideIdentity,
  ensureRazorpayContact,
  ensureRazorpayFundAccount,
  createRazorpayPayout,
  isImmediateRazorpayValidationError,
  isTerminalFailureStatus,
  enqueueReconciliationTask,
  submitPayoutForCashout,
  fetchRazorpayPayout,
};
