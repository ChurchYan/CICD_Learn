import { add, subtract, multiply, divide } from '../calculator.js';

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'add',
      description: '计算两个数字之和 (a + b)',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: '第一个加数' },
          b: { type: 'number', description: '第二个加数' },
        },
        required: ['a', 'b'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'subtract',
      description: '计算两个数字之差 (a - b)',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: '被减数' },
          b: { type: 'number', description: '减数' },
        },
        required: ['a', 'b'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'multiply',
      description: '计算两个数字之积 (a * b)',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: '第一个乘数' },
          b: { type: 'number', description: '第二个乘数' },
        },
        required: ['a', 'b'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'divide',
      description: '计算两个数字之商 (a / b)，除数 b 不能为 0',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: '被除数' },
          b: { type: 'number', description: '除数（不能为 0）' },
        },
        required: ['a', 'b'],
      },
    },
  },
];

const TOOL_MAP = { add, subtract, multiply, divide };

export function executeTool(name, rawArgs) {
  const fn = TOOL_MAP[name];
  if (!fn) {
    return { ok: false, error: `Unknown tool: ${name}` };
  }

  let args = rawArgs;
  if (typeof rawArgs === 'string') {
    try {
      args = JSON.parse(rawArgs);
    } catch (err) {
      return { ok: false, error: `Invalid JSON arguments: ${err.message}` };
    }
  }

  const { a, b } = args ?? {};
  if (typeof a !== 'number' || typeof b !== 'number' || Number.isNaN(a) || Number.isNaN(b)) {
    return { ok: false, error: 'Arguments a and b must be valid numbers' };
  }

  try {
    const result = fn(a, b);
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
