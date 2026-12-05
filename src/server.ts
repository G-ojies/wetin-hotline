// HTTP + WebSocket server for Twilio ConversationRelay.
//   POST /twiml  -> TwiML that connects the call to our WebSocket (set as the number's voice webhook)
//   WS   /relay  -> ConversationRelay session: Twilio sends transcribed speech, we send text to speak
//   GET  /health -> ok
import './env.js';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { relaySession, twiml } from './relay.js';
import { validTwilioRequest } from './twilio-signature.js';

export { twiml };

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_HOST = process.env.PUBLIC_HOST || ''; // e.g. wetin-hotline.onrender.com
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const sig = (req: http.IncomingMessage) => {
  const h = req.headers['x-twilio-signature'];
  return Array.isArray(h) ? h[0] : h;
};

export function startServer(port = PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (url.pathname === '/twiml') {
      const host = PUBLIC_HOST || String(req.headers['x-forwarded-host'] || req.headers.host);
      void (async () => {
        if (AUTH_TOKEN) {
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const params = Object.fromEntries(new URLSearchParams(raw));
          if (!(await validTwilioRequest(AUTH_TOKEN, sig(req), `https://${host}${req.url}`, params))) {
            res.writeHead(403).end('forbidden');
            return;
          }
        }
        res.writeHead(200, { 'content-type': 'text/xml' }).end(twiml(host));
      })();
      return;
    }
    res.writeHead(404).end();
  });
  // With TWILIO_AUTH_TOKEN set, only WebSocket handshakes signed by Twilio may start a call.
  const wss = new WebSocketServer({
    server,
    path: '/relay',
    verifyClient: (info, done) => {
      if (!AUTH_TOKEN) return done(true);
      const host = PUBLIC_HOST || String(info.req.headers['x-forwarded-host'] || info.req.headers.host);
      validTwilioRequest(AUTH_TOKEN, sig(info.req), `wss://${host}${info.req.url}`).then(
        (ok) => done(ok, 403, 'forbidden'),
        () => done(false, 403, 'forbidden'),
      );
    },
  });
  wss.on('connection', (ws) => {
    const session = relaySession({ send: (d) => ws.send(d), isOpen: () => ws.readyState === ws.OPEN });
    ws.on('message', (raw) => session.onMessage(String(raw)));
    ws.on('close', session.onClose);
  });
  server.listen(port, () => console.log(`wetin hotline listening on :${port}`));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) startServer();
