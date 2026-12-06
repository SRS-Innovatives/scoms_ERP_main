/**
 * Student Express App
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
app.use(express.json({ limit: '8mb' })); // raised from the 100kb default — profile photos are sent as base64 data URIs

// crash + server-error alerts (see shared/monitoring/alerts.js); /health?strict=1 answers 503 when the database is down
installProcessAlerts('SCOMS Student Backend');
app.get('/health', async (req, res) => {
  await sendHealth(req, res, 'SCOMS Student Backend');
});

// Platform Maintenance Mode (Super Admin → System) — 503 for these portals while it is on
app.use('/api/v1/student', require('../../shared/middleware/maintenanceMode').blockDuringMaintenance);
app.use('/api/v1/student', apiRoutes);
// The Student / Parent mobile app (/api/v1/mobile/student/*) is served by this same service
// in production — scoms-app-backend/src/mobileRoutes.js. Also delivers push in-process.
app.use(require('../../scoms-app-backend/src/mobileRoutes').mobileRouterFor('student'));
// Profile photos + institution logos as cacheable image files (signed links — see shared/media/mediaUrl.js)
app.use('/api/v1/media', require('../../shared/media/mediaRoutes'));
// Online payments: return from PhonePe / Paytm, the Paytm hand-off page, gateway webhooks (shared/payments)
app.use('/api/v1/payments', require('../../shared/payments/paymentRoutes'));
// the single login page's "which portal is this account for?" step (shared/auth/portalRoutes.js)
app.use('/api/v1/auth', require('../../shared/auth/portalRoutes'));
app.use(errorHandler);

module.exports = app;
