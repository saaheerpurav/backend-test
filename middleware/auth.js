const { supabase, supabaseAnon } = require('../config/supabase');
const isProduction = process.env.NODE_ENV === 'production';

function debugAuthLog(...args) {
  if (!isProduction) {
    console.log(...args);
  }
}

/**
 * Middleware to authenticate Supabase JWT tokens
 */
const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Access token required',
      });
    }

    debugAuthLog('🔍 Auth middleware - token received');

    // Verify token with Supabase anon client (for user tokens)
    const { data: { user }, error } = await supabaseAnon.auth.getUser(token);

    if (error || !user) {
      console.error('Token verification failed:', error);
      debugAuthLog('🔍 Auth middleware - token verification failed');
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token',
      });
    }

    debugAuthLog('🔍 Auth middleware - user authenticated', user.id);

    // Attach user to request object
    req.user = user;
    req.userId = user.id;

    // Fetch user role from database for authorization (used by Q&A routes)
    try {
      const { data: userData } = await supabase
        .from('users')
        .select('role')
        .eq('id', user.id)
        .single();

      if (userData) {
        req.userRole = userData.role;
      }
    } catch (roleError) {
      debugAuthLog('🔍 Auth middleware - Could not fetch user role:', roleError.message);
      // Continue without role - some routes may not need it
    }

    next();
  } catch (error) {
    console.error('Authentication error:', error);
    return res.status(401).json({
      success: false,
      error: 'Token verification failed',
    });
  }
};

/**
 * Middleware to check if user has specific role
 */
const requireRole = (roles) => {
  return async (req, res, next) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          success: false,
          error: 'User not authenticated',
        });
      }

      // Get user role from database
      const { data: userData, error } = await supabase
        .from('users')
        .select('role')
        .eq('id', userId)
        .single();

      if (error || !userData) {
        return res.status(403).json({
          success: false,
          error: 'User role not found',
        });
      }

      const userRole = userData.role;
      const allowedRoles = Array.isArray(roles) ? roles : [roles];

      if (!allowedRoles.includes(userRole)) {
        return res.status(403).json({
          success: false,
          error: `Access denied. Required role: ${allowedRoles.join(' or ')}`,
        });
      }

      req.userRole = userRole;
      next();
    } catch (error) {
      console.error('Role check error:', error);
      return res.status(500).json({
        success: false,
        error: 'Role verification failed',
      });
    }
  };
};

/**
 * Optional authentication - doesn't fail if no token provided
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (token) {
      const { data: { user }, error } = await supabase.auth.getUser(token);
      if (!error && user) {
        req.user = user;
        req.userId = user.id;
      }
    }

    next();
  } catch {
    // Continue without authentication
    next();
  }
};

module.exports = {
  authenticateToken,
  requireRole,
  optionalAuth,
};
