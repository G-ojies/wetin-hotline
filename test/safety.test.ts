import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mismatchedRight, unsafeAdvice, emptyOffer, blockingAdvice } from '../src/safety.js';
import { SCOPE, ONLY_WHEN, citedOutOfScope } from '../src/scope.js';
import { getSection } from '../src/corpus.js';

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

test('offers the hotline cannot keep are dropped', () => {
  assert.ok(emptyOffer('Do you need help filing a complaint?'));
  assert.ok(emptyOffer('Do you need help finding a lawyer or the police station address?'));
  assert.ok(emptyOffer('Would you like me to write the letter for you?'));
  assert.ok(!emptyOffer('Do you have a written tenancy agreement?'));
  assert.ok(!emptyOffer('You can file a complaint with the Commission under section 46 of the Data Protection Act.'));
  assert.ok(!emptyOffer('Do you want to know how that notice should be delivered?'));
});

test('scope notes point at real sections', () => {
  for (const id of Object.keys(SCOPE)) assert.ok(getSection(id), `${id} missing`);
});

test('sections are kept to their setting', () => {
  for (const id of Object.keys(ONLY_WHEN)) assert.ok(getSection(id), `${id} missing`);
  assert.equal(citedOutOfScope(['child-rights:221'], 'Can a teacher flog my child in school?'), 'child-rights:221');
  assert.equal(citedOutOfScope(['child-rights:221'], 'Can a court sentence my son to prison? He is 15'), null);
  assert.equal(citedOutOfScope(['child-rights:11'], 'Can a teacher flog my child in school?'), null);
});

test('no advice to block a landlord or tell police "you are not required to"', () => {
  assert.ok(blockingAdvice('Please stay calm and do not let him enter or throw your things out.'));
  assert.ok(blockingAdvice('No let dem carry your property comot.'));
  assert.ok(!blockingAdvice('The landlord cannot lock you out without a court order.'));
  assert.ok(unsafeAdvice('You are not required to unlock your phone if the police have not followed the proper legal steps.', ['search']));
  assert.ok(!unsafeAdvice('You are not required to unlock your phone.', ['tenancy']));
  assert.ok(emptyOffer('Do you need help contacting the school or a lawyer?'));
});
