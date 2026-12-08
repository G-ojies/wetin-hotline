# Architecture

```
 Caller's phone
      │  PSTN
      ▼
 Twilio Voice ── POST /twiml ──▶ Wetin server returns <Connect><ConversationRelay url="wss://…/relay">
      │
      │  ConversationRelay: speech-to-text, text-to-speech, turn-taking, barge-in
      │  WebSocket /relay  (JSON: setup, prompt, interrupt, dtmf  ⇄  text tokens, end)
      ▼
 ┌──────────── Wetin server (TypeScript: Cloudflare Worker + one Durable Object per call) ──────────┐
 │                                                                                                  │
 │  prompt ─▶ 1. instant acknowledgement (English or Pidgin, from a local heuristic, ~50 ms)        │
 │            2. router model ──▶ { language, intent, search queries }   (2.5 s cap, then fallback) │
 │            3. retrieval: topic-pinned core sections + BM25 search over 1,460 statute sections    │
 │            4. answer model, streamed ──▶ sentence buffer ──▶ citation check ──▶ speak            │
 │                                                              │                                   │
 │                                                              └─ drop any sentence that cites a   │
 │                                                                 section not retrieved in step 3  │
 │  interrupt ─▶ abort the stream, keep only what the caller heard in the history                  │
 │  call ends ─▶ SMS with the cited sections (Twilio Messages API)                                  │
 └──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## One turn, step by step

1. **Twilio transcribes** the caller and sends a `prompt` message once the caller stops talking.
2. **Acknowledge at once.** Before any model call, the server speaks a short line ("Okay, make I
   check wetin the law talk.") in the language a local heuristic detects. The caller hears
   something within about 50 ms, which covers the time the lookup takes.
3. **Understand.** A small, fast model turns the caller's words (plus the conversation so far)
   into JSON: the language of the latest utterance, the intent (question, urgent, goodbye,
   smalltalk, unclear) and two to four legal search queries. If it is slow or returns bad JSON,
   the server searches the caller's own words, joined with their previous question so a
   follow-up keeps its subject. Goodbyes skip the model entirely.
4. **Retrieve.** For the situations people call about most (arrest and detention, searches,
   police violence, landlords, unpaid wages) a fixed set of core sections is always included,
   so the basics are right even if search misses. BM25 search (MiniSearch) over the statute
   text fills the rest, up to nine sections. If a Sabi gateway is configured, the caller's words
   were sent to it when the turn began (in parallel with the router, with a hard timeout); up to
   two sections its miners agree on, each with a quote checked against this same corpus (both
   pin its SHA-256), go in after the core sections. Before the subnet has paid any incentive,
   a section needs more than one miner behind it.
5. **Answer, one sentence at a time.** The answer model sees only the retrieved sections, each
   with the label it must use when speaking ("section 35 of the Constitution"). Tokens stream
   into a sentence buffer. Each complete sentence goes through the citation checker, which
   normalises spoken numbers ("thirty-five" → 35), finds every section reference, and drops the
   sentence if any of them was not retrieved. Two more checks (`src/safety.ts`) drop a sentence
   that tells a caller facing police to refuse, resist or run, and one that names a
   constitutional right but cites the wrong section for it. Surviving sentences are sent to ConversationRelay
   straight away, so speech starts after the first sentence, not after the whole answer.
6. **If nothing survives** (or the law simply does not cover it) the caller is pointed to the
   Legal Aid Council or a lawyer instead of hearing a guess.

## Staying responsive

| Problem | What the server does |
|---|---|
| Model takes time to start | Instant acknowledgement; "Still checking, one moment" after 4 s |
| Model is down or stuck | Each model has 5 s to produce a first token, then the next model is tried |
| Stream stalls mid-answer | 6 s idle timeout, then a short apology |
| Router is slow | 2.5 s cap, then search on the caller's own words |
| Caller interrupts | Stream aborted, nothing more is spoken, history trimmed to what was heard |
| Caller goes quiet | After the answer's speaking time plus 10 s, one "are you still there?"; if still silent, a short goodbye and the call ends |

## Why the citation check matters

A legal hotline that sounds confident but names the wrong section is worse than none. Language
models are good at sounding sure. The check makes a wrong citation structurally impossible to
speak: the model can only name sections the server actually looked up, and the text message
the caller receives lists exactly those sections, with their titles.

## Where it runs

The live line runs on **Cloudflare Workers**. The Worker answers `/twiml` and hands each call's
WebSocket to a fresh **Durable Object**, which holds the connection and the call's timers for as
long as the call lasts. Workers do not sleep between calls the way free web hosts do, so the
first caller of the day does not wait for a cold start. The search index is built when a call's
welcome greeting starts playing, not at Worker start-up, so the Worker itself starts in about
10 ms.

The same call code also runs as a plain Node.js server (`src/server.ts`) for local development
and the simulator. Both hosts share `src/relay.ts`, so the call behaves identically on each.

## Files

| File | Role |
|---|---|
| `src/relay.ts` | One ConversationRelay session (message handling, TwiML), shared by both hosts |
| `cloudflare/worker.ts` | Cloudflare entry: `/twiml`, `/health`, and a Durable Object per call |
| `src/server.ts` | Node.js entry: HTTP (`/twiml`, `/health`) and the ConversationRelay WebSocket |
| `src/agent.ts` | Per-call state: acknowledgement, routing, retrieval, streamed answer, interrupts |
| `src/citations.ts` | Spoken section labels, number-word normalisation, the citation checker, sentence buffer |
| `src/safety.ts` | Drops unsafe advice to callers facing officials, and rights cited to the wrong section |
| `src/topics.ts` | Core sections per common situation; quick Pidgin and goodbye detection |
| `src/corpus.ts` | Loads the statute data on first use and runs BM25 search |
| `src/sabi.ts` | Optional client for the Sabi subnet gateway: timeout, agreement threshold, quote re-check |
| `src/llm.ts` | Streaming chat over any OpenAI-compatible API, with model fallback and timeouts |
| `src/sms.ts` | End-of-call text summary |
| `src/twilio-signature.ts` | Checks `X-Twilio-Signature`, so only Twilio can start a call session |
| `test/sim.ts` | Call simulator: plays a caller against the real server, with timings and interrupts |
