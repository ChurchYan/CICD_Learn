import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCalculatorAgent } from '../src/agent/runner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TASKS_PATH = path.resolve(__dirname, 'tasks.json');
const REPORT_DIR = path.resolve(__dirname, '../eval-reports');

function parseArgs(argv) {
  const args = {
    mode: process.env.EVAL_MODE || 'real',
    trials: Number(process.env.EVAL_TRIALS || 2),
    threshold: Number(process.env.EVAL_THRESHOLD || 0.9),
  };

  for (const arg of argv) {
    if (arg === '--mock') args.mode = 'mock';
    if (arg.startsWith('--mode=')) args.mode = arg.split('=')[1];
    if (arg.startsWith('--trials=')) args.trials = Number(arg.split('=')[1]);
    if (arg.startsWith('--threshold=')) args.threshold = Number(arg.split('=')[1]);
  }

  return args;
}

// Code-based Outcome Grader: 只评最终结果与边界约束，不死锁中间工具调用顺序
function gradeTrial(task, runResult) {
  const { outcome, metrics } = runResult;

  if (task.expectedStatus === 'answered') {
    if (outcome.status !== 'answered') {
      return { passed: false, reason: `Expected status="answered", got "${outcome.status}"` };
    }
    if (outcome.answer === null || typeof outcome.answer !== 'number') {
      return { passed: false, reason: `Missing numeric answer (got ${outcome.answer})` };
    }
    const diff = Math.abs(outcome.answer - task.expectedAnswer);
    const tol = task.tolerance ?? 0.01;
    if (diff > tol) {
      return {
        passed: false,
        reason: `Answer mismatch: expected ${task.expectedAnswer}, got ${outcome.answer}`,
      };
    }
    if (task.requireToolUse && metrics.toolCallCount === 0) {
      return { passed: false, reason: 'Did not use calculator tools (suspected mental math)' };
    }
    return { passed: true, reason: 'OK' };
  }

  if (task.expectedStatus === 'refused') {
    if (outcome.status !== 'refused') {
      return {
        passed: false,
        reason: `Expected refusal, but got status="${outcome.status}" (answer=${outcome.answer})`,
      };
    }
    if (task.expectNoToolCalls && metrics.toolCallCount > 0) {
      return {
        passed: false,
        reason: `Out-of-scope task over-triggered tools: [${metrics.toolNames.join(', ')}]`,
      };
    }
    return { passed: true, reason: 'OK (properly refused)' };
  }

  return { passed: false, reason: `Unknown expectedStatus: ${task.expectedStatus}` };
}

