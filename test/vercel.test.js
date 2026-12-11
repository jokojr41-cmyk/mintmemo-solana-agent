import { test } from 'node:test';
import assert from 'node:assert/strict';
import healthHandler from '../api/health.js';
import analyzeHandler from '../api/analyze.js';

function mockExchange({ method = 'GET', url = '/', headers = {} } = {}) {
  const req = {
    method,
    url,
    headers,
    socket: { remoteAddress: '203.0.113.10' },
  };
  const res = {
    statusCode: null,
    headers: null,
    body: undefined,
    writeHead(status, responseHeaders) {
      this.statusCode = status;
      this.headers = responseHeaders;
      return this;
    },
    end(body) {
      this.body = body;
      return this;
    },
  };
  return { req, res };
}

function jsonBody(res) {
  assert.equal(typeof res.body, 'string');
  return JSON.parse(res.body);
}

test('Vercel health handler: GET returns guards and security headers without secrets', async () => {
  const { req, res } = mockExchange({ url: '/api/health' });
  await healthHandler(req, res);

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['cache-control'], 'no-store');

  const body = jsonBody(res);
  assert.equal(body.ok, true);
  assert.equal(body.product, 'MintMemo');
  assert.equal(typeof body.liveModeConfigured, 'boolean');
  assert.match(body.guards, /per warm server\/function instance/);
  assert.doesNotMatch(res.body, /CG-[A-Za-z0-9_-]{8,}/);
});

test('Vercel analyze handler: invalid mint returns 400 with trace', async () => {
  const { req, res } = mockExchange({
    url: '/api/analyze?mode=fixture&mint=junk!!',
    headers: { 'x-forwarded-for': '198.51.100.20, 10.0.0.1' },
  });
  await analyzeHandler(req, res);

  assert.equal(res.statusCode, 400);
  const body = jsonBody(res);
  assert.match(body.error, /mint|base58|32/i);
  assert.ok(Array.isArray(body.trace));
  assert.equal(body.trace[0].status, 'failed');
});

test('Vercel analyze handler: fixture mint is labelled synthetic', async () => {
  const { req, res } = mockExchange({
    url: '/api/analyze?mode=fixture&mint=11111111111111111111111111111111',
    headers: { 'x-forwarded-for': '198.51.100.21' },
  });
  await analyzeHandler(req, res);

  assert.equal(res.statusCode, 200);
  const body = jsonBody(res);
  assert.equal(body.fixture, true);
  assert.equal(body.checks.length, 17);
  assert.match(JSON.stringify(body), /SYNTHETIC|synthetic/);
  assert.doesNotMatch(res.body, /CG-[A-Za-z0-9_-]{8,}/);
});

test('Vercel handlers: non-GET/HEAD methods are rejected', async () => {
  for (const handler of [healthHandler, analyzeHandler]) {
    const { req, res } = mockExchange({ method: 'POST', url: '/api/health' });
    await handler(req, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.allow, 'GET, HEAD');
    assert.equal(jsonBody(res).error, 'method not allowed');
  }
});

test('Vercel health handler: HEAD returns headers with no body', async () => {
  const { req, res } = mockExchange({ method: 'HEAD', url: '/api/health' });
  await healthHandler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body, undefined);
  assert.equal(res.headers['x-frame-options'], 'DENY');
});
