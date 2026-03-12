require('dotenv').config();
const express      = require('express');
const helmet       = require('helmet');
const cors         = require('cors');
const morgan       = require('morgan');
const cookieParser = require('cookie-parser');
const path         = require('path');

const { generalLimiter } = require('./middleware/rateLimiter');
const authRoutes    = require('./routes/auth');
const reviewRoutes  = require('./routes/reviews');
const resumeRoutes  = require('./routes/resumes');

const app  = express();
const PORT = process.env.PORT || 5000;

// ─── Trust proxy (required on Railway / Render / Heroku) ──────────
app.set('trust proxy', 1);

// ─── Security headers ─────────────────────────────────────────────
app.use(helmet({ crossOriginEmbedderPolicy: false, contentSecurityPolicy: false }));

// ─── CORS ─────────────────────────────────────────────────────────
const allowedOrigins = [
  process.env.FRONTEND_URL,
  'http://localhost:3000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
].filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin && process.env.NODE_ENV === 'development') return cb(null, true);
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
}));

// ─── Body parsing ─────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// ─── Logging ──────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test')
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ─── Serve frontend static files ─────────────────────────────────
// HTML/CSS/JS files live in /public — served at root
app.use(express.static(path.join(__dirname, '..', 'public')));

// ─── Rate limiter on all API routes ───────────────────────────────
app.use('/api', generalLimiter);

// ─── API Routes ───────────────────────────────────────────────────
app.use('/api/auth',    authRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/resumes', resumeRoutes);

// ─── Health check ─────────────────────────────────────────────────
app.get('/api/health', (req, res) =>
  res.json({ success: true, status: 'healthy', env: process.env.NODE_ENV, ts: new Date().toISOString() })
);

// ─── SPA fallback: serve index.html for all non-API routes ───────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ─── 404 / Error handlers ─────────────────────────────────────────
app.use((req, res) => res.status(404).json({ success: false, error: 'Route not found.' }));
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  if (err.message?.startsWith('CORS blocked'))
    return res.status(403).json({ success: false, error: err.message });
  res.status(err.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' ? 'Internal server error.' : err.message,
  });
});

// ─── Start ────────────────────────────────────────────────────────
const server = app.listen(PORT, () => {
  console.log(`\n🚀 ResumeAI running on http://localhost:${PORT}`);
  console.log(`   API:    http://localhost:${PORT}/api`);
  console.log(`   Health: http://localhost:${PORT}/api/health\n`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));

module.exports = app;
