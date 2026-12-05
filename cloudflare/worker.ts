// Cloudflare Workers entry (backup host; the Node server in src/server.ts is the main one).
//   POST /twiml  -> TwiML that connects the call to our WebSocket
//   WS   /relay  -> handed to a fresh Durable Object, which runs one ConversationRelay session
//   GET  /health -> ok
// Each call gets its own Durable Object: it holds the WebSocket and the call's timers for as long
// as the call lasts, and Workers never put it to sleep mid-call the way free web hosts do.
import { DurableObject } from 'cloudflare:workers';
import corpusText from '../data/corpus.json'; // bundled as text (see "rules" in wrangler.jsonc)
import { setCorpusSource } from '../src/corpus.js';
import { relaySession, twiml } from '../src/relay.js';
import { validTwilioRequest } from '../src/twilio-signature.js';

setCorpusSource(() => corpusText as unknown as string);

type Env = {
  CALLS: DurableObjectNamespace;
  PUBLIC_HOST?: string;
  TWILIO_AUTH_TOKEN?: string;
};

export class CallSession extends DurableObject<Env> {
  async fetch(_req: Request): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const session = relaySession({ send: (d) => server.send(d), isOpen: () => server.readyState === 1 });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      this.ctx.waitUntil(session.onClose());
    };
    server.addEventListener('message', (e: MessageEvent) =>
      session.onMessage(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data as ArrayBuffer)),
    );
    server.addEventListener('close', close);
    server.addEventListener('error', close);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    // With TWILIO_AUTH_TOKEN set, only requests signed by Twilio may start a call.
    const token = env.TWILIO_AUTH_TOKEN || '';
    const signature = req.headers.get('x-twilio-signature');
    if (url.pathname === '/twiml') {
      if (token) {
        const params: Record<string, string> = {};
        if (req.method === 'POST') for (const [k, v] of (await req.formData()).entries()) params[k] = String(v);
        if (!(await validTwilioRequest(token, signature, req.url, params))) return new Response('forbidden', { status: 403 });
      }
      return new Response(twiml(env.PUBLIC_HOST || url.host), { headers: { 'content-type': 'text/xml' } });
    }
    if (url.pathname === '/relay') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
      if (token && !(await validTwilioRequest(token, signature, req.url))) return new Response('forbidden', { status: 403 });
      return env.CALLS.get(env.CALLS.newUniqueId()).fetch(req);
    }
    return new Response('not found', { status: 404 });
  },
};
