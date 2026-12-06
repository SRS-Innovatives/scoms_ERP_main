/**
 * /api/v1/auth/* — shared by every portal's backend (mounted on all of them and on the combined server), so
 * the single login page can ask whichever backend it talks to.
 *
 *   POST /portal { identifier, password } → { portal: 'SUPER_ADMIN' | 'INSTITUTE_ADMIN' | 'STAFF' | 'STUDENT' }
 *
 * Answers only after the password is right (shared/auth/unifiedAuth.js handleWhichPortal); creates no session.
 */
const express = require('express');
const { handleWhichPortal } = require('./unifiedAuth');
const { portalLookupLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
router.post('/portal', portalLookupLimiter, handleWhichPortal);

module.exports = router;
