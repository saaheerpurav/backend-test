const express = require('express');
const crypto = require('crypto');
const { supabase } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');
const router = express.Router();

const { calculateSubscriptionAmount, SUBSCRIPTION_PLANS } = require('../config/pricing');

/**
 * Get subscription amount based on scholar's employment status and plan type
 * @param {string} userId - User ID
 * @param {string} planId - Plan ID ('quarterly' or 'yearly')
 * @returns {Promise<{amount: number, phdCompleted: boolean}>}
 */
async function getScholarSubscriptionAmount(userId, planId = 'yearly') {
  try {
    // Fetch scholar profile to check phd_completed status
    const { data: scholar, error } = await supabase
      .from('scholar_profiles')
      .select('phd_completed')
      .eq('user_id', userId)
      .single();

    if (error) {
      console.error('Error fetching scholar profile:', error);
      throw new Error('Failed to fetch scholar profile for pricing');
    }

    // Use centralized pricing logic with plan type
    const pricing = calculateSubscriptionAmount(scholar, planId);

    console.log(`Pricing for user ${userId} (${planId}): Rs. ${pricing.amount} (PhD Completed: ${pricing.phdCompleted})`);

    return {
      amount: pricing.amount,
      phdCompleted: pricing.phdCompleted,
    };
  } catch (error) {
    console.error('Error in getScholarSubscriptionAmount:', error);
    throw error;
  }
}

// Initialize Razorpay
const Razorpay = require('razorpay');
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

/**
 * @swagger
 * /api/payments/create-order:
 *   post:
 *     summary: Create Razorpay order
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - planId
 *             properties:
 *               planId:
 *                 type: string
 *                 enum: [yearly]
 *                 description: Subscription plan ID
 *     responses:
 *       200:
 *         description: Order created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 order:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     amount:
 *                       type: integer
 *                     currency:
 *                       type: string
 *                     key:
 *                       type: string
 *       400:
 *         description: Invalid plan or input
 *       500:
 *         description: Internal server error
 */
router.post('/create-order', authenticateToken, async (req, res, next) => {
  try {
    console.log('=== CREATE PAYMENT ORDER FUNCTION START ===');
    console.log('Request Body:', req.body);

    const { planId } = req.body;

    // Validate plan - only quarterly and yearly are supported
    if (planId !== 'quarterly' && planId !== 'yearly') {
      return res.status(400).json({
        success: false,
        error: `Invalid plan: ${planId}. Available plans: 'quarterly', 'yearly'.`,
      });
    }

    const plan = SUBSCRIPTION_PLANS[planId];

    // Get dynamic amount based on scholar's employment status and plan type
    const { amount: finalAmount, phdCompleted } = await getScholarSubscriptionAmount(req.userId, planId);

    // Prepare RazorPay order data with dynamic pricing
    const orderData = {
      amount: finalAmount * 100, // Convert to paise
      currency: 'INR',
      receipt: `ME_${planId}_${Date.now()}`, // Shortened receipt to under 40 chars
      notes: {
        plan_id: planId,
        user_id: req.userId,
        description: `${plan.description} - ${phdCompleted ? 'Faculty/PostPhD' : 'PhD Student'}`,
        phd_completed: phdCompleted,
        amount_inr: finalAmount,
      },
    };

    console.log('Creating RazorPay Order', orderData);

    // Create RazorPay order
    const order = await razorpay.orders.create(orderData);

    console.log('RazorPay Order Created Successfully', {
      orderId: order.id,
      amount: order.amount,
    });

    // Store order in database (matches Edge Function)
    const { data: dbOrder, error: dbError } = await supabase
      .from('payment_orders')
      .insert({
        order_id: order.id,
        user_id: req.userId,
        plan_id: planId,
        amount: finalAmount,
        currency: order.currency,
        status: 'created',
        receipt: order.receipt,
      })
      .select()
      .single();

    if (dbError) {
      console.error('Database Error:', dbError);
      console.warn('Failed to store order in database:', dbError.message);
    } else {
      console.log('Order stored in database successfully', { dbOrderId: dbOrder.id });
    }

    // Return response (matches Edge Function format)
    res.json({
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        receipt: order.receipt,
        key: process.env.RAZORPAY_KEY_ID, // Add this for frontend Razorpay integration
      },
    });

  } catch (error) {
    console.error('=== FUNCTION ERROR ===', error);
    next(error);
  }
});

