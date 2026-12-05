import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { twilioSignature, validTwilioRequest } from '../src/twilio-signature.js';

// Expected values computed independently with Python's hmac module (HMAC-SHA1, base64).
const PARAMS = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };

test('signs a webhook URL plus sorted POST parameters', async () => {
  assert.equal(await twilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', PARAMS), '0/KCTR6DLpKmkAf8muzZqo1nDgQ=');
});

test('signs a WebSocket URL with no parameters', async () => {
  assert.equal(await twilioSignature('test-token', 'wss://hotline.example.com/relay'), 'Vl2XBysjVxDyzcNPCqDbXt9EzXA=');
});

test('accepts the URL with another scheme, rejects wrong token, wrong URL and missing signature', async () => {
  const sig = 'Vl2XBysjVxDyzcNPCqDbXt9EzXA=';
  assert.equal(await validTwilioRequest('test-token', sig, 'https://hotline.example.com/relay'), true);
  assert.equal(await validTwilioRequest('other-token', sig, 'wss://hotline.example.com/relay'), false);
  assert.equal(await validTwilioRequest('test-token', sig, 'wss://evil.example.com/relay'), false);
  assert.equal(await validTwilioRequest('test-token', null, 'wss://hotline.example.com/relay'), false);
  assert.equal(await validTwilioRequest('', sig, 'wss://hotline.example.com/relay'), false);
});

test('with TWILIO_AUTH_TOKEN set, the server refuses unsigned calls and accepts Twilio-signed ones', async () => {
  process.env.TWILIO_AUTH_TOKEN = 'test-token';
  process.env.PUBLIC_HOST = 'hotline.example.com';
  const { startServer } = await import('../src/server.js');
  const server = startServer(0);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;

  const open = (headers: Record<string, string>) =>
    new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, { headers });
      ws.once('open', () => {
        ws.close();
        resolve(101);
      });
      ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.once('error', () => resolve(-1));
    });

  try {
    assert.equal(await open({}), 403);
    assert.equal(await open({ 'x-twilio-signature': 'bm90IGEgc2lnbmF0dXJl' }), 403);
    assert.equal(await open({ 'x-twilio-signature': await twilioSignature('test-token', 'wss://hotline.example.com/relay') }), 101);

    const body = new URLSearchParams(PARAMS).toString();
    const post = async (signature?: string) =>
      (await fetch(`http://127.0.0.1:${port}/twiml`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', ...(signature ? { 'x-twilio-signature': signature } : {}) },
        body,
      })).status;
    assert.equal(await post(), 403);
    assert.equal(await post(await twilioSignature('test-token', 'https://hotline.example.com/twiml', PARAMS)), 200);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
});
