/**
 * The four web portals, served by the same SCOMS server that serves the API — one address for everything on a
 * single host (DigitalOcean App Platform, docs/digitalocean.md):
 *
 *   /super-admin/*  → dist-web/super-admin   (SuperAdmin_module_forntend)
 *   /admin/*        → dist-web/admin         (IntituteAdmin_module_frontend; also / and anything unknown)
 *   /staff/*        → dist-web/staff         (Staff_module_frontend)
 *   /student/*      → dist-web/student       (Student_module_frontend)
 *
 * dist-web/ is built by scripts/build-web.mjs. Each portal is a single-page app, so a refresh or a shared link deep
 * inside it (/student/profile) must get THAT portal's index.html — never another portal's. /api/* and /health are
 * never answered here (they 404 as JSON if no API route took them).
 *
 * Headers are the ones the Vercel site sent (vercel.json): HSTS, nosniff, no framing, referrer and permissions
 * policies, and the content security policy in REPORT-ONLY mode — so a payment gateway's script or an outside image
 * is never blocked by surprise. Hashed asset files are cached for a year; index.html is always re-checked, so a new
 * deploy shows at once.
 *
 * No dist-web/ (local development, or SERVE_WEB=off): nothing is mounted and the server is API-only, as before.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');

const WEB_ROOT = path.join(__dirname, '..', 'dist-web');
const PORTALS = ['super-admin', 'admin', 'staff', 'student'];

const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com",
  'frame-src https://api.razorpay.com https://checkout.razorpay.com https://drive.google.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const webHeaders = (res) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")');
  res.setHeader('Content-Security-Policy-Report-Only', CSP_REPORT_ONLY);
};

const isApiPath = (p) => p === '/health' || p.startsWith('/api/');

/** Which portal a path belongs to ("/staff/attendance" → "staff"); anything else → the Institute Admin app. */
const portalOf = (p) => PORTALS.find((name) => p === `/${name}` || p.startsWith(`/${name}/`)) || 'admin';

const isBuilt = (root = WEB_ROOT) => PORTALS.every((p) => fs.existsSync(path.join(root, p, 'index.html')));

/** Mounts the portals on `app` when dist-web/ is built. → true if mounted. */
const mountWeb = (app, { root = WEB_ROOT } = {}) => {
  if (String(process.env.SERVE_WEB || '').toLowerCase() === 'off' || !isBuilt(root)) return false;

  // files that exist (hashed JS/CSS, images, favicons): long cache for /assets/, a short one for the rest
  app.use((req, res, next) => (isApiPath(req.path) ? next() : (webHeaders(res), next())));
  app.use(express.static(root, {
    index: false,
    fallthrough: true,
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', 'public, max-age=3600');
    },
  }));

  // every other page address: that portal's index.html (a refresh deep inside /student/... opens the Student app)
  app.get('*', (req, res, next) => {
    if (isApiPath(req.path)) return next();
    if (path.extname(req.path)) return next(); // a missing file (old asset), not a page: let it 404
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(root, portalOf(req.path), 'index.html'));
  });
  return true;
};

module.exports = { mountWeb, portalOf, isApiPath, WEB_ROOT, PORTALS };
