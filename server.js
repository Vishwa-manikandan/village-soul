// Vilai Sollu — zero-dependency Node server.
// Serves the voice app and a small JSON API. No secret keys needed.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Engine = require('./public/js/engine.js');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

// Pilot metrics (in memory): how often voice understands farmers, how often we fall back to keypad.
const stats = {
  startedAt: new Date().toISOString(), calls: 0, completedCalls: 0, voiceTurns: 0, understood: 0,
  understoodFirstTry: 0, notHeard: 0, notUnderstood: 0, keypadFallbacks: 0, dealsChecked: 0,
};
const callsWithFallback = new Set();

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  // Some hosts (e.g. Vercel) hand over an already parsed JSON body.
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 10000) { reject(new Error('Body too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function validSlots(b) {
  const crop = Engine.CROPS[b.crop] ? b.crop : null;
  if (!crop) return null;
  return {
    crop,
    variety: crop === 'tomato' && Engine.VARIETIES[b.variety] ? b.variety : crop === 'tomato' ? 'country' : null,
    grade: Engine.GRADES[b.grade] ? b.grade : 'medium',
    qty: Math.max(0, Math.min(10000, Number(b.qty) || 0)),
    unit: Engine.UNIT_KG[b.unit] ? b.unit : 'crate',
  };
}

function metrics() {
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return Object.assign({}, stats, {
    understoodRate: pct(stats.understood, stats.voiceTurns),
    firstTryRate: pct(stats.understoodFirstTry, stats.voiceTurns),
    keypadCallRate: pct(callsWithFallback.size, stats.calls),
    targets: { firstTryRate: 85, keypadCallRate: 15 },
  });
}

const api = {
  'GET /health': () => ({ ok: true }),
  'GET /api/prices': () => ({
    updated: Engine.PRICE_TIME.en,
    costPerKm: Engine.COST_PER_KM,
    units: Engine.UNIT_KG,
    markets: Engine.MARKETS.map((m) => ({ id: m.id, name: m.en, nameTa: m.ta.name, km: m.km, prices: m.prices })),
  }),
  'POST /api/advice': (body) => {
    const slots = validSlots(body);
    if (!slots) return [400, { error: 'crop must be tomato, onion or brinjal' }];
    return { slots, ranking: Engine.rankMarkets(slots, body.hasTempo !== false) };
  },
  'POST /api/deal': (body) => {
    const slots = validSlots(body);
    const offer = Number(body.offer);
    if (!slots || !(offer > 0)) return [400, { error: 'crop and a positive offer are required' }];
    return Engine.evaluateDeal(slots, offer);
  },
  'POST /api/calls': () => {
    stats.calls++;
    return { callId: crypto.randomUUID() };
  },
  'POST /api/events': (body) => {
    const ev = String(body.event || '');
    const voice = body.source === 'speech' || body.source === 'text';
    if (voice && ['understood', 'not-heard', 'not-understood', 'keypad-fallback', 'end'].includes(ev)) stats.voiceTurns++;
    if (ev === 'understood' && voice) { stats.understood++; if (body.firstTry) stats.understoodFirstTry++; }
    if (ev === 'not-heard') stats.notHeard++;
    if (ev === 'not-understood') stats.notUnderstood++;
    if (ev === 'keypad-fallback') { stats.keypadFallbacks++; if (body.callId) callsWithFallback.add(String(body.callId).slice(0, 64)); }
    if (ev === 'end') stats.completedCalls++;
    if (body.deal) stats.dealsChecked++;
    return { ok: true };
  },
  'GET /api/stats': () => metrics(),
};

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

async function handle(req, res) {
  const route = req.method + ' ' + new URL(req.url, 'http://localhost').pathname;
  const handler = api[route];
  if (!handler) {
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
    return sendJson(res, 404, { error: 'Not found' });
  }
  try {
    const body = req.method === 'POST' ? await readJson(req) : {};
    const result = handler(body);
    if (Array.isArray(result)) return sendJson(res, result[0], result[1]);
    return sendJson(res, 200, result);
  } catch (e) {
    return sendJson(res, 400, { error: e.message });
  }
}

// Exported for serverless hosts (Vercel) that pass (req, res) to a handler.
module.exports = handle;

if (require.main === module) {
  http.createServer(handle).listen(PORT, HOST, () => {
    console.log(`Vilai Sollu running on http://localhost:${PORT}`);
  });
}