/**
 * @swagger
 * /api/payments/verify-payment:
 *   post:
 *     summary: Verify Razorpay payment
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - razorpay_order_id
 *               - razorpay_payment_id
 *               - razorpay_signature
 *               - planId
 *             properties:
 *               razorpay_order_id:
 *                 type: string
 *               razorpay_payment_id:
 *                 type: string
 *               razorpay_signature:
 *                 type: string
 *               planId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Payment verified and subscription activated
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
 *                 subscription:
 *                   type: object
 *       400:
 *         description: Invalid signature or payment mismatch
 *       500:
 *         description: Internal server error
 */
router.post('/verify-payment', authenticateToken, async (req, res, next) => {
  try {
    console.log('=== VERIFY PAYMENT FUNCTION STARTED ===');

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      planId,
    } = req.body;

    // Validate required fields
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !planId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields',
      });
    }

    console.log('=== VALIDATION PASSED ===');

    // Verify payment signature (matches Edge Function logic)
    console.log('Verifying payment signature...');

    const body = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body.toString())
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      console.error('Signature verification failed:', {
        expected: expectedSignature,
        received: razorpay_signature,
      });
      return res.status(400).json({
        success: false,
        error: 'Invalid payment signature',
      });
    }

    console.log('Payment signature verified successfully');
    console.log('=== SIGNATURE VERIFICATION PASSED ===');

    // Validate plan - only quarterly and yearly are supported
    if (planId !== 'quarterly' && planId !== 'yearly') {
      return res.status(400).json({
        success: false,
        error: `Invalid plan ID: ${planId}. Available plans: 'quarterly', 'yearly'.`,
      });
    }

    const plan = SUBSCRIPTION_PLANS[planId];

    // Get expected amount for this user to prevent payment manipulation
    const { amount: expectedAmount, phdCompleted } = await getScholarSubscriptionAmount(req.userId, planId);

    // Fetch actual payment details from Razorpay to verify amount
    console.log('Fetching payment details from Razorpay...');
    let payment;
    try {
      payment = await razorpay.payments.fetch(razorpay_payment_id);
    } catch (err) {
      console.error('Failed to fetch payment from Razorpay:', err);
      return res.status(400).json({
        success: false,
        error: 'Failed to fetch payment details from Razorpay. Please check your payment ID or try again later.',
      });
    }
    const actualAmount = payment.amount / 100; // Convert from paise to rupees

    console.log(`Payment amount validation: Expected Rs. ${expectedAmount}, Actual Rs. ${actualAmount}`);

    // Validate that payment amount matches expected amount for this user
    // Use epsilon comparison to handle floating-point precision issues
    const AMOUNT_EPSILON = 0.01; // 1 paisa tolerance for rounding differences
    const amountDifference = Math.abs(actualAmount - expectedAmount);

    if (amountDifference > AMOUNT_EPSILON) {
      console.error('Payment amount mismatch!', {
        expected: expectedAmount,
        actual: actualAmount,
        difference: amountDifference,
        phdCompleted,
      });
      return res.status(400).json({
        success: false,
        error: 'Payment amount does not match expected subscription price for your account type',
      });
    }

    console.log('Payment amount validation passed (difference within tolerance):', {
      expected: expectedAmount,
      actual: actualAmount,
      difference: amountDifference,
    });

    // Update transaction status in database (matches Edge Function logic)
    console.log('Updating transaction status...');

    let transaction = null;

    // First, get the existing transaction to preserve all fields
    const { data: existingTransaction, error: fetchError } = await supabase
      .from('transactions')
      .select('*')
      .eq('razorpay_order_id', razorpay_order_id)
      .eq('user_id', req.userId)
      .single();

    if (fetchError || !existingTransaction) {
      console.log('Transaction not found, creating new transaction record...');

      const transactionData = {
        user_id: req.userId,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        amount: expectedAmount, // Use validated amount
        currency: 'INR',
        type: 'payment', // Required field - must not be null
        status: 'completed',
        plan_id: planId,
        completed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };

      console.log('Creating transaction with data:', transactionData);

      const { data: newTransaction, error: createError } = await supabase
        .from('transactions')
        .insert(transactionData)
        .select()
        .single();

      if (createError) {
        console.error('Error creating transaction:', createError);
        return res.status(500).json({
          success: false,
          error: `Failed to create transaction record: ${createError.message}`,
        });
      }

      console.log('New transaction created successfully:', newTransaction.id);
      transaction = newTransaction;
    } else {
      // Update existing transaction while preserving all existing fields
      const updateData = {
        razorpay_payment_id,
        razorpay_signature,
        status: 'completed',
        completed_at: new Date().toISOString(),
        type: existingTransaction.type || 'payment',
        amount: existingTransaction.amount || expectedAmount, // Use validated amount
        currency: existingTransaction.currency || 'INR',
        plan_id: existingTransaction.plan_id || planId,
      };

      console.log('Updating transaction with data:', updateData);

      const { data: updatedTransaction, error: updateError } = await supabase
        .from('transactions')
        .update(updateData)
        .eq('razorpay_order_id', razorpay_order_id)
        .eq('user_id', req.userId)
        .select()
        .single();

      if (updateError) {
        console.error('Error updating transaction:', updateError);
        return res.status(500).json({
          success: false,
          error: `Failed to update transaction: ${updateError.message}`,
        });
      }

      console.log('Transaction updated successfully:', updatedTransaction.id);
      transaction = updatedTransaction;
    }

    console.log('=== TRANSACTION UPDATE COMPLETED ===');

    // Update user's subscription status (matches Edge Function logic)
    console.log('Updating user subscription...');
    const subscriptionStartDate = new Date();
    const subscriptionEndDate = new Date(
      subscriptionStartDate.getTime() +
      plan.validityDays * 24 * 60 * 60 * 1000,
    );

    let subscription = null;

    try {
      // First try to update existing subscription
      const { data: updateResult, error: updateError } = await supabase
        .from('user_subscriptions')
        .update({
          plan_id: planId,
          status: 'active',
          started_at: subscriptionStartDate.toISOString(),
          expires_at: subscriptionEndDate.toISOString(),
          transaction_id: transaction.id,
        })
        .eq('user_id', req.userId)
        .select();

      if (updateError || !updateResult || updateResult.length === 0) {
        console.log('Update failed or no existing subscription found, trying insert...');

        // No existing subscription, insert new one
        const { data: insertResult, error: insertError } = await supabase
          .from('user_subscriptions')
          .insert({
            user_id: req.userId,
            plan_id: planId,
            status: 'active',
            started_at: subscriptionStartDate.toISOString(),
            expires_at: subscriptionEndDate.toISOString(),
            transaction_id: transaction.id,
          })
          .select()
          .single();

        if (insertError) {
          console.error('Insert also failed:', insertError);
          return res.status(500).json({
            success: false,
            error: `Failed to create subscription: ${insertError.message}`,
          });
        }

        console.log('Subscription inserted successfully:', insertResult);
        subscription = insertResult;
      } else {
        console.log('Subscription updated successfully:', updateResult[0]);
        subscription = updateResult[0];
      }
    } catch (subscriptionOpError) {
      console.error('Subscription operation error:', subscriptionOpError);
      return res.status(500).json({
        success: false,
        error: 'Failed to update subscription',
      });
    }

    console.log('=== SUBSCRIPTION UPDATE COMPLETED ===');

    // Build response (matches Edge Function format)
    const subscriptionResponse = {
      plan_id: subscription?.plan_id || planId,
      status: subscription?.status || 'active',
      started_at: subscription?.started_at || subscriptionStartDate.toISOString(),
      expires_at: subscription?.expires_at || subscriptionEndDate.toISOString(),
    };

    const response = {
      success: true,
      message: 'Payment verified and subscription activated',
      transaction: {
        id: transaction.id,
        status: transaction.status,
        completed_at: transaction.completed_at,
      },
      subscription: subscriptionResponse,
      debug: {
        timestamp: new Date().toISOString(),
        functionVersion: 'backend-v1.0',
        userId: req.userId,
        planId: planId,
      },
    };

    console.log('=== FUNCTION COMPLETED SUCCESSFULLY ===');

    res.json(response);

  } catch (error) {
    console.error('=== FUNCTION ERROR ===', error);
    next(error);
  }
});

