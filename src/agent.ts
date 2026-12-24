// One phone call. Transport-agnostic: it receives the caller's words and sends spoken text
// through `say`. The ConversationRelay WebSocket (server.ts) and the local simulator both drive it.
import { search, getSection, type Hit } from './corpus.js';
import { checkSentence, spokenLabel, SentenceBuffer, plainPunctuation } from './citations.js';
import { mismatchedRight, unsafeAdvice, emptyOffer, blockingAdvice } from './safety.js';
import { SCOPE, citedOutOfScope, flatVerdict, verdictGuide } from './scope.js';
import { streamChat, type Msg } from './llm.js';
import { pinnedSections, looksPidgin, looksGoodbye } from './topics.js';
import { askSabi, sabiEnabled, type SabiResult } from './sabi.js';

export type Lang = 'english' | 'pidgin';

export type Understanding = {
  lang: Lang;
  intent: 'question' | 'urgent' | 'goodbye' | 'smalltalk' | 'unclear';
  queries: string[]; // legal-English search phrases
  topic: string;
};

export type Out = {
  /** Speak text. `last` marks the end of this turn. */
  say: (text: string, last: boolean) => void;
  /** End the call after the current speech. */
  end: (reason: string) => void;
  log?: (event: string, data?: unknown) => void;
};

const UNDERSTAND_PROMPT = `You route calls to a Nigerian know-your-rights phone hotline. Read the caller's latest words (they may speak Nigerian Pidgin or English) and the recent conversation. Reply with JSON only:
{"lang":"english"|"pidgin","intent":"question"|"urgent"|"goodbye"|"smalltalk"|"unclear","topic":"<3-6 words>","queries":["<2 to 4 short search phrases in formal legal English>"]}
- "urgent": something is happening right now or about to (police arresting or detaining them or someone, landlord throwing them out today, being beaten, phone seized at a checkpoint).
- queries must use words a statute would use, e.g. "arrested person right to remain silent", "bail suspect arrested without warrant", "notice to quit yearly tenant", "wages payment employer", "police search phone without warrant". Translate Pidgin: "carry go station" = arrest and detention; "landlord wan pursue me" = recovery of premises / notice to quit; "oga no pay me" = wages.
- lang describes ONLY the caller's latest words: "pidgin" if they used any Pidgin grammar or words (e.g. "Oga no pay me salary", "police don seize my phone"), else "english" (even if earlier turns were Pidgin).`;

const LANG_RULE: Record<Lang, string> = {
  pidgin:
    'The caller is speaking Nigerian Pidgin. Answer ONLY in Nigerian Pidgin, warm and plain, the way people talk in Lagos or Benin, for every sentence, not English. Example of the register: "Make you ask the officer why dem dey carry you. You get right to keep quiet until you see lawyer, na section 6 of the ACJA talk am." Keep law names as they are.',
  english: 'Answer in plain Nigerian English, warm and simple.',
};

const ANSWER_PROMPT = (lang: Lang, urgent: boolean, sources: string) => `You are Wetin, a phone hotline that tells people in Nigeria their rights under Nigerian law. You are speaking on a live phone call, so:
- ${LANG_RULE[lang]}
- Keep it short: 2 to 4 sentences, about 60 words. Never read a section out word for word: say what it means in your own short words, then name it. No lists, no headings, no symbols, no brackets, no URLs. Say numbers as words a person would say.
- ${urgent ? 'This is happening now. Start with the single most useful thing they can do or say right now, then the law that backs it.' : 'Give the direct answer first, then the law that backs it.'}
- Say only what a section's own text says. Never add duties, rights or steps that are not in that text, and never describe a section you are not sure about.
- Safety first. Only when the caller is dealing with police, soldiers or another official: never tell them to refuse, resist, argue or run, even when the law is on their side; tell them to stay calm, ask politely for the reason, remember names, numbers and the station, and ask for a lawyer or report it afterwards.
- With a landlord, employer or anyone else who is not an official: never advise blocking them, using force or confronting them; if the caller is threatened, tell them to call the police, and for the dispute itself, a court, a lawyer or the Legal Aid Council.
- Police bail under section 30 of the Administration of Criminal Justice Act is a recognizance: a written promise, with or without sureties, to come back or go to court. It is not money handed to an officer. Never tell a caller to pay money to the police.
- Only say something is legal or illegal when a section below says so directly; otherwise say what the section does say.
- Never offer to do anything you cannot do on this call: you cannot file, write, send or deliver anything. The caller gets a text of the sections you cite after the call, so you may mention that.
- If someone else is threatening, blackmailing or harassing the caller: tell them not to pay or reply, to keep screenshots and messages as evidence, and to report to the police; never suggest talking to or reasoning with the person.
- Use ONLY the sections below. When you cite one, use its label exactly as written, with the section number in digits, for example "section 35 of the Constitution". Never cite any other section or law. If the sections do not answer the question, say you don't have that law and suggest the Legal Aid Council or a lawyer.
- You are not a lawyer and this is general information, but do not repeat that every turn; say it once, briefly, only when advising a big step.
- End by asking one short follow-up question only if it would really help.

Sections you may use:
${sources}`;

