// Build a Vercel "Build Output API v3" bundle in .vercel/output without any deps.
// Static files come from public/; /api/* and /health run as one Node function.
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, '.vercel', 'output');
const staticDir = path.join(out, 'static');
const funcDir = path.join(out, 'functions', 'api.func');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(staticDir, { recursive: true });
fs.mkdirSync(path.join(funcDir, 'public', 'js'), { recursive: true });

// 1. Static site: everything under public/ is served from the domain root.
fs.cpSync(path.join(root, 'public'), staticDir, { recursive: true });

// 2. Function: the same handler the local server uses, plus the shared engine.
fs.copyFileSync(path.join(root, 'server.js'), path.join(funcDir, 'index.js'));
fs.copyFileSync(path.join(root, 'public', 'js', 'engine.js'), path.join(funcDir, 'public', 'js', 'engine.js'));

fs.writeFileSync(
  path.join(funcDir, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.js',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
    },
    null,
    2
  ) + '\n'
);

// 3. Routing: API paths go to the function, everything else is a static file.
fs.writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '/health', dest: '/api' },
        { src: '/api/(.*)', dest: '/api' },
        { handle: 'filesystem' },
      ],
    },
    null,
    2
  ) + '\n'
);

console.log('Built .vercel/output (static site + api function)');
