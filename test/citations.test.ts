import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSentence, SentenceBuffer, spokenLabel, wordsToNumber } from '../src/citations.js';
import { TOPICS, pinnedSections, looksPidgin, looksGoodbye } from '../src/topics.js';
import { search, getSection } from '../src/corpus.js';

const allowed = new Set(['constitution:35', 'acja:6', 'police-act:35']);

test('a cited section that was retrieved passes', () => {
  const r = checkSentence('Under section 35 of the Constitution, you must be told why you are arrested.', allowed);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cited, ['constitution:35']);
});

test('a section that was not retrieved is caught', () => {
  const r = checkSentence('Section 36 of the Constitution gives you a fair hearing.', allowed);
  assert.equal(r.ok, false);
  assert.deepEqual(r.unsupported, ['constitution:36']);
});

test('the same number under the wrong statute is caught', () => {
  const r = checkSentence('Section 6 of the Police Act says so.', allowed);
  assert.equal(r.ok, false);
});

test('statute aliases resolve: ACJA and the long name', () => {
  assert.equal(checkSentence('Section 6 of the ACJA says the police must tell you.', allowed).ok, true);
  assert.equal(checkSentence('Section 6 of the Administration of Criminal Justice Act protects you.', allowed).ok, true);
});

test('a bare section number passes only if some retrieved section has it', () => {
  assert.equal(checkSentence('Section 35 says you must be told why.', allowed).ok, true);
  assert.equal(checkSentence('Section 99 says otherwise.', allowed).ok, false);
});

test('Pidgin phrasing after the citation still parses', () => {
  assert.equal(checkSentence('Section 35 of the Police Act talk say dem must tell you your right.', allowed).ok, true);
});

test('sentences with no citation pass', () => {
  assert.equal(checkSentence('Stay calm and ask for a lawyer.', allowed).ok, true);
});

test('sentence buffer splits on sentence ends, not abbreviations', () => {
  const b = new SentenceBuffer();
  const out = [...b.push('Stay calm. Under s. 35 you have rights! Ask '), ...b.push('for a lawyer.')];
  assert.deepEqual(out, ['Stay calm.', 'Under s. 35 you have rights!']);
  assert.equal(b.flush(), 'Ask for a lawyer.');
});

test('spoken labels', () => {
  assert.equal(spokenLabel('acja:6'), 'section 6 of the Administration of Criminal Justice Act');
});

test('retrieval finds the arrest sections for an arrest question', () => {
  const ids = search(['arrested person informed of reason for arrest', 'right to remain silent arrest'], 8).map((h) => h.section.id);
  assert.ok(ids.some((id) => ['constitution:35', 'acja:6', 'police-act:35'].includes(id)), ids.join(','));
});

test('number words are checked like digits', () => {
  assert.equal(wordsToNumber('two hundred and ninety-six'), 296);
  assert.equal(wordsToNumber('thirty five'), 35);
  assert.equal(checkSentence('Under section thirty five of the Constitution you can keep quiet.', allowed).ok, true);
  const bad = checkSentence('As per section two hundred ninety six of the Administration of Criminal Justice Act.', allowed);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unsupported, ['acja:296']);
  assert.equal(checkSentence('Section thirty eight of the Police Act allows it.', allowed).ok, false);
});

test('every pinned topic section exists in the corpus', () => {
  for (const t of TOPICS) for (const id of t.sections) assert.ok(getSection(id), `${t.name}: ${id} missing`);
});

test('topics and quick signals', () => {
  assert.deepEqual(pinnedSections('Police wan carry me go station').topics, ['arrest']);
  assert.ok(pinnedSections('my landlord wan pursue me').topics.includes('tenancy'));
  assert.ok(pinnedSections('They have held my brother for five days without charging him').topics.includes('arrest'));
  assert.ok(pinnedSections('A loan app is sending messages to all my contacts about my debt').topics.includes('data'));
  assert.ok(!pinnedSections('Can a teacher flog my child in school?').topics.includes('data'));
  assert.ok(pinnedSections('Can a teacher flog my child in school?').topics.includes('child'));
  assert.equal(looksPidgin('Police wan carry me go station, wetin I fit do?'), true);
  assert.equal(looksPidgin('My landlord says I must leave by tomorrow, can he do that?'), false);
  assert.equal(looksPidgin('Oga no pay me salary for three months'), true);
  assert.equal(looksPidgin('Police don seize my phone'), true);
  assert.equal(looksPidgin('My employer has not paid me for two months, what can I do?'), false);
  assert.equal(looksPidgin('There is no pay slip and I work for a company in Lagos'), false);
  assert.equal(looksPidgin('I was at the office when the police came'), false);
  assert.equal(looksGoodbye('okay thank you bye'), true);
  assert.equal(looksGoodbye('thanks'), false);
  assert.equal(looksGoodbye('bye'), true);
});

import { buildSummary, textableNumber } from '../src/sms.js';
test('end-of-call text lists the cited sections and nothing when none were cited', () => {
  const body = buildSummary(['constitution:35', 'tenancy-lagos:13', 'nope:1']);
  assert.ok(body);
  assert.match(body!, /Section 35 of the Constitution/i);
  assert.match(body!, /Section 13 of the Lagos Tenancy Law/i);
  assert.ok(!/nope/.test(body!));
  assert.ok(body!.length < 459, `too long for 3 SMS segments: ${body!.length}`);
  assert.equal(buildSummary([]), null);
  assert.ok(textableNumber('+2348012345678'));
  assert.ok(!textableNumber('client:anonymous'));
});

test('does not split a sentence at e.g. or i.e.', () => {
  const b = new SentenceBuffer();
  const out = [...b.push('They can search only if the law allows it, e.g. if you agree. '), ...b.push('Ask for a lawyer. ')];
  assert.deepEqual(out, ['They can search only if the law allows it, e.g. if you agree.', 'Ask for a lawyer.']);
});

test('typographic punctuation cannot hide a citation', () => {
  const allowed = new Set(['child-rights:11', 'constitution:35']);
  assert.equal(checkSentence('That comes from section 221 of the Child\u2019s Rights Act.', allowed).ok, false);
  assert.equal(checkSentence('That is section thirty\u2011six of the Constitution.', allowed).ok, false);
  assert.equal(checkSentence('That is section thirty\u2011five of the Constitution.', allowed).ok, true);
  assert.deepEqual(checkSentence('Section 11 of the Child\u2019s Rights Act protects your child.', allowed).cited, ['child-rights:11']);
});
