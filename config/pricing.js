/**
 * Pricing Configuration
 * Centralizes all subscription pricing logic
 */

const SUBSCRIPTION_PLANS = {
    quarterly: {
        id: 'quarterly',
        description: 'Quarterly Subscription',
        validityDays: 90,
        pricing: {
            student: 4999, // PhD Student
            professional: 6699, // Faculty/PostPhD
        },
        features: [
            'Unlimited mock viva sessions',
            'Priority doubt clearing',
            'Access to premium courses',
            'Expert consultation',
            'Research guidance',
            '24/7 support',
        ],
    },
    yearly: {
        id: 'yearly',
        description: 'Yearly Subscription',
        validityDays: 365,
        pricing: {
            student: 15000, // PhD Student
            professional: 20000, // Faculty/PostPhD
        },
        features: [
            'Unlimited mock viva sessions',
            'Priority doubt clearing',
            'Access to premium courses',
            'Expert consultation',
            'Research guidance',
            'Publication assistance',
            'Networking opportunities',
            '24/7 support',
        ],
    },
};

/**
 * Calculate subscription amount based on user profile and plan type
 * @param {Object} scholarProfile - Scholar profile object
 * @param {string} planType - Plan type ('quarterly' or 'yearly')
 * @returns {Object} Pricing details { amount, planType, phdCompleted }
 */
const calculateSubscriptionAmount = (scholarProfile, planType = 'yearly') => {
    if (!scholarProfile) {
        throw new Error(
            'Scholar profile is required to calculate pricing. ' +
            'Ensure you load or create the scholar profile (including the "phd_completed" field) ' +
            'before calling calculateSubscriptionAmount.',
        );
    }

    const phdCompleted = scholarProfile.phd_completed;
    const plan = SUBSCRIPTION_PLANS[planType] || SUBSCRIPTION_PLANS.yearly;
    const amount = phdCompleted
        ? plan.pricing.professional
        : plan.pricing.student;

    return {
        amount,
        planType,
        phdCompleted,
        description: phdCompleted
            ? `Faculty/PostPhD ${plan.description}`
            : `PhD Student ${plan.description}`,
        validityDays: plan.validityDays,
        features: plan.features,
    };
};

module.exports = {
    SUBSCRIPTION_PLANS,
    calculateSubscriptionAmount,
};
