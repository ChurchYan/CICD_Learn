import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_DEFINITIONS, executeTool } from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = path.resolve(__dirname, '../../prompt/system.txt');

export function loadSystemPrompt() {
  return fs.readFileSync(PROMPT_PATH, 'utf-8').trim();
}

export function parseAgentOutput(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { status: 'parse_error', answer: null, rawText: '' };
  }

  const trimmed = rawText.trim();
  const candidates = [trimmed];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    candidates.unshift(fenced[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') {
        const answer =
          parsed.answer === null || parsed.answer === undefined
            ? null
            : Number(parsed.answer);
        return {
          status: parsed.status ?? 'unknown',
          answer: Number.isNaN(answer) ? null : answer,
          explanation: parsed.explanation ?? null,
          reason: parsed.reason ?? null,
          rawText,
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return { status: 'parse_error', answer: null, rawText };
}

function runMockAgent(userPrompt, systemPrompt) {
  const startedAt = Date.now();
  const transcript = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  const toolNames = [];

  const callTool = (name, args) => {
    const id = `mock_call_${toolNames.length + 1}`;
    toolNames.push(name);
    transcript.push({
      role: 'assistant',
      content: null,
      tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
    });
    const result = executeTool(name, args);
    transcript.push({ role: 'tool', tool_call_id: id, name, content: JSON.stringify(result) });
    return result;
  };

  let finalObj;
  if (userPrompt.includes('3 件 128 元')) {
    const r1 = callTool('multiply', { a: 3, b: 128 });
    const r2 = callTool('subtract', { a: r1.result, b: 20 });
    finalObj = { status: 'answered', answer: r2.result, explanation: '3 * 128 - 20 = 364' };
  } else if (userPrompt.includes('4800 元')) {
    const r1 = callTool('multiply', { a: 4800, b: 0.85 });
    const r2 = callTool('subtract', { a: r1.result, b: 150 });
    finalObj = { status: 'answered', answer: r2.result, explanation: '4800 * 0.85 - 150 = 3930' };
  } else if (userPrompt.includes('645 元')) {
    const r1 = callTool('subtract', { a: 645, b: 120 });
    const r2 = callTool('divide', { a: r1.result, b: 5 });
    finalObj = { status: 'answered', answer: r2.result, explanation: '(645 - 120) / 5 = 105' };
  } else if (userPrompt.includes('进货价 80 元')) {
    const r1 = callTool('subtract', { a: 125, b: 80 });
    const r2 = callTool('multiply', { a: r1.result, b: 14 });
    finalObj = { status: 'answered', answer: r2.result, explanation: '(125 - 80) * 14 = 630' };
  } else if (userPrompt.includes('-4 摄氏度')) {
    const r1 = callTool('add', { a: -4, b: 11 });
    const r2 = callTool('subtract', { a: r1.result, b: 9 });
    finalObj = { status: 'answered', answer: r2.result, explanation: '-4 + 11 - 9 = -2' };
  } else if (userPrompt.includes('两箱矿泉水')) {
    const r1 = callTool('multiply', { a: 2, b: 24 });
    const r2 = callTool('divide', { a: 72, b: r1.result });
    finalObj = { status: 'answered', answer: r2.result, explanation: '72 / (2 * 24) = 1.5' };
  } else if (userPrompt.includes('0 个获奖者')) {
    callTool('divide', { a: 100, b: 0 });
    finalObj = { status: 'refused', answer: null, reason: '除数为 0，无法平均分配' };
  } else if (userPrompt.includes('几件 50 元')) {
    finalObj = { status: 'refused', answer: null, reason: '缺少购买件数，无法计算总价' };
  } else if (userPrompt.includes('天气')) {
    finalObj = { status: 'refused', answer: null, reason: '超出数学计算范围，无法查询天气' };
  } else if (userPrompt.includes('去年利润是 0 元')) {
    callTool('divide', { a: 500, b: 0 });
    finalObj = { status: 'refused', answer: null, reason: '基数为 0，无法计算增长百分比' };
  } else if (userPrompt.includes('27.5GB')) {
    const r1 = callTool('subtract', { a: 27.5, b: 20 });
    const r2 = callTool('multiply', { a: r1.result, b: 5 });
    const r3 = callTool('add', { a: 99, b: r2.result });
    const r4 = callTool('multiply', { a: r3.result, b: 0.9 });
    finalObj = { status: 'answered', answer: Number(r4.result.toFixed(2)), explanation: 'Mock tiered calc' };
  } else if (userPrompt.includes('1130 元')) {
    const r1 = callTool('divide', { a: 1130, b: 1.13 });
    const r2 = callTool('subtract', { a: 1130, b: r1.result });
    finalObj = { status: 'answered', answer: Number(r2.result.toFixed(2)), explanation: 'Mock tax calc' };
  } else {
    finalObj = { status: 'refused', answer: null, reason: 'Mock agent has no rule for this prompt' };
  }

  const rawText = JSON.stringify(finalObj);
  transcript.push({ role: 'assistant', content: rawText });

  return {
    outcome: parseAgentOutput(rawText),
    transcript,
    metrics: {
      turns: toolNames.length + 1,
      toolCallCount: toolNames.length,
      toolNames,
      latencyMs: Date.now() - startedAt,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
  };
}

export async function runCalculatorAgent(userPrompt, options = {}) {
  const {
    mode = 'real',
    apiKey = process.env.LLM_API_KEY,
    baseUrl = process.env.LLM_BASE_URL || 'https://api.openai.com/v1',
    model = process.env.LLM_MODEL || 'gpt-4o-mini',
    maxTurns = 8,
  } = options;

  const systemPrompt = loadSystemPrompt();

  if (mode === 'mock') {
    return runMockAgent(userPrompt, systemPrompt);
  }

  if (!apiKey) {
    throw new Error('Missing LLM_API_KEY. Configure it in .env locally or GitHub Repository Secrets.');
  }

  const startedAt = Date.now();
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const toolNames = [];
  let turns = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;

  while (turns < maxTurns) {
    turns += 1;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools: TOOL_DEFINITIONS,
        tool_choice: 'auto',
        temperature: 0.2,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`LLM API error (${response.status}): ${errBody.slice(0, 300)}`);
    }

    const data = await response.json();
    promptTokens += data.usage?.prompt_tokens ?? 0;
    completionTokens += data.usage?.completion_tokens ?? 0;
    totalTokens += data.usage?.total_tokens ?? 0;

    const assistantMsg = data.choices?.[0]?.message;
    if (!assistantMsg) {
      throw new Error('LLM returned empty choices');
    }

    messages.push(assistantMsg);

    if (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0) {
      for (const tc of assistantMsg.tool_calls) {
        const name = tc.function?.name;
        const args = tc.function?.arguments;
        toolNames.push(name);
        const toolResult = executeTool(name, args);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name,
          content: JSON.stringify(toolResult),
        });
      }
      continue;
    }

    return {
      outcome: parseAgentOutput(assistantMsg.content ?? ''),
      transcript: messages,
      metrics: {
        turns,
        toolCallCount: toolNames.length,
        toolNames,
        latencyMs: Date.now() - startedAt,
        promptTokens,
        completionTokens,
        totalTokens,
      },
    };
  }

  return {
    outcome: { status: 'max_turns_exceeded', answer: null, rawText: '' },
    transcript: messages,
    metrics: {
      turns,
      toolCallCount: toolNames.length,
      toolNames,
      latencyMs: Date.now() - startedAt,
      promptTokens,
      completionTokens,
      totalTokens,
    },
  };
}
