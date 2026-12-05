// HTTP + WebSocket server for Twilio ConversationRelay.
//   POST /twiml  -> TwiML that connects the call to our WebSocket (set as the number's voice webhook)
//   WS   /relay  -> ConversationRelay session: Twilio sends transcribed speech, we send text to speak
//   GET  /health -> ok
import './env.js';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { relaySession, twiml } from './relay.js';

export { twiml };

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_HOST = process.env.PUBLIC_HOST || ''; // e.g. wetin-hotline.onrender.com

export function startServer(port = PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (url.pathname === '/twiml') {
      const host = PUBLIC_HOST || String(req.headers['x-forwarded-host'] || req.headers.host);
      res.writeHead(200, { 'content-type': 'text/xml' }).end(twiml(host));
      return;
    }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server, path: '/relay' });
  wss.on('connection', (ws) => {
    const session = relaySession({ send: (d) => ws.send(d), isOpen: () => ws.readyState === ws.OPEN });
    ws.on('message', (raw) => session.onMessage(String(raw)));
    ws.on('close', session.onClose);
  });
  server.listen(port, () => console.log(`wetin hotline listening on :${port}`));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) startServer();
