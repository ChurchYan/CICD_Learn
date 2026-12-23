import test from 'node:test';
import assert from 'node:assert/strict';
import { add, subtract, multiply, divide } from '../src/calculator.js';

test('add: 2 + 3 should equal 5', () => {
  assert.equal(add(2, 3), 5);
});

test('subtract: 10 - 4 should equal 6', () => {
  assert.equal(subtract(10, 4), 6);
});

test('multiply: 3 * 4 should equal 12', () => {
  assert.equal(multiply(3, 4), 12);
});

test('divide: 10 / 2 should equal 5 and throw on divide by zero', () => {
  assert.equal(divide(10, 2), 5);
  assert.throws(() => divide(10, 0), /Cannot divide by zero/);
});
