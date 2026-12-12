import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Attempts, PER_IP, OVERALL, WINDOW_MS } from './attempts.ts';

test('one visitor is locked out after 5 different wrong codes, then let in after the window', () => {
  const a = new Attempts();
  const t = 1_000_000;
  for (let i = 0; i < PER_IP - 1; i++) a.fail('1.1.1.1', `c${i}`, t);
  assert.equal(a.blocked('1.1.1.1', t), 0);
  a.fail('1.1.1.1', 'c-last', t);
  assert.equal(a.blocked('1.1.1.1', t), 15);
  assert.equal(a.blocked('2.2.2.2', t), 0, 'other visitors are not affected');
  assert.equal(a.blocked('1.1.1.1', t + WINDOW_MS + 1), 0);
});

test('the same wrong code sent 9 times (one run with a typo) counts once', () => {
  const a = new Attempts();
  for (let i = 0; i < 9; i++) a.fail('1.1.1.1', 'typo', 0);
  assert.equal(a.blocked('1.1.1.1', 0), 0);
});

test('guesses spread over many addresses hit the overall limit', () => {
  const a = new Attempts();
  for (let i = 0; i < OVERALL; i++) a.fail(`10.0.0.${i}`, `c${i}`, 0);
  assert.ok(a.blocked('99.99.99.99', 0) > 0);
});

test('the right code clears that visitor', () => {
  const a = new Attempts();
  for (let i = 0; i < PER_IP - 1; i++) a.fail('1.1.1.1', `c${i}`, 0);
  a.succeed('1.1.1.1');
  a.fail('1.1.1.1', 'again', 0);
  assert.equal(a.blocked('1.1.1.1', 0), 0);
});
