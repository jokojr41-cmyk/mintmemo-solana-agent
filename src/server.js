// MintMemo local/public-demo server. Node stdlib only. The API behavior is
// shared with Vercel Functions through src/handler.js; this file only adds
// the long-lived local HTTP listener and serves public/index.html at /.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { configFromEnv } from './adapters.js';
import {
  handleAnalyze,
  handleHealth,
  sendJson,
  sendResponse,
} from './handler.js';

export { RateLimiter, TtlCache, analyze } from './handler.js';

const cfg = configFromEnv();
const indexHtml = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(req, res, 405, { error: 'method not allowed' }, { allow: 'GET, HEAD' });
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      return sendResponse(req, res, 200, 'text/html; charset=utf-8', indexHtml);
    }
    if (url.pathname === '/api/health') return handleHealth(req, res);
    if (url.pathname === '/api/analyze') return handleAnalyze(req, res);
    return sendJson(req, res, 404, { error: 'not found' });
  } catch {
    return sendJson(req, res, 502, { error: 'request failed; retry shortly' });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(cfg.port, () => {
    console.log(`MintMemo listening on http://localhost:${cfg.port}`);
    console.log(cfg.cgKey
      ? `Live mode configured (CoinGecko plan: ${cfg.cgPlan}). Fixture mode remains available and labelled.`
      : 'No COINGECKO_API_KEY set: fixture mode only (synthetic, labelled).');
  });
}

export default server;
