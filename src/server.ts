// HTTP + WebSocket server for Twilio ConversationRelay.
//   POST /twiml  -> TwiML that connects the call to our WebSocket (set as the number's voice webhook)
//   WS   /relay  -> ConversationRelay session: Twilio sends transcribed speech, we send text to speak
//   GET  /health -> ok
import './env.js';
import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { Call } from './agent.js';
import { sendSummary } from './sms.js';

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_HOST = process.env.PUBLIC_HOST || ''; // e.g. wetin-hotline.onrender.com

const WELCOME =
  process.env.WELCOME ||
  'Hello, this is Wetin. Tell me what is happening, in English or Pidgin, and I will tell you your rights under Nigerian law.';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function twiml(host: string): string {
  const attrs: Record<string, string> = {
    url: `wss://${host}/relay`,
    welcomeGreeting: WELCOME,
    interruptible: 'any',
    dtmfDetection: 'true',
    language: process.env.RELAY_LANGUAGE || 'en-US',
    ttsProvider: process.env.RELAY_TTS_PROVIDER || 'ElevenLabs',
    // Words Nigerian callers use that a US English model would otherwise mishear.
    hints: process.env.RELAY_HINTS || 'wetin,dey,abeg,oga,wahala,comot,sabi,una,dem,landlord,quit notice,Police Act,ACJA,Lagos,Legal Aid Council',
  };
  // Nigerian English is not in Twilio's documented language list, so it is opt-in: try it on a real call.
  if (process.env.RELAY_TRANSCRIPTION_LANGUAGE) attrs.transcriptionLanguage = process.env.RELAY_TRANSCRIPTION_LANGUAGE;
  if (process.env.RELAY_TRANSCRIPTION_PROVIDER) attrs.transcriptionProvider = process.env.RELAY_TRANSCRIPTION_PROVIDER;
  if (process.env.RELAY_VOICE) attrs.voice = process.env.RELAY_VOICE;
  if (process.env.RELAY_SPEECH_MODEL) attrs.speechModel = process.env.RELAY_SPEECH_MODEL;
  const a = Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay ${a} /></Connect></Response>`;
}

type RelayIn =
  | { type: 'setup'; callSid: string; from?: string; to?: string; [k: string]: unknown }
  | { type: 'prompt'; voicePrompt: string; last?: boolean; lang?: string }
  | { type: 'interrupt'; utteranceUntilInterrupt?: string; durationUntilInterruptMs?: number }
  | { type: 'dtmf'; digit: string }
  | { type: 'error'; description?: string };

function handleRelay(ws: WebSocket) {
  let callSid = '?';
  let caller: string | undefined;
  const log = (event: string, data?: unknown) => console.log(JSON.stringify({ t: new Date().toISOString(), callSid, event, data }));
  const send = (msg: object) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  const call = new Call({
    say: (text, last) => send({ type: 'text', token: text, last }),
    end: (reason) => setTimeout(() => send({ type: 'end', handoffData: JSON.stringify({ reason, cited: call.citedLabels() }) }), 6000),
    log,
  });

  ws.on('message', (raw) => {
    let m: RelayIn;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    switch (m.type) {
      case 'setup':
        callSid = m.callSid;
        caller = typeof m.from === 'string' ? m.from : undefined;
        log('setup', { from: m.from ? String(m.from).replace(/\d(?=\d{4})/g, '*') : undefined });
        call.armIdle(WELCOME.split(/\s+/).length); // the welcome greeting is playing now
        break;
      case 'prompt':
        if (m.last === false) break; // partial transcript; wait for the full utterance
        log('prompt', { words: m.voicePrompt });
        void call.onPrompt(m.voicePrompt);
        break;
      case 'interrupt':
        call.interrupt(m.utteranceUntilInterrupt);
        break;
      case 'dtmf':
        log('dtmf', m.digit);
        call.activity();
        if (m.digit === '0') void call.onPrompt('Please repeat what you just said, more slowly.');
        break;
      case 'error':
        log('relay_error', m.description);
        break;
    }
  });
  ws.on('close', () => {
    call.hangup();
    log('closed', { cited: [...call.cited] });
    if (caller) void sendSummary(caller, [...call.cited], log);
  });
}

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
  wss.on('connection', handleRelay);
  server.listen(port, () => console.log(`wetin hotline listening on :${port}`));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) startServer();
