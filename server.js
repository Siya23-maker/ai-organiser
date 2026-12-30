// Tiny local server: serves the app and keeps your Claude API key on your machine.
// No packages needed — just Node 18+.  Run:  node server.js
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { organiseWithClaude, askClaude, DEFAULT_MODEL } from './src/claude.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

// Load .env without a dependency (KEY=value lines).
if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};
const PUBLIC = ['index.html', 'styles.css', 'app.js', 'src/', 'samples/', 'favicon.svg'];

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 200_000) throw new Error('Note is too long');
  }
  return JSON.parse(data || '{}');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/api/health') {
      return send(res, 200, { ai: Boolean(API_KEY), model: MODEL });
    }
    if (url.pathname === '/api/organise' && req.method === 'POST') {
      if (!API_KEY) return send(res, 503, { error: 'No ANTHROPIC_API_KEY set on the server' });
      const { text, today } = await readBody(req);
      if (!text || typeof text !== 'string') return send(res, 400, { error: 'Send { text }' });
      const out = await organiseWithClaude(text, today ? new Date(today) : new Date(), { apiKey: API_KEY, model: MODEL });
      return send(res, 200, out);
    }
    if (url.pathname === '/api/ask' && req.method === 'POST') {
      if (!API_KEY) return send(res, 503, { error: 'No ANTHROPIC_API_KEY set on the server' });
      const { question, context, today } = await readBody(req);
      const answer = await askClaude(question, context, today ? new Date(today) : new Date(), { apiKey: API_KEY, model: MODEL });
      return send(res, 200, { answer });
    }

    // Static files (only the app's own files — never .env).
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '') || 'index.html';
    if (!PUBLIC.some(p => path === p || (p.endsWith('/') && path.startsWith(p)))) return send(res, 404, 'Not found', 'text/plain');
    const file = await readFile(join(ROOT, path));
    return send(res, 200, file, TYPES[extname(path)] || 'application/octet-stream');
  } catch (err) {
    const status = err.code === 'ENOENT' ? 404 : 502;
    return send(res, status, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`AI Organiser running on http://localhost:${PORT}`);
  console.log(API_KEY ? `Claude is ON (model: ${MODEL})` : 'Claude is OFF — add ANTHROPIC_API_KEY to .env. Smart rules mode still works.');
});
