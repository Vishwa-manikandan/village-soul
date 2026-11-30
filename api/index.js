// Vercel entry point: reuse the same zero-dependency HTTP app from server.js.
// Vercel calls the exported (req, res) handler for /api/* and /health.
'use strict';

module.exports = require('../server.js');
