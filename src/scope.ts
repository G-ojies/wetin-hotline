// Short notes on what a section covers, for sections a model tends to stretch.
// Each note is put next to the section text, so the model reads the limit with the law.
// Every id is checked against the corpus by the tests.

export const SCOPE: Record<string, string> = {
  'child-rights:221':
    'Scope: this limits the sentences a court may give a child. It is not about discipline at home or in school.',
  'labour-act:54':
    'Scope: subsection 4 says no employer may give a woman notice of dismissal during her maternity absence, or notice that ends during it. It says nothing about dismissal at other times, so do not say that sacking a pregnant worker is always illegal. Say what it protects, for example: "The Labour Act protects you from being given notice of dismissal while you are on maternity leave."',
  'child-rights:11':
    'Scope: do not give a flat yes or no about caning or flogging. Say what the section says, for example: "The Child\'s Rights Act says no child in the care of a school should suffer physical injury, abuse or degrading punishment."',
  'acja:30':
    'Scope: a recognizance is a written promise to appear, with or without sureties. It is not money paid to the police.',
  'ndpa:28':
    'Scope: an assessment a company must do before high-risk processing. It is not a rule about who a company may contact.',
};

/**
 * Sections that may be cited only when the caller's words are about that setting. A sentence
 * citing one outside it is dropped: "section 221 of the Child's Rights Act" is about court
 * sentences, and the model kept using it for school discipline.
 */
export const ONLY_WHEN: Record<string, RegExp> = {
  'child-rights:221': /\b(court|sentence[ds]?|judge|magistrate|prison|jail|convict)/i,
};

export function citedOutOfScope(cited: string[], callerWords: string): string | null {
  for (const id of cited) if (ONLY_WHEN[id] && !ONLY_WHEN[id].test(callerWords)) return id;
  return null;
}

/**
 * Flat verdicts the law does not give. When the caller's words match `when`, a sentence that is
 * only a verdict like this is dropped, and the answer starts from what the section says instead.
 */
const VERDICTS: { when: RegExp; verdict: RegExp; guide: string }[] = [
  {
    // Labour Act s.54 protects against notice of dismissal during maternity absence only.
    when: /\b(pregnan|belle|maternity|expecting a baby)/i,
    guide:
      'Open with what section 54 of the Labour Act protects: no notice of dismissal while the woman is on maternity leave, or notice that ends during it. Do not start with yes or no, and do not say sacking a pregnant worker is always illegal. Each sentence must make sense on its own.',
    verdict: /\b(?:e no (?:dey )?legal|no be legal|(?:is|it's|that's|that is) not (?:legal|allowed|lawful)|illegal|unlawful|(?:cannot|can'?t|no fit|must not) (?:sack|fire|dismiss))\b/i,
  },
  {
    // Child's Rights Act s.11 forbids physical injury and degrading punishment; it does not use the word flog.
    when: /\b(flog|cane|caning|whip|spank|corporal)/i,
    guide:
      "Open with what section 11 of the Child's Rights Act says: no child in the care of a school should suffer physical injury, abuse or degrading punishment. Do not start with yes or no. Each sentence must make sense on its own.",
    verdict: /\b(?:(?:cannot|can'?t|no fit|must not|may not|is not allowed to|are not allowed to) (?:flog|cane|whip|beat)|(?:flogging|caning) (?:is|na) (?:illegal|not allowed|banned))\b|^\s*(?:no|yes)[,.!]?\s*$/i,
  },
];

export function flatVerdict(sentence: string, callerWords: string): boolean {
  return VERDICTS.some((v) => v.when.test(callerWords) && v.verdict.test(sentence));
}

/** A steer for the answer model when the caller asks one of these questions, so it does not need the filter. */
export function verdictGuide(callerWords: string): string | null {
  return VERDICTS.find((v) => v.when.test(callerWords))?.guide ?? null;
}
