import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

import catalogRoutes from './routes/catalog.js';
import orderRoutes from './routes/orders.js';
import paymentRoutes from './routes/payments.js';
import customerRoutes from './routes/customer.js';
import adminRoutes from './routes/admin.js';
import { hosted, table, query } from './config/hosted.js';
import { isSupabaseConfigured } from './config/supabase.js';

const app = express();
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').trim().replace(/\/+$/, '');
const origins = [frontend, ...(process.env.EXTRA_FRONTEND_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)];

app.use(helmet());
app.use(
  cors({
    origin: origins,
    credentials: true,
    exposedHeaders: ['Retry-After'],
  })
);
app.use(express.json({
  limit: '2mb',
  verify(req, res, buffer) {
    if (req.path === '/api/webhooks/cutluy') req.rawBody = buffer.toString('utf8');
  },
}));
app.use(morgan('dev'));

function limitRequests(limit, windowMs = 60_000) {
  return rateLimit({
    windowMs, limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        success: false, code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again in ' + res.get('Retry-After') + ' seconds.',
      });
    },
  });
}

// A pending payment polls every three seconds. Keep those reads independent of browsing and writes.
const catalogLimit = limitRequests(120);
const statusLimit = limitRequests(60);
const dashboardLimit = limitRequests(90);
const apiLimit = limitRequests(200, 15 * 60_000);
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    const path = req.path.toLowerCase();
    if (path === '/health' || path === '/ready') return next();
    if (/^\/khqr\/cutluy-status\//.test(path)) return statusLimit(req, res, next);
    if (/^\/(games|products|packages|categories|promotions|site-content)(\/|$)/.test(path)) {
      return catalogLimit(req, res, next);
    }
    if (path.startsWith('/admin/')) return dashboardLimit(req, res, next);
  }
  return apiLimit(req, res, next);
});

// Root & Health check
app.get('/', (req, res) => {
  res.json({
    success: true,
    service: 'MEOW STORE API',
    status: 'RUNNING',
    supabaseConnected: isSupabaseConfigured,
    health: '/api/health',
    games: '/api/games',
  });
});

app.get('/admin', (req, res) => {
  res.redirect(`${frontend}/admin`);
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    service: 'MEOW STORE API',
    status: 'OK',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/ready', async (req, res) => {
  try {
    if (hosted) {
      const missing = ['FRONTEND_URL','VNGZZ_API_KEY','CUTLUY_API_KEY','CUTLUY_WEBHOOK_SECRET',
        'SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'].filter(key => !process.env[key]?.trim());
      if (missing.length) return res.status(503).json({ ready: false, code: 'MISSING_CONFIGURATION', missing });
    }
    if (hosted || isSupabaseConfigured) {
      // Keep PostgREST's error body for missing tables without reading any rows.
      const tables = ['games', 'products', 'orders', 'profiles', 'roles', 'package_overrides'];
      if (hosted) tables.push('provider_orders');
      await Promise.all(tables.map(name => query(table(name).select('*').limit(0))));
    }
    res.json({ ready: true });
  } catch {
    res.status(503).json({ ready: false, code: 'DATABASE_UNAVAILABLE' });
  }
});

// Mount API modules
app.use('/api', catalogRoutes);
app.use('/api', orderRoutes);
app.use('/api', paymentRoutes);
app.use('/api', customerRoutes);
app.use('/api', adminRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Global error handler
app.use((err, req, res, next) => {
  if (err.code === 'PGRST205') {
    return res.status(503).json({
      success: false,
      code: 'DATABASE_SETUP_REQUIRED',
      message: 'Store tables are missing. Complete the Supabase database setup and refresh.',
    });
  }
  // PostgREST returns transport failures as plain error objects.
  if (err.message === 'TypeError: fetch failed' && typeof err.details === 'string') {
    return res.status(503).json({
      success: false,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Cannot reach Supabase. Check the backend network connection and retry.',
    });
  }
  const status = err.statusCode || 500;
  res.status(status).json({
    success: false,
    code: err.code || 'INTERNAL_ERROR',
    message: hosted && status === 500 ? 'Internal Server Error' : err.message || 'Internal Server Error',
  });
});

export default app;