/** Quiet time after Wetin stops talking before it checks the caller is still there. */
const QUIET_LINE_MS = Number(process.env.QUIET_LINE_MS || 10000);
/** Rough speaking time per word for the TTS voice (about 160 words a minute). */
const MS_PER_WORD = 380;

const NUDGE: Record<Lang, string> = {
  english: 'Are you still there? You can ask me anything about your rights.',
  pidgin: 'You still dey there? Ask me anything about your right.',
};
const IDLE_BYE: Record<Lang, string> = {
  english: "I can't hear you, so I will end the call now. Call Wetin again any time.",
  pidgin: 'I no dey hear you, so I go end the call now. Call Wetin again any time.',
};

/** Past this, search on the caller's own words instead of waiting for the router. */
const ROUTER_TIMEOUT_MS = Number(process.env.ROUTER_TIMEOUT_MS || 2500);

const ACKS: Record<Lang, string[]> = {
  english: ['Okay, let me check the law on that.', 'Alright, one moment while I check.', 'Okay, checking the law.'],
  pidgin: ['Okay, make I check wetin the law talk.', 'Hold on small, make I check am.', 'Okay o, make I check the law.'],
};

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)]!;
}

function parseJson(text: string): Understanding | null {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try {
    const j = JSON.parse(text.slice(a, b + 1));
    return {
      lang: j.lang === 'pidgin' ? 'pidgin' : 'english',
      intent: ['question', 'urgent', 'goodbye', 'smalltalk', 'unclear'].includes(j.intent) ? j.intent : 'question',
      queries: Array.isArray(j.queries) ? j.queries.filter((q: unknown) => typeof q === 'string').slice(0, 4) : [],
      topic: String(j.topic ?? ''),
    };
  } catch {
    return null;
  }
}

function sourcesBlock(hits: Hit[]): string {
  return hits
    .map((h) => `[${spokenLabel(h.section.id)}] (${h.section.title})\n${h.section.text.slice(0, 900)}${SCOPE[h.section.id] ? `\n${SCOPE[h.section.id]}` : ''}`)
    .join('\n\n');
}

export class Call {
  history: Msg[] = [];
  lang: Lang = 'english';
  private turn: AbortController | null = null;
  private spokenThisTurn: string[] = [];
  /** Sections cited during the call, for the optional text-message summary. */
  cited = new Set<string>();

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private nudges = 0;
  private ended = false;

  constructor(private out: Out) {}

