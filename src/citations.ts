// Spoken citations. Every section the agent may cite gets a fixed spoken label, and every sentence
// is checked before it is spoken: a sentence that names a section the retrieval did not supply
// is not spoken. This keeps the hotline from inventing law out loud.

/** How each statute is said on a call. */
export const SPOKEN_STATUTE: Record<string, string> = {
  constitution: 'the Constitution',
  'police-act': 'the Police Act',
  acja: 'the Administration of Criminal Justice Act',
  ndpa: 'the Data Protection Act',
  'labour-act': 'the Labour Act',
  cybercrimes: 'the Cybercrimes Act',
  'child-rights': "the Child's Rights Act",
  'tenancy-lagos': 'the Lagos Tenancy Law',
};

/** Ways a speaker (or the model) may name each statute. Longest first so they match greedily. */
const ALIASES: [RegExp, string][] = [
  [/administration of criminal justice act|a\.?\s?c\.?\s?j\.?\s?a\.?/i, 'acja'],
  [/(nigeria )?police act/i, 'police-act'],
  [/(nigeria )?data protection act|n\.?\s?d\.?\s?p\.?\s?a\.?/i, 'ndpa'],
  [/labour act/i, 'labour-act'],
  [/cyber ?crimes? act/i, 'cybercrimes'],
  [/child'?s rights? act|child rights law/i, 'child-rights'],
  [/(lagos( state)? )?tenancy law/i, 'tenancy-lagos'],
  [/constitution/i, 'constitution'],
];

export function spokenLabel(sectionId: string): string {
  const [statute, num] = sectionId.split(':');
  return `section ${num} of ${SPOKEN_STATUTE[statute!] ?? statute}`;
}

export function statuteFromName(name: string): string | null {
  for (const [re, key] of ALIASES) if (re.test(name)) return key;
  return null;
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUM_WORD = `(?:${[...Object.keys(UNITS), ...Object.keys(TENS), 'hundred', 'and'].join('|')})`;

/** "two hundred and ninety-six" -> 296. Returns null if the words are not a number. */
export function wordsToNumber(words: string): number | null {
  let total = 0;
  let cur = 0;
  let seen = false;
  for (const w of words.toLowerCase().split(/[\s-]+/).filter(Boolean)) {
    if (w === 'and') continue;
    if (w in UNITS) cur += UNITS[w]!;
    else if (w in TENS) cur += TENS[w]!;
    else if (w === 'hundred') cur = (cur || 1) * 100;
    else return null;
    seen = true;
  }
  total += cur;
  return seen ? total : null;
}

/** Rewrites "section thirty five" as "section 35" so spelled-out citations are checked too. */
/**
 * Models write typographic punctuation ("Child\u2019s", "don\u2019t", "thirty\u2011five"). Every check
 * reads a plain copy, or a statute name, a number or a safety pattern is missed and the sentence
 * goes through unchecked.
 */
export function plainPunctuation(raw: string): string {
  return raw
    .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u00A0\u2007\u202F]/g, ' ');
}

export function normaliseSectionNumbers(raw: string): string {
  const text = plainPunctuation(raw);
  const re = new RegExp(`\\b(sections?|s\\.)\\s+(${NUM_WORD}(?:[\\s-]+${NUM_WORD})*)\\b`, 'gi');
  return text.replace(re, (all, word: string, num: string) => {
    const trimmed = num.replace(/[\s-]+and$/i, '');
    const n = wordsToNumber(trimmed);
    return n === null ? all : `${word} ${n}${num.slice(trimmed.length)}`;
  });
}

export type CitationCheck = { ok: boolean; cited: string[]; unsupported: string[] };

/**
 * Find every "section N of <statute>" (or "section N" on its own) in a sentence and check it
 * against the sections retrieved for this question.
 */
export function checkSentence(raw: string, allowed: Set<string>): CitationCheck {
  const sentence = normaliseSectionNumbers(raw);
  const cited: string[] = [];
  const unsupported: string[] = [];
  const re = /\b(?:section|sections|s\.)\s+(\d{1,3})(?:\s*\(\s*\d+\s*\))?(?:\s*(?:of|under|in)\s+(?:the\s+)?([A-Za-z' .]{3,60}?))?(?=[,.;:!?)]|\s+(?:and|which|that|says|say|talk|provides|gives|also|is|are|dey|na)\b|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence))) {
    const num = m[1]!;
    const key = m[2] ? statuteFromName(m[2]) : null;
    if (key) {
      const id = `${key}:${num}`;
      (allowed.has(id) ? cited : unsupported).push(id);
    } else {
      // no statute named: fine if this number belongs to one of the allowed sections
      const match = [...allowed].find((id) => id.endsWith(`:${num}`));
      if (match) cited.push(match);
      else unsupported.push(`?:${num}`);
    }
  }
  return { ok: unsupported.length === 0, cited, unsupported };
}

/**
 * Splits a token stream into sentences. A sentence ends at . ! or ? followed by a space,
 * but not inside "s. 35" style abbreviations or numbers like 2.5.
 */
export class SentenceBuffer {
  private buf = '';
  push(token: string): string[] {
    this.buf += token;
    const out: string[] = [];
    const re = /[.!?](?=\s)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buf))) {
      const end = m.index + 1;
      const candidate = this.buf.slice(last, end);
      if (/\b(?:s|ss|No|Cap|St|Mr|Mrs|Dr|e\.g|i\.e|etc|vs)\.$/i.test(candidate)) continue; // abbreviation, keep going
      if (candidate.trim()) out.push(candidate.trim());
      last = end;
    }
    this.buf = this.buf.slice(last);
    return out;
  }
  flush(): string | null {
    const rest = this.buf.trim();
    this.buf = '';
    return rest || null;
  }
}