/**
 * @swagger
 * /api/payments/pricing-info:
 *   get:
 *     summary: Get subscription pricing for current user
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Pricing info retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     amount:
 *                       type: integer
 *                     planType:
 *                       type: string
 *                     phdCompleted:
 *                       type: boolean
 *       500:
 *         description: Internal server error
 */
router.get('/pricing-info', authenticateToken, async (req, res, next) => {
  try {
    console.log('=== GET PRICING INFO START ===');
    console.log('User ID:', req.userId);

    // Get dynamic pricing for both plans based on scholar's employment status
    const { amount: quarterlyAmount, phdCompleted } = await getScholarSubscriptionAmount(req.userId, 'quarterly');
    const { amount: yearlyAmount } = await getScholarSubscriptionAmount(req.userId, 'yearly');

    const pricingInfo = {
      plans: [
        {
          planId: 'quarterly',
          amount: quarterlyAmount,
          planType: 'quarterly',
          phdCompleted,
          description: phdCompleted
            ? 'Faculty/PostPhD Quarterly Subscription (3 Months)'
            : 'PhD Student Quarterly Subscription (3 Months)',
          features: SUBSCRIPTION_PLANS.quarterly.features,
          validityDays: 90,
        },
        {
          planId: 'yearly',
          amount: yearlyAmount,
          planType: 'yearly',
          phdCompleted,
          description: phdCompleted
            ? 'Faculty/PostPhD Yearly Subscription'
            : 'PhD Student Yearly Subscription',
          features: SUBSCRIPTION_PLANS.yearly.features,
          validityDays: 365,
        },
      ],
      // Default to quarterly for backward compatibility
      amount: quarterlyAmount,
      planType: 'quarterly',
      phdCompleted,
    };

    console.log('Pricing info generated:', pricingInfo);

    res.json({
      success: true,
      data: pricingInfo,
    });

  } catch (error) {
    console.error('Error fetching pricing info:', error);
    next(error);
  }
});

