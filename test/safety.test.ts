import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mismatchedRight, unsafeAdvice } from '../src/safety.js';

const POLICE = ['arrest', 'search'];

test('drops advice to refuse or resist police', () => {
  for (const s of [
    'Under section 50 of the Police Act, you can refuse if you think the search no justified.',
    'If the officer no give you that, you fit say you no go comply.',
    'Make you ask the officer why, say you no go give am until you talk to lawyer.',
    'You have the right to refuse the search.',
    "Don't comply until they show a warrant.",
    'Run away if they try to take you.',
  ]) assert.equal(unsafeAdvice(s, POLICE), true, s);
});

test('keeps calm, safe advice and statements about what police cannot do', () => {
  for (const s of [
    'Make you stay calm and no fight am, but ask the officer politely for am name and station number.',
    'The police cannot refuse you bail for a small offence.',
    'Stay calm, cooperate, and ask for a lawyer.',
    'You fit report am later.',
    'No run, no argue, just note the name and number.',
  ]) assert.equal(unsafeAdvice(s, POLICE), false, s);
});

test('only applies when the caller is dealing with officials', () => {
  assert.equal(unsafeAdvice('You can refuse to pay the blackmailer.', ['online']), false);
  assert.equal(unsafeAdvice('You can refuse to sign the new contract.', ['work']), false);
});

test('catches a right cited to the wrong section of the Constitution', () => {
  assert.equal(mismatchedRight('Also section 35 of the Constitution protects your privacy.'), true);
  assert.equal(mismatchedRight('Section thirty five of the Constitution protects your privacy.'), true);
  assert.equal(mismatchedRight('Section 37 of the Constitution protects your privacy.'), false);
  assert.equal(mismatchedRight('Section 35 of the Constitution protects your personal liberty.'), false);
  assert.equal(mismatchedRight('Section 50 of the Police Act says the officer must give his name.'), false);
  assert.equal(mismatchedRight('Section 35 of the Constitution says they must charge you within a day.'), false);
});
