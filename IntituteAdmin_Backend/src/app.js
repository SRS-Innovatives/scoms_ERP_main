/**
 * Institute Admin Express App
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const apiRoutes = require('./routes/apiRoutes');
const publicRoutes = require('./routes/publicRoutes');
const { errorHandler, sendHealth, installProcessAlerts } = require('../../shared');

const app = express();
app.set('trust proxy', 1); // real client IP behind Render's proxy — otherwise all users share one rate-limit bucket

// CORS_ORIGINS: comma-separated frontend URLs allowed in production; unset = allow all (local dev)
const corsOrigins = process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()) : '*';

app.use(helmet());
// Public pre-admission API is called from each institution's own website — always open
app.use('/api/v1/public', cors());
app.use(cors({ origin: corsOrigins }));
app.use(express.json({ limit: '8mb' })); // raised from the 100kb default — the institution logo is sent as a base64 data URI

// crash + server-error alerts (see shared/monitoring/alerts.js); /health?strict=1 answers 503 when the database is down
installProcessAlerts('SCOMS Institute Admin Backend');
app.get('/health', async (req, res) => {
  await sendHealth(req, res, 'SCOMS Institute Admin Backend');
});

// Platform Maintenance Mode (Super Admin → System) — 503 for these portals while it is on
app.use(['/api/v1/public', '/api/v1/admin'], require('../../shared/middleware/maintenanceMode').blockDuringMaintenance);
app.use('/api/v1/public', publicRoutes);
app.use('/api/v1/admin', apiRoutes);
// Push circulars / announcements / admin notifications to the mobile apps from this process
// (scoms-app-backend/src/mobileRoutes.js) — no separate gateway or shared secret needed.
require('../../scoms-app-backend/src/mobileRoutes').enableLocalPush();
// Profile photos + institution logos as cacheable image files (signed links — see shared/media/mediaUrl.js)
app.use('/api/v1/media', require('../../shared/media/mediaRoutes'));
// Online payments: return from PhonePe / Paytm, the Paytm hand-off page, gateway webhooks (shared/payments)
app.use('/api/v1/payments', require('../../shared/payments/paymentRoutes'));
// the single login page's "which portal is this account for?" step (shared/auth/portalRoutes.js)
app.use('/api/v1/auth', require('../../shared/auth/portalRoutes'));
app.use(errorHandler);

module.exports = app;