  /**
   * Start the quiet-line timer once Wetin has finished a turn. ConversationRelay does not say
   * when playback ends, so the wait is the estimated speaking time of `spokenWords` plus QUIET_LINE_MS.
   * First time: a short "are you still there?". Second time: a polite goodbye and hang up.
   */
  armIdle(spokenWords: number) {
    this.clearIdle();
    if (this.ended) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.turn || this.ended) return;
      if (this.nudges === 0) {
        this.nudges++;
        this.log('idle_nudge');
        const msg = NUDGE[this.lang];
        this.out.say(msg + ' ', true);
        this.armIdle(msg.split(/\s+/).length);
      } else {
        this.log('idle_hangup');
        this.out.say(IDLE_BYE[this.lang] + ' ', true);
        this.finish('caller silent');
      }
    }, QUIET_LINE_MS + spokenWords * MS_PER_WORD);
  }

  private clearIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** The caller pressed a key or the line closed: stop the quiet-line timer. */
  activity() {
    this.clearIdle();
    this.nudges = 0;
  }

  /** The WebSocket closed. Stop everything. */
  hangup() {
    this.ended = true;
    this.clearIdle();
    this.interrupt();
  }

  private finish(reason: string) {
    this.ended = true;
    this.clearIdle();
    this.out.end(reason);
  }

  private turnWords() {
    return this.spokenThisTurn.join(' ').split(/\s+/).filter(Boolean).length;
  }

  private log(e: string, d?: unknown) {
    this.out.log?.(e, d);
  }

  /** The caller interrupted while we were speaking. Stop, and keep only what they heard. */
  interrupt(heardUntil?: string) {
    this.clearIdle();
    if (!this.turn) return;
    this.turn.abort();
    this.turn = null;
    const heard = heardUntil?.trim() || this.spokenThisTurn.join(' ');
    if (heard) this.history.push({ role: 'assistant', content: heard + ' (interrupted)' });
    this.log('interrupted', { heard });
  }

  async understand(words: string, signal: AbortSignal): Promise<Understanding> {
    const recent = this.history.slice(-4).map((m) => `${m.role === 'user' ? 'Caller' : 'Wetin'}: ${m.content}`).join('\n');
    let text = '';
    try {
      for await (const t of streamChat(
        [
          { role: 'system', content: UNDERSTAND_PROMPT },
          { role: 'user', content: `${recent ? `Recent conversation:\n${recent}\n\n` : ''}Caller's latest words: ${words}` },
        ],
        { signal: AbortSignal.any([signal, AbortSignal.timeout(ROUTER_TIMEOUT_MS)]), maxTokens: 300 },
      ))
        text += t;
    } catch (err) {
      this.log('understand_error', String(err));
    }
    const u = parseJson(text);
    if (!u) this.log('router_fallback', { reason: text ? 'bad json' : 'timeout or error' });
    // Fallback: search the caller's words together with their previous question, so a
    // follow-up like "I mean he did it without a court order" keeps its subject.
    const prev = [...this.history].reverse().find((m) => m.role === 'user')?.content;
    return u ?? { lang: looksPidgin(words) ? 'pidgin' : 'english', intent: 'question', queries: prev ? [words, `${prev} ${words}`] : [words], topic: '' };
  }

  /** Handle one finished caller utterance. */
  async onPrompt(words: string) {
    this.interrupt(); // a new question always replaces any answer still streaming
    this.activity();
    const ctl = new AbortController();
    this.turn = ctl;
    this.spokenThisTurn = [];
    const t0 = Date.now();

    // Instant paths: no model needed to say goodbye, and the acknowledgement goes out at once
    // (in the caller's language) to cover the search and the first words of the answer.
    const quickLang: Lang = looksPidgin(words) ? 'pidgin' : 'english';
    if (looksGoodbye(words)) {
      this.history.push({ role: 'user', content: words });
      return this.goodbye(quickLang);
    }
    const ack = pick(ACKS[quickLang]);
    this.speak(ack, false);

    // The Sabi subnet (if configured) searches on the caller's own words while the router runs,
    // so it costs no extra time; its result is only used if it is back by the time we need it.
    const sabi: Promise<SabiResult> | null = sabiEnabled() ? askSabi(words, ctl.signal) : null;
    const u = await this.understand(words, ctl.signal);
    if (ctl.signal.aborted) return;
    // The quick check only fires on clear Pidgin grammar, so trust it over the router, which
    // tends to call short Pidgin ("Oga no pay me salary") English.
    if (quickLang === 'pidgin') u.lang = 'pidgin';
    this.lang = u.lang;
    this.history.push({ role: 'user', content: words });
    this.log('understood', { ...u, ms: Date.now() - t0 });

    if (u.intent === 'goodbye') return this.goodbye(u.lang, true);
    if (u.intent === 'smalltalk' || u.intent === 'unclear') {
      const msg =
        u.lang === 'pidgin'
          ? 'I fit tell you your right for police matter, landlord, work, data and more. Wetin dey happen?'
          : 'I can tell you your rights with the police, your landlord, your job, your data and more. What is happening?';
      this.speak(msg, true);
      this.history.push({ role: 'assistant', content: msg });
      this.turn = null;
      this.armIdle(this.turnWords());
      return;
    }

    const prevUser = this.history.filter((m) => m.role === 'user').slice(-2, -1).map((m) => m.content);
    let pinned = pinnedSections([words, ...u.queries, u.topic].join(' '));
    if (!pinned.topics.length && prevUser.length) pinned = pinnedSections(prevUser.join(' ')); // follow-up keeps the topic
    const found = search(u.queries.length ? u.queries : [words], 5);
    const fromSabi = sabi ? await sabi : null;
    if (ctl.signal.aborted) return;
    if (fromSabi) this.log('sabi', fromSabi);
    const ids = [...new Set([...pinned.sections, ...(fromSabi?.ids ?? []), ...found.map((h) => h.section.id)])].slice(0, 9);
    const hits: Hit[] = ids.map((id) => ({ section: getSection(id)!, score: 0 }));
    const allowed = new Set(ids);
    this.log('retrieved', { topics: pinned.topics, ids, sabi: fromSabi?.ids ?? null });

    const messages: Msg[] = [
      { role: 'system', content: ANSWER_PROMPT(u.lang, u.intent === 'urgent', sourcesBlock(hits)) },
      ...(verdictGuide(words) ? [{ role: 'system' as const, content: `${verdictGuide(words)!} ${u.lang === 'pidgin' ? 'Say it in Nigerian Pidgin.' : ''}`.trim() }] : []),
      ...this.history.slice(-8),
      // Repeated last: small models drift back to English after a long English prompt.
      { role: 'system', content: u.lang === 'pidgin' ? 'Reply now in Nigerian Pidgin only.' : 'Reply now in plain English.' },
    ];

    const buf = new SentenceBuffer();
    let firstAt = 0;
    let dropped = 0;
    const emit = (sentence: string) => {
      if (ctl.signal.aborted) return; // the caller cut in: say nothing more
      const plain = plainPunctuation(sentence); // checks read this; the caller hears `sentence`
      const chk = checkSentence(plain, allowed);
      if (!chk.ok) {
        dropped++;
        this.log('dropped_sentence', { sentence, unsupported: chk.unsupported });
        return;
      }
      const misused = citedOutOfScope(chk.cited, words);
      if (flatVerdict(plain, words)) {
        dropped++;
        this.log('dropped_sentence', { sentence, reason: 'flat_verdict' });
        return;
      }
      if (misused) {
        dropped++;
        this.log('dropped_sentence', { sentence, reason: 'out_of_scope', id: misused });
        return;
      }
      if (unsafeAdvice(plain, pinned.topics) || blockingAdvice(plain) || mismatchedRight(plain) || emptyOffer(plain)) {
        dropped++;
        this.log('dropped_sentence', { sentence, reason: unsafeAdvice(plain, pinned.topics) || blockingAdvice(plain) ? 'unsafe' : emptyOffer(plain) ? 'offer' : 'wrong_right' });
        return;
      }
      chk.cited.forEach((id) => this.cited.add(id));
      if (!firstAt) firstAt = Date.now();
      this.speak(sentence, false);
    };

    // If the answer is slow, say so once rather than leave the caller in silence.
    const stillChecking = setTimeout(() => {
      if (!firstAt && !ctl.signal.aborted) this.speak(u.lang === 'pidgin' ? 'I still dey check, abeg hold on.' : 'Still checking, one moment.', false);
    }, Number(process.env.STILL_CHECKING_MS || 4000));
    let failed = false;
    try {
      for await (const tok of streamChat(messages, { signal: ctl.signal })) {
        for (const s of buf.push(tok)) emit(s);
      }
      const rest = buf.flush();
      if (rest && !ctl.signal.aborted) emit(rest);
    } catch (err) {
      clearTimeout(stillChecking);
      if (ctl.signal.aborted) return;
      failed = true;
      this.log('answer_error', String(err));
      this.speak(u.lang === 'pidgin' ? 'Sorry, network dey give me wahala. Abeg ask me again.' : 'Sorry, I had a problem there. Please ask me again.', false);
    }
    clearTimeout(stillChecking);
    if (ctl.signal.aborted) return;
    if (!firstAt && !failed) {
      // the model answered, but no sentence survived the citation check
      this.speak(
        u.lang === 'pidgin'
          ? 'I no get correct law for that one for my book. Abeg try Legal Aid Council or lawyer.'
          : "I don't have the right law for that in my records. The Legal Aid Council or a lawyer can help.",
        false,
      );
    }
    this.out.say('', true);
    this.history.push({ role: 'assistant', content: this.spokenThisTurn.slice(1).join(' ') });
    // (index 0 is the acknowledgement)
    this.log('answered', { firstSentenceMs: firstAt ? firstAt - t0 : null, totalMs: Date.now() - t0, dropped });
    this.turn = null;
    this.armIdle(this.turnWords());
  }

  private goodbye(lang: Lang, _afterAck = false) {
    const bye = lang === 'pidgin' ? 'Alright, take care of yourself. Call Wetin any time.' : 'Alright, take care. You can call Wetin any time.';
    this.speak(bye, true);
    this.finish('caller said goodbye');
    this.turn = null;
  }

  private speak(text: string, last: boolean) {
    this.spokenThisTurn.push(text);
    this.out.say(text + ' ', last);
  }

  /** The labels of the sections cited during this call, for an end-of-call summary. */
  citedLabels(): { id: string; label: string; url: string }[] {
    return [...this.cited].map((id) => ({ id, label: spokenLabel(id), url: getSection(id)?.url ?? '' }));
  }
}
