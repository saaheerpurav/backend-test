const Joi = require('joi');

// Common validation patterns and constants
const VALIDATION_PATTERNS = {
  LINKEDIN_URL: /^(www\.)?[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]\.[a-zA-Z]{2,}(\/.*)?$/,
  LINKEDIN_DOMAIN: /^(www\.)?[a-zA-Z0-9][a-zA-Z0-9-]{1,61}[a-zA-Z0-9]\.[a-zA-Z]{2,}/,
};

const VALIDATION_MESSAGES = {
  LINKEDIN_URL: 'LinkedIn must be a valid domain format like www.linkedin.com/profile',
  LINKEDIN_DOMAIN: 'LinkedIn URL must be a valid URL or domain',
};

const currentYear = () => new Date().getFullYear();
const YEAR_MIN = 1900;
/** Valid completion year: 1900 to current year (for degree/year_of_completion) */
const yearOfCompletionSchema = Joi.alternatives().try(
  Joi.string().allow('', null),
  Joi.string().pattern(/^[0-9]{4}$/).custom((value, helpers) => {
    const y = parseInt(value, 10);
    if (y < YEAR_MIN || y > currentYear()) {
      return helpers.error('any.invalid');
    }
    return value;
  }, 'valid completion year').messages({
    'any.invalid': `Year must be between ${YEAR_MIN} and ${currentYear()}`,
  }),
  Joi.number().integer().min(YEAR_MIN).max(currentYear())
).optional();

// Common field validations
const COMMON_FIELDS = {
  FULL_NAME: Joi.string().min(1).max(100).required().trim(),
  FULL_NAME_OPTIONAL: Joi.string().min(1).max(100).optional().trim(),
  LINKEDIN_URL: Joi.alternatives().try(
    Joi.string().pattern(VALIDATION_PATTERNS.LINKEDIN_URL).message(VALIDATION_MESSAGES.LINKEDIN_URL),
    Joi.string().allow('', null),
  ).optional(),
  LINKEDIN_DOMAIN: Joi.alternatives().try(
    Joi.string().pattern(VALIDATION_PATTERNS.LINKEDIN_DOMAIN).message(VALIDATION_MESSAGES.LINKEDIN_DOMAIN),
    Joi.string().allow('', null),
  ).optional(),
};

// Auth validation schemas
const authSchemas = {
  sendOtp: Joi.object({
    type: Joi.string().valid('phone', 'email').required().messages({
      'any.only': 'Type must be either "phone" or "email"',
      'any.required': 'Type is required',
    }),
    phone: Joi.when('type', {
      is: 'phone',
      then: Joi.string().pattern(/^\+[1-9]\d{1,14}$/).required().messages({
        'string.pattern.base': 'Phone number must be in E.164 format (e.g., +919876543210)',
        'any.required': 'Phone number is required when type is phone',
      }),
      otherwise: Joi.optional(),
    }),
    email: Joi.when('type', {
      is: 'email',
      then: Joi.string().email().required().messages({
        'string.email': 'Please provide a valid email address',
        'any.required': 'Email is required when type is email',
      }),
      otherwise: Joi.optional(),
    }),
  }),

  verifyOtp: Joi.object({
    type: Joi.string().valid('phone', 'email').required(),
    phone: Joi.when('type', {
      is: 'phone',
      then: Joi.string().pattern(/^\+[1-9]\d{1,14}$/).required().messages({
        'string.pattern.base': 'Phone number must be in E.164 format (e.g., +919876543210)',
        'any.required': 'Phone number is required when type is phone',
      }),
      otherwise: Joi.optional(),
    }),
    email: Joi.when('type', {
      is: 'email',
      then: Joi.string().email().required(),
      otherwise: Joi.optional(),
    }),
    token: Joi.string().length(6).pattern(/^[0-9]{6}$/).required().messages({
      'string.length': 'OTP must be 6 digits',
      'string.pattern.base': 'OTP must contain only numbers',
      'any.required': 'OTP is required',
    }),
  }),

  selectRole: Joi.object({
    role: Joi.string().valid('scholar', 'guide', 'aspirant').required().messages({
      'any.only': 'Role must be scholar, guide, or aspirant',
      'any.required': 'Role is required',
    }),
  }),

  resetPassword: Joi.object({
    email: Joi.string().email().required(),
  }),

  completeOnboarding: Joi.object({
    full_name: Joi.string().min(2).max(100).required().trim(),
    age: Joi.number().integer().min(13).max(120).optional(),
    location: Joi.string().max(200).allow('', null).optional(),
    bio: Joi.string().max(1000).allow('', null).optional(),
  }),
};

