// Two checks run on every sentence before it is spoken, next to the citation check.
// They catch the mistakes a prompt rule alone does not stop on a small model.

import { normaliseSectionNumbers } from './citations.js';

/** Topics where the caller is facing police or another official. */
const OFFICIAL_TOPICS = new Set(['arrest', 'search', 'beating']);

// Advice to refuse, resist or run from an official can get someone hurt, even when the law agrees.
// "The police cannot refuse you bail" is fine: these match only when the caller is told to do it.
const DEFIANT = [
  /\byou\s+(?:can|fit|may|should|must|go|get (?:the )?right to|have (?:the )?right to|are (?:allowed|entitled) to)\s+(?:also\s+)?(?:refuse|resist|decline|say no|reject|run|fight)\b/i,
  /\b(?:refuse|resist|decline)\s+(?:the|to|am|dem|him|her|them|any|that|this)\b/i,
  /\b(?:do not|don'?t|no|never)\s+(?:comply|cooperate|allow (?:them|dem|him|am))\b/i,
  /\bsay\s+(?:say\s+)?you\s+(?:no go|will not|won'?t)\s+(?:give|comply|allow|cooperate|follow|go)\b/i,
  /\b(?:run away|escape)\b/i,
];

export function unsafeAdvice(sentence: string, topics: string[]): boolean {
  if (!topics.some((t) => OFFICIAL_TOPICS.has(t))) return false;
  return DEFIANT.some((re) => re.test(sentence));
}

// Constitutional rights callers name, and the section each one is in.
const RIGHTS: [RegExp, number][] = [
  [/\bprivacy\b|\bprivate (?:and|&) family life\b/i, 37],
  [/\bpersonal liberty\b/i, 35],
  [/\bdignity\b|\btorture\b|\binhuman\b/i, 34],
  [/\bfair hearing\b/i, 36],
  [/\bright to life\b/i, 33],
  [/\bfreedom of (?:expression|speech)\b|\bfree speech\b/i, 39],
  [/\bfreedom of movement\b/i, 41],
  [/\bfreedom from discrimination\b|\bdiscriminat/i, 42],
];

/**
 * A sentence that names one constitutional right but cites a different section of the
 * Constitution has the law wrong ("section 35 protects your privacy": privacy is 37).
 */
export function mismatchedRight(raw: string): boolean {
  const sentence = normaliseSectionNumbers(raw);
  if (!/constitution/i.test(sentence)) return false;
  const cited = [...sentence.matchAll(/\bsections?\s+(\d+)/gi)].map((m) => Number(m[1]));
  if (!cited.length) return false;
  const named = RIGHTS.filter(([re]) => re.test(sentence)).map(([, n]) => n);
  if (!named.length) return false;
  return !named.some((n) => cited.includes(n));
}