/**
 * @swagger
 * /api/payments/subscription:
 *   get:
 *     summary: Get user's current subscription
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Subscription details retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   description: Subscription object or null
 *       500:
 *         description: Internal server error
 */
router.get('/subscription', authenticateToken, async (req, res, next) => {
  try {
    let { data: subscription, error } = await supabase
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', req.userId)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw error;
    }

    // If no subscription (e.g. user onboarded before trial feature), grant a 3-day trial now
    if (!subscription) {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      const { error: insertErr } = await supabase.from('user_subscriptions').insert({
        user_id: req.userId,
        plan_id: 'trial',
        status: 'active',
        started_at: now.toISOString(),
        expires_at: expiresAt.toISOString(),
      });
      if (!insertErr) {
        const { data: newSub } = await supabase
          .from('user_subscriptions')
          .select('*')
          .eq('user_id', req.userId)
          .single();
        subscription = newSub;
      }
    }

    res.json({
      success: true,
      data: subscription || null,
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/payments/transactions:
 *   get:
 *     summary: Get user's payment history
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *     responses:
 *       200:
 *         description: Transaction history retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     description: Transaction object
 *       500:
 *         description: Internal server error
 */
router.get('/transactions', authenticateToken, async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const offset = (page - 1) * limit;

    const { data: transactions, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      throw error;
    }

    res.json({
      success: true,
      data: transactions || [],
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
