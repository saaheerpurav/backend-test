const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');
require('dotenv').config();

// Import routes
const authRoutes = require('./routes/auth');
const walletRoutes = require('./routes/wallet');
const institutionRoutes = require('./routes/institutions');
const paymentRoutes = require('./routes/payments');
const userRoutes = require('./routes/users');
const uploadRoutes = require('./routes/upload');
const resourceRoutes = require('./routes/resources');
const researchRoutes = require('./routes/research');
const skillsRoutes = require('./routes/skills');
const qaRoutes = require('./routes/qa');
const aiRoutes = require('./routes/ai');
const bookmarksRoutes = require('./routes/bookmarks');
const sessionsRoutes = require('./routes/sessions');
const paperFinderRoutes = require('./routes/paperFinder');
const learningRoutes = require('./routes/learning');
const readingListRoutes = require('./routes/readingList');
const citationsRoutes = require('./routes/citations');
const writingThesisRoutes = require('./routes/writingThesis');
const communityRoutes = require('./routes/community');
const grantsRoutes = require('./routes/grants');
const journalsRoutes = require('./routes/journals');
const ft50Routes = require('./routes/ft50');
const utd24Routes = require('./routes/utd24');
const conferencesRoutes = require('./routes/conferences');
const twilioVideoWebhookRoutes = require('./routes/webhooks/twilioVideo');
const razorpayxWebhookRoutes = require('./routes/razorpayxWebhook');
const internalWalletRoutes = require('./routes/internalWallet');

// Import middleware
const errorHandler = require('./middleware/errorHandler');
const { authenticateToken } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;
const releaseCommit =
  process.env.APP_BUILD_SHA ||
  process.env.GIT_COMMIT_SHA ||
  process.env.RENDER_GIT_COMMIT ||
  'unknown';
const releaseBuildTime =
  process.env.APP_BUILD_TIME ||
  process.env.BUILD_TIMESTAMP ||
  process.env.RENDER_GIT_COMMIT_TIMESTAMP ||
  null;

// Trust proxy for Render deployment
app.set('trust proxy', 1);

// CORS - allow localhost/127.0.0.1 (any port), env ALLOWED_ORIGINS, and fixed origins (localhost:3000, Vercel)
function isOriginAllowed(origin) {
  if (!origin) return true;
  const allowedFromEnv = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
    : [];
  const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://mentoredge-website.vercel.app',
  ];
  const localOrigins = [
    'http://localhost:8081',
    'http://localhost:8082',
    'http://localhost:5000',
    'http://localhost:5001',
    'http://localhost:19006',
    'http://localhost:19000',
    'http://127.0.0.1:8081',
    'http://127.0.0.1:8082',
    'http://127.0.0.1:5000',
    'http://127.0.0.1:19006',
    'http://127.0.0.1:19000',
  ];
  if (process.env.LOCAL_IP) {
    localOrigins.push(`http://${process.env.LOCAL_IP}:8081`, `http://${process.env.LOCAL_IP}:8082`, `http://${process.env.LOCAL_IP}:5000`);
  }
  const allAllowed = [...allowedFromEnv, ...allowedOrigins, ...localOrigins];
  if (allAllowed.indexOf(origin) !== -1) return true;
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(origin);
  if (isLocal) return true;
  if (process.env.NODE_ENV !== 'production') return true;
  return false;
}

// CORS: handle preflight (OPTIONS) and set headers on every response so localhost always works
app.use((req, res, next) => {
  const origin = req.headers.origin || req.headers.Origin;
  const allowOrigin = origin && isOriginAllowed(origin) ? origin : null;

  if (req.method === 'OPTIONS') {
    if (allowOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With,Accept');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    return res.sendStatus(204);
  }

  // For all other requests (GET, POST, etc.), set CORS headers on the response
  if (allowOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  next();
});

// Security Middleware
app.use(helmet({
  contentSecurityPolicy: false,
}));

// CORS Configuration - Allow React Native and development access
// CORS Configuration
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) { return callback(null, true); }

    const allowedOrigins = process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',')
      : [];

    // Always allow specific local origins for development/hybrid setups
    // even in "production" mode (e.g. when running locally with prod flag)
    const localOrigins = [
      'http://localhost:8081',
      'http://localhost:8082',
      'http://localhost:5000',
      'http://localhost:5001',
      'http://127.0.0.1:8081',
      'http://127.0.0.1:5000',
    ];

    if (process.env.LOCAL_IP) {
      localOrigins.push(`http://${process.env.LOCAL_IP}:8081`);
      localOrigins.push(`http://${process.env.LOCAL_IP}:5000`);
    }

    // Combine all allowed origins
    const allAllowed = [...allowedOrigins, ...localOrigins];

    // Check if origin is allowed
    // Allow if:
    // 1. Origin is in the allowed list
    // 2. OR environment is NOT production
    if (allAllowed.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      console.log('❌ CORS blocked origin:', origin);
      console.log('   Allowed origins:', allAllowed);
      console.log('   Environment:', process.env.NODE_ENV);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
};

app.use(cors(corsOptions));

// RazorpayX webhook must be raw-body parsed and unauthenticated.
app.use('/api/razorpayx/webhook', express.raw({ type: 'application/json' }), razorpayxWebhookRoutes);

// Rate Limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  message: {
    error: 'Too many requests from this IP, please try again later.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}

// Note: static hosting for research domains JSON and favicon handling removed
// The domains JSON is now handled externally (Supabase or other storage) per project decision.