// User profile validation schemas
const userSchemas = {
  updateProfile: Joi.object({
    name: Joi.string().min(2).max(100),
    phone: Joi.string().pattern(/^[0-9]{10}$/).messages({
      'string.pattern.base': 'Phone number must be 10 digits',
    }),
    bio: Joi.string().max(500),
    experience_years: Joi.number().min(0).max(50),
    expertise_areas: Joi.array().items(Joi.string()),
    institution_id: Joi.string().uuid(),
    current_position: Joi.string().max(200),
    research_interests: Joi.array().items(Joi.string()),
  }),

  onboarding: Joi.object({
    role: Joi.string().valid('scholar', 'guide', 'aspirant').required(),
    name: Joi.string().min(2).max(100).required(),
    // Phone is optional for users who signed up with email
    // Allow empty string, null, or undefined for phone users (already stored in users table)
    phone: Joi.alternatives()
      .try(
        Joi.string().pattern(/^[0-9]{10}$/).messages({
          'string.pattern.base': 'Phone number must be 10 digits',
        }),
        Joi.string().allow('', null),
        Joi.valid(null),
      )
      .optional(),
    institution_id: Joi.string().uuid().allow(null).optional(),

    // Common profile fields (used by both scholar and guide)
    full_name: Joi.string().min(2).max(100).allow('').optional(),
    date_of_birth: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow('').optional(),
    gender: Joi.string().valid('Male', 'Female', 'Other').allow('').optional(),
    nationality: Joi.string().max(100).allow('').optional(),
    state: Joi.string().max(100).allow('').optional(),
    address: Joi.string().max(500).allow('').optional(),
    undergraduate_degree: Joi.string().max(200).allow('').optional(),
    undergraduate_college: Joi.string().max(200).allow('').optional(),
    masters_degree: Joi.string().max(200).allow('').optional(),
    masters_college: Joi.string().max(200).allow('').optional(),
    year_of_completion: yearOfCompletionSchema,
    phd_institution: Joi.string().max(200).allow('').optional(),
    field_of_study: Joi.string().max(200).allow('').optional(),
    specialization: Joi.string().max(200).allow('').optional(),
    // research_statement is not collected during onboarding; it's managed through profile updates
    // canonical id fields for research taxonomy
    primary_domain_id: Joi.string().uuid().allow(null).optional(),
    primary_specialty_id: Joi.string().uuid().allow(null).optional(),
    primary_research_area_id: Joi.string().uuid().allow(null).optional(),
    areas_of_expertise_ids: Joi.array().items(Joi.string().uuid()).allow(null).optional(),
    areas_of_interest_ids: Joi.array().items(Joi.string().uuid()).allow(null).optional(),

    // Scholar specific fields
    phd_type: Joi.string().valid('Full Time', 'Part Time').allow('').optional(),
    currently_employed: Joi.boolean().optional(),
    organization: Joi.string().max(200).allow('').optional(),
    position: Joi.string().max(200).allow('').optional(),

    // Faculty/PostPhD specific fields
    phd_completed: Joi.boolean().optional(),
    phd_completion_year: Joi.number().integer().min(1950).max(new Date().getFullYear()).optional(),
    current_position: Joi.string().max(200).allow('').optional(),
    current_institution_name: Joi.string().max(200).allow('').optional(),

    // Aspirant specific fields
    career_path: Joi.string().valid('academic', 'corporate').allow('').optional(),

    // Guide specific fields
    current_institution: Joi.string().max(300).allow('').optional(),
    designation: Joi.string().max(200).allow('').optional(),
    years_of_experience: Joi.number().min(0).allow(null).optional(),
    papers_published: Joi.number().min(0).allow(null).optional(),
    areas_of_expertise: Joi.array().items(Joi.string()).allow(null).optional(),
    phd_certificate_url: Joi.string().uri().allow('').optional(),
  }),

  // Profile update schemas
  updateAspirantProfile: Joi.object({
    full_name: COMMON_FIELDS.FULL_NAME_OPTIONAL,
    state: Joi.string().max(100).allow('', null).optional(),
    bio: Joi.string().max(1000).allow('', null).optional(),
    linkedin: COMMON_FIELDS.LINKEDIN_URL,
    undergraduate_degree: Joi.string().max(200).allow('', null).optional(),
    undergraduate_college: Joi.string().max(200).allow('', null).optional(),
    masters_degree: Joi.string().max(200).allow('', null).optional(),
    masters_college: Joi.string().max(200).allow('', null).optional(),
    career_path: Joi.string().valid('Academic', 'Corporate', 'academic', 'corporate', '').allow('', null).optional(),
    avatar_url: Joi.alternatives().try(
      Joi.string().uri({ allowRelative: false }),
      Joi.string().allow('', null),
    ).optional(),
    // Allow additional fields from the frontend request
    date_of_birth: Joi.alternatives().try(Joi.string(), Joi.date()).allow('', null).optional(),
    gender: Joi.string().valid('Male', 'Female', 'Other', 'male', 'female', 'other', '').allow('', null).optional(),
    nationality: Joi.string().max(100).allow('', null).optional(),
    address: Joi.string().max(500).allow('', null).optional(),
    year_of_completion: Joi.alternatives().try(
      yearOfCompletionSchema,
      Joi.string().allow('', null),
      Joi.number().integer().min(YEAR_MIN).max(currentYear()),
    ).optional(),
    organization: Joi.string().max(200).allow('', null).optional(),
    position: Joi.string().max(200).allow('', null).optional(),
    years_of_experience: Joi.number().integer().min(0).allow(null).optional(),
    email: Joi.string().optional(),
    user_id: Joi.string().optional(),
    id: Joi.string().optional(),
    created_at: Joi.alternatives().try(Joi.string(), Joi.date()).optional(),
    updated_at: Joi.alternatives().try(Joi.string(), Joi.date()).optional(),
  }).options({ stripUnknown: true }),

  updateScholarProfile: Joi.object({
    full_name: COMMON_FIELDS.FULL_NAME_OPTIONAL,
    phd_institution: Joi.string().max(200).allow('', null).optional(),
    field_of_study: Joi.string().max(200).allow('', null).optional(),
    specialization: Joi.string().max(200).allow('', null).optional(),
    bio: Joi.string().max(1000).allow('', null).optional(),
    linkedin: COMMON_FIELDS.LINKEDIN_DOMAIN,
    research_statement: Joi.string().max(1200).allow('', null).optional(),
    avatar_url: Joi.alternatives().try(
      Joi.string().uri({ allowRelative: false }),
      Joi.string().pattern(/^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]\.[a-zA-Z]{2,}(\/.*)?$/).message('Avatar URL must be a valid URL or domain format'),
      Joi.string().allow('', null),
    ).optional(),
    undergraduate_degree: Joi.string().max(200).allow('', null).optional(),
    undergraduate_college: Joi.string().max(200).allow('', null).optional(),
    masters_degree: Joi.string().max(200).allow('', null).optional(),
    masters_college: Joi.string().max(200).allow('', null).optional(),
    phd_type: Joi.string().valid('Full Time', 'Part Time', '').allow('', null).optional(),
    currently_employed: Joi.boolean().allow(null).optional(),
    organization: Joi.string().max(200).allow('', null).optional(),
    position: Joi.string().max(200).allow('', null).optional(),

    // Faculty/PostPhD specific fields
    phd_completed: Joi.boolean().allow(null).optional(),
    phd_completion_year: Joi.number().integer().min(1950).max(new Date().getFullYear()).allow(null).optional(),
    current_position: Joi.string().max(200).allow('', null).optional(),
    current_institution_name: Joi.string().max(200).allow('', null).optional(),

    // Allow additional fields
    email: Joi.string().optional(),
    user_id: Joi.string().optional(),
    created_at: Joi.string().optional(),
    updated_at: Joi.string().optional(),
  }).options({ stripUnknown: true }),

  updateGuideProfile: Joi.object({
    full_name: COMMON_FIELDS.FULL_NAME_OPTIONAL,
    current_institution: Joi.string().max(300).allow('', null).optional(),
    designation: Joi.string().max(200).allow('', null).optional(),
    areas_of_expertise: Joi.array().items(Joi.string()).allow(null).optional(),
    bio: Joi.string().max(1000).allow('', null).optional(),
    linkedin: COMMON_FIELDS.LINKEDIN_DOMAIN,
    research_statement: Joi.string().max(1200).allow('', null).optional(),
    avatar_url: Joi.alternatives().try(
      Joi.string().uri({ allowRelative: false }),
      Joi.string().allow('', null),
    ).optional(),
    years_of_experience: Joi.number().min(0).allow(null).optional(),
    papers_published: Joi.number().min(0).allow(null).optional(),
    phd_certificate_url: Joi.string().uri({ allowRelative: false }).allow('', null).optional(),
    year_of_completion: yearOfCompletionSchema,
    undergraduate_degree: Joi.string().max(200).allow('', null).optional(),
    undergraduate_college: Joi.string().max(200).allow('', null).optional(),
    masters_degree: Joi.string().max(200).allow('', null).optional(),
    masters_college: Joi.string().max(200).allow('', null).optional(),
    // Allow additional fields
    email: Joi.string().optional(),
    user_id: Joi.string().optional(),
    created_at: Joi.string().optional(),
    updated_at: Joi.string().optional(),
  }).options({ stripUnknown: true }),
};

