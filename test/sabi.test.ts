import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getSection } from '../src/corpus.js';
import { askSabi, sabiIds } from '../src/sabi.js';

const acja14 = getSection('acja:14')!;
const quote = acja14.text.split(/\s+/).slice(0, 12).join(' ');

test('sabiIds keeps verified, well-supported sections the hotline knows', () => {
  const ids = sabiIds(
    {
      citations: [
        { statute: 'acja', section: 14, support: 0.9, quote },
        { statute: 'acja', section: 14, support: 0.9, quote }, // duplicate
        { statute: 'police-act', section: 99999, support: 0.9 }, // not in the corpus
        { statute: 'police-act', section: 40, support: 0.1 }, // too little agreement
        { statute: 'constitution', section: 35, support: 0.8, quote: 'police may hold anyone for a month' }, // quote not in the section
      ],
    },
    0.3,
  );
  assert.deepEqual(ids, ['acja:14']);
});

test('quote check ignores punctuation and case, like the Sabi gateway', () => {
  const loose = quote.toUpperCase().replace(/[(),.;:]/g, ' ');
  assert.deepEqual(sabiIds({ citations: [{ statute: 'acja', section: 14, support: 1, quote: loose }] }, 0.3), ['acja:14']);
});

async function gateway(handler: (body: string) => { status?: number; json?: unknown; delayMs?: number }): Promise<[Server, string]> {
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const r = handler(body);
      setTimeout(() => {
        res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(r.json ?? {}));
      }, r.delayMs ?? 0);
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return [srv, `http://127.0.0.1:${(srv.address() as AddressInfo).port}`];
}

test('askSabi posts the question and returns checked ids', async () => {
  let seen = '';
  const [srv, url] = await gateway((b) => {
    seen = b;
    return { json: { miners_used: 3, citations: [{ statute: 'acja', section: 14, support: 1, quote }] } };
  });
  process.env.SABI_GATEWAY_URL = url;
  try {
    const r = await askSabi('Police arrested my brother', new AbortController().signal);
    assert.deepEqual(r.ids, ['acja:14']);
    assert.equal(r.minersUsed, 3);
    assert.equal(JSON.parse(seen).question, 'Police arrested my brother');
  } finally {
    delete process.env.SABI_GATEWAY_URL;
    srv.close();
  }
});

test('with uniform weights (no incentive paid yet) one miner alone is not enough', async () => {
  const one = 1 / 3; // a section only one of three miners put first
  const agreed = 1 / 3 + 0.5 / 3; // first for one miner, second for another
  const [srv, url] = await gateway(() => ({
    json: {
      miners_used: 3,
      uniform_weights: true,
      citations: [
        { statute: 'acja', section: 14, support: agreed, quote },
        { statute: 'police-act', section: 40, support: one },
      ],
    },
  }));
  process.env.SABI_GATEWAY_URL = url;
  try {
    assert.deepEqual((await askSabi('q', new AbortController().signal)).ids, ['acja:14']);
  } finally {
    delete process.env.SABI_GATEWAY_URL;
    srv.close();
  }
});

test('a slow or failing gateway gives no ids instead of holding up the call', async () => {
  const [slow, slowUrl] = await gateway(() => ({ delayMs: 1500, json: { citations: [{ statute: 'acja', section: 14, support: 1 }] } }));
  const [bad, badUrl] = await gateway(() => ({ status: 502, json: { error: 'x' } }));
  process.env.SABI_TIMEOUT_MS = '200';
  try {
    process.env.SABI_GATEWAY_URL = slowUrl;
    const t0 = Date.now();
    const r = await askSabi('q', new AbortController().signal);
    assert.deepEqual(r.ids, []);
    assert.ok(r.error);
    assert.ok(Date.now() - t0 < 1000);
    process.env.SABI_GATEWAY_URL = badUrl;
    assert.equal((await askSabi('q', new AbortController().signal)).error, 'http 502');
  } finally {
    delete process.env.SABI_GATEWAY_URL;
    delete process.env.SABI_TIMEOUT_MS;
    slow.closeAllConnections();
    slow.close();
    bad.close();
  }
});
