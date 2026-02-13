/**
 * User-friendly messages for known technical errors (never expose internal details in production).
 */
const USER_FRIENDLY_MESSAGES = {
  profileSave: 'We couldn\'t save your profile. Please try again or contact support if it persists.',
  serverError: 'Something went wrong. Please try again later.',
  notFound: 'The requested item was not found.',
  conflict: 'This item already exists.',
  badRequest: 'Please check your input and try again.',
  invalidDate: 'Please enter a valid date (YYYY-MM-DD). Check your date of birth.',
  unauthorized: 'Please sign in again.',
  forbidden: 'You don\'t have permission to do this.',
};

/**
 * Global error handling middleware
 */
const errorHandler = (err, req, res, _next) => {
  console.error('Error:', err);

  const isDev = process.env.NODE_ENV === 'development';
  const error = {
    success: false,
    error: err.message || 'Internal Server Error',
    ...(isDev && { stack: err.stack }),
  };

  // Supabase / Postgres errors
  if (err.code) {
    switch (err.code) {
      case 'PGRST116':
        error.error = USER_FRIENDLY_MESSAGES.notFound;
        return res.status(404).json(error);
      case '23505':
        error.error = USER_FRIENDLY_MESSAGES.conflict;
        return res.status(409).json(error);
      case '23503':
        error.error = USER_FRIENDLY_MESSAGES.badRequest;
        return res.status(400).json(error);
      case '42501':
        error.error = USER_FRIENDLY_MESSAGES.forbidden;
        return res.status(403).json(error);
    }
  }

  // ON CONFLICT / unique constraint missing (e.g. aspirant_profiles before migration)
  if (err.message && typeof err.message === 'string' && err.message.includes('ON CONFLICT')) {
    error.error = USER_FRIENDLY_MESSAGES.profileSave;
    return res.status(500).json(error);
  }

  // Postgres date/time errors (invalid date format or out of range)
  const msg = (err.message && typeof err.message === 'string') ? err.message : '';
  if (msg.includes('date/time field value out of range') || msg.includes('invalid input syntax for type date') || msg.includes('invalid input syntax for type timestamp')) {
    error.error = USER_FRIENDLY_MESSAGES.invalidDate;
    return res.status(400).json(error);
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    error.error = USER_FRIENDLY_MESSAGES.unauthorized;
    return res.status(401).json(error);
  }

  if (err.name === 'TokenExpiredError') {
    error.error = USER_FRIENDLY_MESSAGES.unauthorized;
    return res.status(401).json(error);
  }

  // Validation errors (Joi) – keep message user-friendly when possible
  if (err.name === 'ValidationError') {
    error.error = err.details ? err.details[0].message : USER_FRIENDLY_MESSAGES.badRequest;
    return res.status(400).json(error);
  }

  // Razorpay errors
  if (err.statusCode && err.error) {
    error.error = err.error.description || err.error.reason || 'Payment processing failed';
    return res.status(err.statusCode).json(error);
  }

  // Default 500: do not expose internal message in production
  if (!isDev) {
    error.error = USER_FRIENDLY_MESSAGES.serverError;
    // For resource routes only: expose real error in response so deploy issues can be debugged (same code/env, fails only on Render).
    // Remove or guard with a feature flag once the cause is fixed.
    const path = (req.originalUrl || req.url || '').split('?')[0];
    const isResourceRoute = /^\/api\/(journals|grants|ft50|utd24|conferences)(\/|$)/.test(path);
    if (isResourceRoute) {
      error.debug = err.message || String(err);
      if (err.code) error.code = err.code;
    }
  }
  res.status(500).json(error);
};

module.exports = errorHandler;
