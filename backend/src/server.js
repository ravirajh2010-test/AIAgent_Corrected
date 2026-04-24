/**
 * QA Agent Backend Server
 * Main application entry point
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');

// Middleware
const { errorHandler, requestLogger, notFound } = require('./middleware/errorHandler');

// Routes
const adoRoutes = require('./routes/adoRoutes');
const documentRoutes = require('./routes/documentRoutes');
const automationRoutes = require('./routes/automationRoutes');
const requirementsRoutes = require('./routes/requirementsRoutes');
const executionRoutes = require('./routes/executionRoutes');
const selfHealRoutes = require('./routes/selfHealRoutes');
const reportRoutes = require('./routes/reportRoutes');
const crawlRoutes = require('./routes/crawlRoutes');
const frameworkRoutes = require('./routes/frameworkRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const orchestrationRoutes = require('./routes/orchestrationRoutes');
const { getScheduler } = require('./services/scheduler/testScheduler');

const app = express();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: false,  // Allow iframe embedding for playwright reports
  crossOriginEmbedderPolicy: false
}));
// Allow any local dev port (Vite may fall back to 5174/5175 if 5173 is taken).
// In production, FRONTEND_URL should be set explicitly.
const allowLocalhostRegex = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) return callback(null, true);
    if (allowLocalhostRegex.test(origin)) return callback(null, true);
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true
}));

// Compression (skip for SSE streams)
app.use(compression({
  filter: (req, res) => {
    if (res.getHeader('Content-Type') === 'text/event-stream') return false;
    return compression.filter(req, res);
  }
}));

// Body parsing
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Logging
app.use(requestLogger);

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV
  });
});

// API Routes
app.use('/api/ado', adoRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/requirements', requirementsRoutes);
app.use('/api/execution', executionRoutes);
app.use('/api/healing', selfHealRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/crawl', crawlRoutes);
app.use('/api/framework', frameworkRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/orchestration', orchestrationRoutes);

// 404 handler
app.use(notFound);

// Error handling
app.use(errorHandler);

// Start server
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🚀 QA Agent Backend running on port ${PORT}`);
  console.log(`📡 Environment: ${process.env.NODE_ENV}`);
  console.log(`🔌 CORS enabled for: ${process.env.FRONTEND_URL || 'http(s)://localhost:* (dev)'}`);
  // Initialize test scheduler (restores saved schedules)
  getScheduler();
});

module.exports = app;
