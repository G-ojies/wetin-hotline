// Optional second retriever: the Sabi subnet (github.com/G-ojies/sabi-subnet). Sabi miners
// compete to find the right statute section for a question; its gateway returns only citations
// whose quotes it has checked word for word against the same corpus this hotline uses
// (both pin corpus SHA-256 68c53bf6...). Set SABI_GATEWAY_URL to turn it on.
//
// The call never waits on it for long: it runs alongside the router and has a hard timeout,
// and the hotline's own search always runs too, so a slow or missing subnet only means the
// answer is built from local retrieval alone.
import { getSection } from './corpus.js';

export type SabiResult = { ids: string[]; ms: number; minersUsed: number; error?: string };

const TIMEOUT_MS = () => Number(process.env.SABI_TIMEOUT_MS || 2000);
/** Citations backed by less than this share of the agreeing miners' weight are left out. */
const MIN_SUPPORT = () => Number(process.env.SABI_MIN_SUPPORT || 0.3);

/** At most this many Sabi sections join the prompt, so they never crowd out local retrieval. */
const MAX_IDS = 2;

export function sabiEnabled(): boolean {
  return Boolean(process.env.SABI_GATEWAY_URL);
}

/** Sabi's normalisation (sabi/corpus.py normalise): NFKC, lower case, punctuation to spaces. */
function norm(t: string): string {
  return t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

type Citation = { statute: string; section: number | string; support?: number; quote?: string };

/** Turn a gateway reply into section ids this hotline knows. Unknown sections are ignored. */
export function sabiIds(reply: { citations?: Citation[] }, minSupport = MIN_SUPPORT()): string[] {
  const out: string[] = [];
  for (const c of reply.citations ?? []) {
    if ((c.support ?? 0) < minSupport) continue;
    const id = `${c.statute}:${c.section}`;
    const s = getSection(id);
    // The gateway already checked the quote; check again here so a misconfigured gateway
    // (other corpus) can never put a section in front of the model.
    if (!s || (c.quote && !norm(s.text).includes(norm(c.quote)))) continue;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export async function askSabi(question: string, signal: AbortSignal): Promise<SabiResult> {
  const t0 = Date.now();
  const url = process.env.SABI_GATEWAY_URL;
  if (!url) return { ids: [], ms: 0, minersUsed: 0, error: 'off' };
  try {
    const res = await fetch(url.replace(/\/+$/, '') + '/ask', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.SABI_GATEWAY_KEY ? { authorization: `Bearer ${process.env.SABI_GATEWAY_KEY}` } : {}),
      },
      body: JSON.stringify({ question: question.slice(0, 500) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS())]),
    });
    if (!res.ok) return { ids: [], ms: Date.now() - t0, minersUsed: 0, error: `http ${res.status}` };
    const j = (await res.json()) as { citations?: Citation[]; miners_used?: number; uniform_weights?: boolean };
    const used = j.miners_used ?? 0;
    // Before the chain has paid any incentive the gateway weighs every miner the same, junk
    // miners included; then only take a section that more than one miner backs.
    const floor = j.uniform_weights && used > 1 ? 1 / used + 1e-6 : 0;
    return { ids: sabiIds(j, Math.max(MIN_SUPPORT(), floor)).slice(0, MAX_IDS), ms: Date.now() - t0, minersUsed: used };
  } catch (err) {
    return { ids: [], ms: Date.now() - t0, minersUsed: 0, error: (err as Error).name || String(err) };
  }
}