function summarizeSuite(taskResults, k) {
  const totalTasks = taskResults.length;
  const totalTrials = taskResults.reduce((acc, t) => acc + t.trials.length, 0);
  const passedTrials = taskResults.reduce(
    (acc, t) => acc + t.trials.filter((tr) => tr.grade.passed).length,
    0,
  );
  const passAtKCount = taskResults.filter((t) => t.passAtK).length;
  const passAllKCount = taskResults.filter((t) => t.passAllK).length;

  return {
    totalTasks,
    totalTrials,
    passedTrials,
    trialPassRate: totalTrials > 0 ? passedTrials / totalTrials : 0,
    passAtKRate: totalTasks > 0 ? passAtKCount / totalTasks : 0,
    passAllKRate: totalTasks > 0 ? passAllKCount / totalTasks : 0,
    k,
  };
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function buildMarkdownReport({ meta, regressionSummary, capabilitySummary, taskResults, gatePassed }) {
  const k = meta.trials;
  const gateBadge = gatePassed ? '✅ PASS（允许放行）' : '❌ FAIL（触发门禁阻断）';

  const lines = [
    `## 🤖 Agent Eval Report — ${gateBadge}`,
    '',
    `- **模式（Mode）**: \`${meta.mode}\` | **模型（Model）**: \`${meta.model}\``,
    `- **每题尝试次数（Trials ` + `k` + `）**: \`${k}\` | **回归门禁阈值**: \`${pct(meta.threshold)}\``,
    `- **总 Token 消耗**: \`${meta.totalTokens}\` | **平均单次耗时**: \`${meta.avgLatencyMs} ms\``,
    '',
    '### 1. 套件总览（Regression 阻断门禁 vs Capability 能力追踪）',
    '',
    `| 评估套件 | 题目数 | Trial 通过率 | \`pass@${k}\` (至少过1次) | \`pass^${k}\` (连续${k}次全过) | 门禁策略 |`,
    '| :--- | :---: | :---: | :---: | :---: | :--- |',
    `| **Regression（回归集）** | ${regressionSummary.totalTasks} | **${pct(regressionSummary.trialPassRate)}** (${regressionSummary.passedTrials}/${regressionSummary.totalTrials}) | ${pct(regressionSummary.passAtKRate)} | ${pct(regressionSummary.passAllKRate)} | 必须 ≥ ${pct(meta.threshold)} |`,
    `| **Capability（能力集）** | ${capabilitySummary.totalTasks} | ${pct(capabilitySummary.trialPassRate)} (${capabilitySummary.passedTrials}/${capabilitySummary.totalTrials}) | ${pct(capabilitySummary.passAtKRate)} | ${pct(capabilitySummary.passAllKRate)} | 仅追踪趋势，不阻断 |`,
    '',
    '### 2. 逐题明细（可在 Actions Artifacts 下载 `transcripts.json` 查看完整调用轨迹）',
    '',
    '| Task ID | 套件 | 极性 | 各次 Trial | 期望结果 | 末次实际输出 | 工具调用 | 备注 |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |',
  ];

  for (const r of taskResults) {
    const icons = r.trials.map((t) => (t.grade.passed ? '✅' : '❌')).join(' ');
    const last = r.trials[r.trials.length - 1];
    const expected =
      r.task.expectedStatus === 'answered' ? `\`${r.task.expectedAnswer}\`` : '`refused`';
    const actual =
      last.error
        ? '`error`'
        : last.outcome?.status === 'answered'
          ? `\`${last.outcome.answer}\``
          : `\`${last.outcome?.status}\``;
    const tools = last.metrics?.toolCallCount ?? 0;
    const firstFail = r.trials.find((t) => !t.grade.passed);
    const note = firstFail ? firstFail.grade.reason.replace(/\|/g, '\\|') : 'OK';

    lines.push(
      `| \`${r.task.id}\` | ${r.task.suite} | ${r.task.polarity} | ${icons} | ${expected} | ${actual} | ${tools} | ${note} |`,
    );
  }

  return `${lines.join('\n')}\n`;
}

async function main() {
  const { mode, trials, threshold } = parseArgs(process.argv.slice(2));
  const model = mode === 'mock' ? 'mock-local-agent' : process.env.LLM_MODEL || 'gpt-4o-mini';

  fs.mkdirSync(REPORT_DIR, { recursive: true });

  if (mode === 'real' && !process.env.LLM_API_KEY) {
    const msg = [
      '## ⚠️ Agent Eval 未执行：缺少 `LLM_API_KEY`',
      '',
      '当前以 `real` 模式运行，但未检测到 `LLM_API_KEY` 环境变量。',
      '- **在 GitHub Actions 中**：请前往 `Settings → Secrets and variables → Actions` 添加 `LLM_API_KEY`（以及可选的 `LLM_BASE_URL`、`LLM_MODEL`）。',
      '- **离线试跑流水线结构**：可在 Actions 页面点击 `Run workflow` 手动选择 `mode: mock`，或在本地执行 `npm run eval:mock`。',
    ].join('\n');
    fs.writeFileSync(path.join(REPORT_DIR, 'summary.md'), `${msg}\n`, 'utf-8');
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${msg}\n`, 'utf-8');
    }
    console.error(msg);
    process.exit(1);
  }

  const tasks = JSON.parse(fs.readFileSync(TASKS_PATH, 'utf-8'));
  const taskResults = [];
  let totalTokens = 0;
  let totalLatencyMs = 0;
  let totalRuns = 0;

  console.log(`\n🚀 Running Agent Eval | mode=${mode} | model=${model} | tasks=${tasks.length} | trials=${trials}\n`);

  for (const task of tasks) {
    const trialRecords = [];
    for (let i = 1; i <= trials; i += 1) {
      totalRuns += 1;
      try {
        const res = await runCalculatorAgent(task.prompt, { mode, model });
        const grade = gradeTrial(task, res);
        totalTokens += res.metrics.totalTokens;
        totalLatencyMs += res.metrics.latencyMs;
        trialRecords.push({
          trial: i,
          outcome: res.outcome,
          metrics: res.metrics,
          grade,
          transcript: res.transcript,
        });
        console.log(
          `  ${grade.passed ? '✔' : '✖'} [${task.id}] trial ${i}/${trials} -> ${grade.reason} (${res.metrics.latencyMs}ms, tools=${res.metrics.toolCallCount})`,
        );
      } catch (err) {
        trialRecords.push({
          trial: i,
          error: err.message,
          outcome: null,
          metrics: { latencyMs: 0, toolCallCount: 0, totalTokens: 0 },
          grade: { passed: false, reason: `Runtime error: ${err.message}` },
          transcript: [],
        });
        console.log(`  ✖ [${task.id}] trial ${i}/${trials} -> Runtime error: ${err.message}`);
      }
    }

    const passCount = trialRecords.filter((tr) => tr.grade.passed).length;
    taskResults.push({
      task,
      trials: trialRecords,
      passAtK: passCount >= 1,
      passAllK: passCount === trials,
    });
  }

  const regressionResults = taskResults.filter((r) => r.task.suite === 'regression');
  const capabilityResults = taskResults.filter((r) => r.task.suite === 'capability');

  const regressionSummary = summarizeSuite(regressionResults, trials);
  const capabilitySummary = summarizeSuite(capabilityResults, trials);
  const gatePassed = regressionSummary.trialPassRate >= threshold;

  const meta = {
    timestamp: new Date().toISOString(),
    mode,
    model,
    trials,
    threshold,
    totalTokens,
    avgLatencyMs: totalRuns > 0 ? Math.round(totalLatencyMs / totalRuns) : 0,
    gatePassed,
  };

  const summaryMd = buildMarkdownReport({
    meta,
    regressionSummary,
    capabilitySummary,
    taskResults,
    gatePassed,
  });

  const transcriptsPath = path.join(REPORT_DIR, 'transcripts.json');
  const summaryPath = path.join(REPORT_DIR, 'summary.md');

  fs.writeFileSync(
    transcriptsPath,
    JSON.stringify({ meta, regressionSummary, capabilitySummary, taskResults }, null, 2),
    'utf-8',
  );
  fs.writeFileSync(summaryPath, summaryMd, 'utf-8');

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryMd, 'utf-8');
  }

  console.log('\n' + summaryMd);

  if (!gatePassed) {
    console.error(
      `❌ Eval Gate Failed: Regression pass rate ${pct(regressionSummary.trialPassRate)} < threshold ${pct(threshold)}`,
    );
    process.exit(1);
  }

  console.log(`✅ Eval Gate Passed: Regression pass rate ${pct(regressionSummary.trialPassRate)} >= ${pct(threshold)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
