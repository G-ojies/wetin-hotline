// Local call simulator: plays Twilio ConversationRelay's side of the WebSocket.
//   npx tsx test/sim.ts "Police wan arrest me now, wetin I fit do?" "How long can they hold me?"
// Each argument is one caller utterance. "!interrupt" interrupts the answer in progress.
import WebSocket from 'ws';
import { startServer } from '../src/server.js';

const turns = process.argv.slice(2);
// RELAY_URL=ws://127.0.0.1:8787/relay talks to another host (e.g. wrangler dev) instead of a local Node server.
let server: ReturnType<typeof startServer> | null = null;
let url = process.env.RELAY_URL || '';
if (!url) {
  server = startServer(0);
  await new Promise((r) => server!.once('listening', r));
  url = `ws://127.0.0.1:${(server.address() as { port: number }).port}/relay`;
}

const ws = new WebSocket(url);
await new Promise((r) => ws.once('open', r));
ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-sim', from: '+2348000000000', to: '+15550000000' }));

let turnStart = 0;
let firstToken = 0;
let turnDone: () => void = () => {};
let tokensThisTurn = 0;
let onToken: (() => void) | null = null;
let afterInterrupt = 0;
let interrupted = false;
ws.on('message', (raw) => {
  const m = JSON.parse(String(raw));
  if (m.type === 'text') {
    if (m.token && !firstToken) firstToken = Date.now();
    if (m.token) {
      tokensThisTurn++;
      if (interrupted) afterInterrupt++;
      process.stdout.write(`  [${Date.now() - turnStart} ms] ${interrupted ? '(AFTER INTERRUPT) ' : ''}${m.token}\n`);
      onToken?.();
    }
    if (m.last) turnDone();
  } else if (m.type === 'end') {
    console.log('  <end call>', m.handoffData);
  }
});

for (const t of turns) {
  if (t === '!interrupt') continue;
  console.log(`\nCALLER: ${t}`);
  turnStart = Date.now();
  firstToken = 0;
  const done = new Promise<void>((r) => (turnDone = r));
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: t, last: true, lang: 'en-US' }));
  const nextIsInterrupt = turns[turns.indexOf(t) + 1] === '!interrupt';
  if (nextIsInterrupt) {
    // cut in as soon as the first sentence of the answer (the token after the acknowledgement) arrives
    tokensThisTurn = 0;
    await new Promise<void>((r) => (onToken = () => tokensThisTurn >= 2 && r()));
    onToken = null;
    interrupted = true;
    console.log('  <caller interrupts>');
    ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Okay, checking the law. Your', durationUntilInterruptMs: 1200 }));
    await new Promise((r) => setTimeout(r, 4000));
    console.log(`  (sentences spoken after the interrupt: ${afterInterrupt})`);
    interrupted = false;
    continue;
  }
  await Promise.race([done, new Promise((r) => setTimeout(r, 30000))]);
  console.log(`  (first words after ${firstToken ? firstToken - turnStart : '-'} ms, turn ${Date.now() - turnStart} ms)`);
}
ws.close();
setTimeout(() => process.exit(0), 300);