// Wallet validation schemas
const walletSchemas = {
  creditWallet: Joi.object({
    amount: Joi.number().positive().required(),
    description: Joi.string().required(),
    session_id: Joi.string().uuid().optional(),
  }),

  cashoutRequest: Joi.object({
    amount: Joi.number().positive().required(),
    payout_method: Joi.string().valid('upi', 'bank').required(),
    upi_id: Joi.when('payout_method', {
      is: 'upi',
      then: Joi.string().required(),
      otherwise: Joi.string().optional(),
    }),
    account_holder_name: Joi.when('payout_method', {
      is: 'bank',
      then: Joi.string().min(2).max(120).required(),
      otherwise: Joi.string().optional(),
    }),
    ifsc_code: Joi.when('payout_method', {
      is: 'bank',
      then: Joi.string().pattern(/^[A-Z]{4}0[A-Z0-9]{6}$/).required(),
      otherwise: Joi.string().optional(),
    }),
    bank_account: Joi.when('payout_method', {
      is: 'bank',
      then: Joi.string().pattern(/^[0-9]{9,18}$/).required(),
      otherwise: Joi.string().optional(),
    }),
    card_number: Joi.any().forbidden(),
    card_holder_name: Joi.any().forbidden(),
  }),

  internalCredit: Joi.object({
    guide_id: Joi.string().uuid().required(),
    session_id: Joi.string().uuid().required(),
    amount: Joi.number().positive().required(),
    description: Joi.string().max(300).optional(),
    metadata: Joi.object().optional(),
  }),
};

