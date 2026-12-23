import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DEFINITIONS, executeTool } from '../src/agent/tools.js';

test('tools: defines 4 calculator tools', () => {
  const names = TOOL_DEFINITIONS.map((t) => t.function.name);
  assert.deepEqual(names, ['add', 'subtract', 'multiply', 'divide']);
});

test('tools: executes valid tool calls with object or JSON string args', () => {
  assert.deepEqual(executeTool('multiply', { a: 3, b: 128 }), { ok: true, result: 384 });
  assert.deepEqual(executeTool('subtract', '{"a": 384, "b": 20}'), { ok: true, result: 364 });
});

test('tools: safely catches divide-by-zero and invalid tool names without crashing', () => {
  const divZero = executeTool('divide', { a: 100, b: 0 });
  assert.equal(divZero.ok, false);
  assert.match(divZero.error, /Cannot divide by zero/);

  const unknown = executeTool('power', { a: 2, b: 3 });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /Unknown tool/);
});
