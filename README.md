# Wetin Hotline

A phone line for your rights under Nigerian law. Call it, say what is happening in English or
Nigerian Pidgin ("Police wan carry me go station, wetin I fit do?"), and it tells you what the law
says, naming the exact section, in a few spoken sentences. When you hang up, it texts you the
sections you heard so you can show them to an officer, a landlord or a lawyer.

Built for the Twilio Voice AI Hackathon (Track 1, Voice AI Agent) on
[Twilio ConversationRelay](https://www.twilio.com/docs/voice/conversationrelay).

> Wetin gives legal information, not legal advice. For help with a case, contact the
> Legal Aid Council of Nigeria or a lawyer.

## Why a phone line

Most people who need to know their rights in a hurry are standing in front of a police officer,
a landlord or an employer. A voice call works on any phone, with no data, no app and no reading.

## What it does

- **Grounded answers.** Answers come only from the text of eight Nigerian statutes
  (1,460 sections): the Constitution, the Police Act 2020, the Administration of Criminal
  Justice Act 2015, the Labour Act, the Lagos Tenancy Law 2011, the Child's Rights Act,
  the Cybercrimes Act and the Data Protection Act.
- **It cannot invent a section.** Every sentence is checked before it is spoken. A sentence that
  cites a section the agent did not actually retrieve is dropped, including numbers said in
  words ("section thirty-five").
- **It will not get a caller hurt.** When the caller is dealing with police or another official,
  any sentence telling them to refuse, resist or run is dropped before it is spoken, even when
  the law is on their side: Wetin tells them to stay calm, ask the reason, note names and the
  station, and report it afterwards. A sentence that names a constitutional right but cites the
  wrong section for it ("section 35 protects your privacy") is dropped too.
- **English and Pidgin.** The agent answers in the language the caller used, and switches if the
  caller switches.
- **No dead air.** A short acknowledgement is spoken within about 50 ms of the caller finishing,
  while the law is looked up. Slow or failing models are skipped automatically.
- **Real interruptions.** If the caller talks over the agent, it stops at once, remembers only
  what the caller actually heard, and answers the new question.
- **No hanging on a silent line.** If the caller goes quiet, the agent checks once whether
  they are still there, then says goodbye and ends the call.
- **Follow-ups keep their subject.** "I mean he locked it without a court order" is understood
  as part of the landlord question before it.
- **Text summary.** At the end of the call the caller gets an SMS listing the sections cited.
- **Keypad.** Press 0 to have the last answer repeated more slowly.
- **Optional decentralised retrieval.** With `SABI_GATEWAY_URL` set, each question also goes to
  [Sabi](https://github.com/G-ojies/sabi-subnet), a Bittensor subnet where miners compete to find
  the right statute section and every quote is checked word for word. Its answer joins local
  search only if it is back in time; the call never waits on it.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how a call flows through the system.

## Run it

Requirements: Node.js 20+, a Twilio account with ConversationRelay enabled, and an API key for an
OpenAI-compatible model endpoint (Groq by default).

```bash
npm install
cp .env.example .env    # fill in the values
npm start               # listens on PORT (default 8080)
```

Expose the server over HTTPS (for local testing, any tunnel such as `cloudflared tunnel --url
http://localhost:8080`), then in the Twilio Console:

1. Accept the Predictive and Generative AI/ML Features Addendum (Voice settings), which
   ConversationRelay requires.
2. Set your phone number's **A call comes in** webhook to `https://<your-host>/twiml` (HTTP POST).

Call the number.

### Or run it on Cloudflare Workers (how the live line runs)

`cloudflare/` runs the same call code on Workers, with one Durable Object per call holding the
WebSocket. It never sleeps between calls, so nobody waits for a cold start. Wrangler needs Node 22 or newer.

```sh
cd cloudflare && npm install
npx wrangler secret put GROQ_API_KEY   # plus TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, SMS_FROM for texts
npx wrangler deploy                    # then point the Twilio webhook at https://<worker-host>/twiml
```

For local runs, `npx wrangler dev` reads the keys from `cloudflare/.dev.vars`, and
`RELAY_URL=ws://127.0.0.1:8787/relay npm run sim -- "..."` calls it from the simulator.

### Try it without a phone

The simulator plays a caller against the real server and prints what the agent would say, with
timings:

```bash
npx tsx test/sim.ts "Police wan carry me go station now, wetin I fit do?" "How long dem fit hold me?" "okay thank you bye"
```

Use `!interrupt` after an utterance to cut in as soon as the answer starts.

### Tests

```bash
npm test          # citation checker, safety checks, number words, topics, retrieval, SMS summary
npm run typecheck
```

## Configuration

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY` (or `LLM_API_KEY`) | Model API key |
| `LLM_BASE_URL` | OpenAI-compatible endpoint (default Groq) |
| `LLM_MODELS` | Comma-separated models, tried in order |
| `PUBLIC_HOST` | Host name Twilio should connect the WebSocket to (default: request host) |
| `RELAY_LANGUAGE`, `RELAY_TRANSCRIPTION_LANGUAGE`, `RELAY_TRANSCRIPTION_PROVIDER`, `RELAY_SPEECH_MODEL` | Speech recognition settings |
| `RELAY_TTS_PROVIDER`, `RELAY_VOICE` | Text-to-speech settings |
| `RELAY_HINTS` | Words to help recognition (Pidgin words and statute names by default) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SMS_FROM` | Enable the end-of-call text message. `TWILIO_AUTH_TOKEN` also turns on signature checks: only requests signed by Twilio (`X-Twilio-Signature`) can fetch TwiML or open a call WebSocket |
| `ROUTER_TIMEOUT_MS`, `FIRST_TOKEN_MS`, `IDLE_MS`, `STILL_CHECKING_MS` | Latency safeguards |
| `SABI_GATEWAY_URL`, `SABI_GATEWAY_KEY` | Optional: a Sabi gateway (`python -m sabi.gateway`) to ask alongside local search, and its bearer key |
| `SABI_TIMEOUT_MS`, `SABI_MIN_SUPPORT` | Longest wait for Sabi (default 2000) and the share of miner agreement a section needs (default 0.3) |
| `QUIET_LINE_MS` | Silence after the agent finishes speaking before it asks "are you still there?" (default 10000) |

## Data

`data/corpus.json` holds the statute text, one record per section, with a link to its official
source. It was compiled for [Wetin](https://wetin.vercel.app), a web guide to the same laws; the
hotline reuses only this data. All the voice, retrieval, checking and call-handling code here is new.

## Licence

MIT. See [LICENSE](LICENSE).