// Swagger Configuration
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'MentorEDGE API',
      version: '1.0.0',
      description: 'API Documentation for MentorEDGE Backend',
      contact: {
        name: 'MentorEDGE Team',
      },
    },
    servers: [
      {
        url: process.env.NODE_ENV === 'production'
          ? 'https://mentoredge-backend-1.onrender.com'
          : `http://localhost:${process.env.PORT || 5000}`,
        description: process.env.NODE_ENV === 'production' ? 'Production Server' : 'Development Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  },
  apis: ['./routes/*.js', './docs/*.js'], // Path to the API docs
};

const swaggerDocs = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));

// Health check route
app.get('/health', (req, res) => {
  const { isOpenAIConfigured } = require('./services/openaiService');
  const twilioCredentials = {
    accountSid: Boolean(process.env.TWILIO_ACCOUNT_SID),
    apiKey: Boolean(process.env.TWILIO_API_KEY),
    apiSecret: Boolean(process.env.TWILIO_API_SECRET),
    authToken: Boolean(process.env.TWILIO_AUTH_TOKEN),
    statusCallbackUrl: Boolean(process.env.TWILIO_STATUS_CALLBACK_URL),
    enforceRecording: process.env.TWILIO_ENFORCE_RECORDING ?? '(default)',
  };
  const twilioConfigured = twilioCredentials.accountSid && twilioCredentials.apiKey && twilioCredentials.apiSecret;

  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    services: {
      openai: isOpenAIConfigured() ? 'configured' : 'not configured',
      twilioVideo: twilioConfigured ? 'configured' : 'not configured',
      twilioVideoDetails: twilioCredentials,
    },
    release: {
      commit: releaseCommit,
      buildTime: releaseBuildTime,
    },
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'MentorEDGE Backend API',
    status: 'running',
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    release: {
      commit: releaseCommit,
      buildTime: releaseBuildTime,
    },
    endpoints: {
      health: '/health',
      auth: '/api/auth/*',
      institutions: '/api/institutions',
      payments: '/api/payments/*',
      wallet: '/api/wallet/*',
      users: '/api/users/*',
      upload: '/api/upload/*',
      resources: '/api/resources/*',
      journals: '/api/journals',
      ft50: '/api/ft50',
      utd24: '/api/utd24',
      conferences: '/api/conferences',
      grants: '/api/grants',
      qa: '/api/qa/*',
      ai: '/api/ai/*',
      sessions: '/api/sessions/*',
    },
    documentation: 'Visit /api-docs for full API documentation',
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/wallet', authenticateToken, walletRoutes);
app.use('/api/institutions', institutionRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/users', authenticateToken, userRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/resources', resourceRoutes);
app.use('/api/journals', journalsRoutes);
app.use('/api/ft50', ft50Routes);
app.use('/api/utd24', utd24Routes);
app.use('/api/conferences', conferencesRoutes);
app.use('/api/grants', grantsRoutes);
app.use('/api/research', researchRoutes);
app.use('/api/skills', skillsRoutes);
app.use('/api/qa', authenticateToken, qaRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/bookmarks', authenticateToken, bookmarksRoutes);
app.use('/api/sessions', authenticateToken, sessionsRoutes);
app.use('/api/paper-finder', authenticateToken, paperFinderRoutes);
app.use('/api/learning', authenticateToken, learningRoutes);
app.use('/api/reading-list', authenticateToken, readingListRoutes);
app.use('/api/citations', authenticateToken, citationsRoutes);
app.use('/api/writing-thesis', authenticateToken, writingThesisRoutes);
app.use('/api/community', authenticateToken, communityRoutes);
app.use('/internal/wallet', internalWalletRoutes);

// Webhook Routes (no auth - verified by Twilio signature)
app.use('/webhooks/twilio/video', twilioVideoWebhookRoutes);

// Catch-all route for undefined endpoints
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'Route not found',
    path: req.originalUrl,
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received. Shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received. Shutting down gracefully...');
  process.exit(0);
});

// Start server only if run directly
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 MentorEDGE Backend Server running on port ${PORT}`);
    console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 Health check: http://localhost:${PORT}/health`);
    if (process.env.LOCAL_IP) {
      console.log(`🌐 Network access: http://${process.env.LOCAL_IP}:${PORT}/health`);
    }

    // Auto-complete past sessions on startup
    const autoCompletePastSessions = async () => {
      try {
        const { supabase } = require('./config/supabase');
        const { data, error } = await supabase
          .from('sessions')
          .update({ status: 'completed' })
          .lt('scheduled_end', new Date().toISOString())
          .not('status', 'in', '("completed","cancelled")')
          .select('id');

        if (error) {
          console.error('❌ Auto-complete sessions error:', error.message);
        } else {
          const count = data ? data.length : 0;
          if (count > 0) {
            console.log(`✅ Auto-completed ${count} past session(s)`);
          }
        }
      } catch (err) {
        console.error('❌ Auto-complete sessions failed:', err.message);
      }
    };

    await autoCompletePastSessions();
    // Run every 15 minutes to catch newly expired sessions
    setInterval(autoCompletePastSessions, 15 * 60 * 1000);

    if (process.env.WALLET_RECONCILIATION_ENABLED === 'true') {
      const { runWalletReconciliation } = require('./workers/walletReconciliationWorker');
      const reconcileIntervalMinutes = parseInt(process.env.WALLET_RECONCILIATION_INTERVAL_MINUTES || '10', 10);

      const runReconciliationSafe = async () => {
        try {
          const result = await runWalletReconciliation();
          console.log('🧮 Wallet reconciliation:', JSON.stringify(result));
        } catch (err) {
          console.error('❌ Wallet reconciliation run failed:', err.message);
        }
      };

      await runReconciliationSafe();
      setInterval(runReconciliationSafe, reconcileIntervalMinutes * 60 * 1000);
    }
  });
}

module.exports = app;
