// Short notes on what a section covers, for sections a model tends to stretch.
// Each note is put next to the section text, so the model reads the limit with the law.
// Every id is checked against the corpus by the tests.

export const SCOPE: Record<string, string> = {
  'child-rights:221':
    'Scope: this limits the sentences a court may give a child. It is not about discipline at home or in school.',
  'labour-act:54':
    'Scope: subsection 4 says no employer may give a woman notice of dismissal during her maternity absence, or notice that ends during it. It says nothing about dismissal at other times.',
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
