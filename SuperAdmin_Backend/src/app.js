/**
 * Super Admin Express App Initialization
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const apiRoutes = require('./routes/apiRoutes');
const { errorHandler, sendHealth, installProcessAlerts } = require('../../shared');

const app = express();
app.set('trust proxy', 1); // real client IP behind Render's proxy — otherwise all users share one rate-limit bucket

// CORS_ORIGINS: comma-separated frontend URLs allowed in production; unset = allow all (local dev)
const corsOrigins = process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()) : '*';

app.use(helmet());
app.use(cors({ origin: corsOrigins }));
app.use(express.json({ limit: '8mb' })); // raised from the 100kb default — institution logos are sent as base64 data URIs

// Base Route
// crash + server-error alerts (see shared/monitoring/alerts.js); /health?strict=1 answers 503 when the database is down
installProcessAlerts('SCOMS Super Admin Backend');
app.get('/health', async (req, res) => {
  await sendHealth(req, res, 'SCOMS Super Admin Backend');
});

// API Routes Mounted at Versioned Endpoint
app.use('/api/v1/super-admin', apiRoutes);
// Push platform notifications to the mobile apps from this process (scoms-app-backend/src/mobileRoutes.js)
require('../../scoms-app-backend/src/mobileRoutes').enableLocalPush();

// Profile photos + institution logos as cacheable image files (signed links — see shared/media/mediaUrl.js)
app.use('/api/v1/media', require('../../shared/media/mediaRoutes'));
// Online payments: return from PhonePe / Paytm, the Paytm hand-off page, gateway webhooks (shared/payments)
app.use('/api/v1/payments', require('../../shared/payments/paymentRoutes'));
// the single login page's "which portal is this account for?" step (shared/auth/portalRoutes.js)
app.use('/api/v1/auth', require('../../shared/auth/portalRoutes'));

// Global Error Handler
app.use(errorHandler);

module.exports = app;
