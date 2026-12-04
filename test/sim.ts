// Local call simulator: plays Twilio ConversationRelay's side of the WebSocket.
//   npx tsx test/sim.ts "Police wan arrest me now, wetin I fit do?" "How long can they hold me?"
// Each argument is one caller utterance. "!interrupt" interrupts the answer in progress.
import WebSocket from 'ws';
import { startServer } from '../src/server.js';

const turns = process.argv.slice(2);
const server = startServer(0);
await new Promise((r) => server.once('listening', r));
const port = (server.address() as { port: number }).port;

const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
await new Promise((r) => ws.once('open', r));
ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-sim', from: '+2348000000000', to: '+15550000000' }));

let turnStart = 0;
let firstToken = 0;
let turnDone: () => void = () => {};
ws.on('message', (raw) => {
  const m = JSON.parse(String(raw));
  if (m.type === 'text') {
    if (m.token && !firstToken) firstToken = Date.now();
    if (m.token) process.stdout.write(`  [${Date.now() - turnStart} ms] ${m.token}\n`);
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
    await new Promise((r) => setTimeout(r, 2500));
    console.log('  <caller interrupts>');
    ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Okay', durationUntilInterruptMs: 800 }));
    continue;
  }
  await Promise.race([done, new Promise((r) => setTimeout(r, 30000))]);
  console.log(`  (first words after ${firstToken ? firstToken - turnStart : '-'} ms, turn ${Date.now() - turnStart} ms)`);
}
ws.close();
setTimeout(() => process.exit(0), 300);