// Payment validation schemas
const paymentSchemas = {
  createOrder: Joi.object({
    amount: Joi.number().positive().required(),
    currency: Joi.string().default('INR'),
    receipt: Joi.string().optional(),
    notes: Joi.object().optional(),
  }),

  verifyPayment: Joi.object({
    razorpay_order_id: Joi.string().required(),
    razorpay_payment_id: Joi.string().required(),
    razorpay_signature: Joi.string().required(),
    planId: Joi.string().valid('quarterly', 'monthly', 'yearly', 'lifetime').required(),
  }),
};

// Institution validation schemas
const institutionSchemas = {
  search: Joi.object({
    query: Joi.string().min(2).required(),
    limit: Joi.number().min(1).max(50).default(10),
    offset: Joi.number().min(0).default(0),
  }),

  getTopUniversities: Joi.object({
    limit: Joi.number().min(1).max(100).default(20),
  }),

  create: Joi.object({
    name: Joi.string().required(),
    type: Joi.string().valid('university', 'college', 'institute', 'school').required(),
    city: Joi.string().required(),
    state: Joi.string().required(),
    country: Joi.string().default('India'),
    website: Joi.string().uri().optional(),
    description: Joi.string().optional(),
    address: Joi.string().optional(),
    contact_email: Joi.string().email().optional(),
    contact_phone: Joi.string().optional(),
    established_year: Joi.number().integer().min(1800).max(new Date().getFullYear()).optional(),
    accreditation: Joi.string().optional(),
    ranking: Joi.number().integer().positive().optional(),
  }),

  update: Joi.object({
    name: Joi.string().optional(),
    type: Joi.string().valid('university', 'college', 'institute', 'school').optional(),
    city: Joi.string().optional(),
    state: Joi.string().optional(),
    country: Joi.string().optional(),
    website: Joi.string().uri().optional(),
    description: Joi.string().optional(),
    address: Joi.string().optional(),
    contact_email: Joi.string().email().optional(),
    contact_phone: Joi.string().optional(),
    established_year: Joi.number().integer().min(1800).max(new Date().getFullYear()).optional(),
    accreditation: Joi.string().optional(),
    ranking: Joi.number().integer().positive().optional(),
  }),
};

module.exports = {
  authSchemas,
  userSchemas,
  walletSchemas,
  paymentSchemas,
  institutionSchemas,
};
