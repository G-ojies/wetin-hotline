import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Call } from '../src/agent.js';

function fakeCall() {
  const said: string[] = [];
  const ended: string[] = [];
  const call = new Call({ say: (t) => t.trim() && said.push(t.trim()), end: (r) => ended.push(r) });
  return { call, said, ended };
}

test('a silent caller is nudged once, then the call ends politely', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { call, said, ended } = fakeCall();
    call.armIdle(0);
    mock.timers.tick(9_999);
    assert.equal(said.length, 0);
    mock.timers.tick(1);
    assert.match(said[0]!, /still there/);
    mock.timers.tick(60_000);
    assert.equal(said.length, 2);
    assert.match(said[1]!, /end the call/);
    assert.deepEqual(ended, ['caller silent']);
    mock.timers.tick(60_000);
    assert.equal(said.length, 2, 'nothing more after hanging up');
  } finally {
    mock.timers.reset();
  }
});

test('the wait includes the time it takes to speak the last answer', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { call, said } = fakeCall();
    call.armIdle(50); // about 19 s of speech
    mock.timers.tick(20_000);
    assert.equal(said.length, 0);
    mock.timers.tick(10_000);
    assert.equal(said.length, 1);
  } finally {
    mock.timers.reset();
  }
});

test('caller activity or hanging up cancels the timer', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const a = fakeCall();
    a.call.armIdle(0);
    a.call.activity();
    mock.timers.tick(60_000);
    assert.equal(a.said.length, 0);

    const b = fakeCall();
    b.call.armIdle(0);
    b.call.hangup();
    b.call.armIdle(0);
    mock.timers.tick(60_000);
    assert.equal(b.said.length, 0);
  } finally {
    mock.timers.reset();
  }
});
