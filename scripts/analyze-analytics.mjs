#!/usr/bin/env node
/**
 * 埋点导出的离线汇总 —— 流程表 3.9「数据整理与初步分析」的工具部分。
 *
 * 用法：
 *   node scripts/analyze-analytics.mjs p1.json p2.json p3.json
 *   node scripts/analyze-analytics.mjs v1/*.json --out 数据集v1.md
 *
 * 为什么要单独写这个脚本，而不是在面板里直接看：
 *   1. 面板一次只看一位被试，而结论要建立在 5 个人之上；
 *   2. 面板读的是浏览器里的实时记录，而**报告要以导出文件为依据** ——
 *      文件能存档、能复核、能被别人重新算一遍，内存里的数字不能。
 *
 * 关键约束：这个脚本**不重算任何指标**，只做汇总与对比。
 * 每个导出文件的 `metrics` 字段都是游戏内同一份 computeMetrics 产出的，
 * 拿它当输入意味着「面板上看到的」与「报告里写的」必然一致，
 * 不会出现两套实现算法不同的经典翻车。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const argv = process.argv.slice(2);
const files = argv.filter((a) => !a.startsWith('--'));
const flagIndex = argv.indexOf('--out');
const outPath = flagIndex >= 0 ? argv[flagIndex + 1] : null;

if (files.length === 0) {
  console.error('用法：node scripts/analyze-analytics.mjs <导出文件.json ...> [--out 报告.md]');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 读取
// ---------------------------------------------------------------------------

const sessions = [];

for (const file of files) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`跳过 ${basename(file)}：${err.message}`);
    continue;
  }
  const metrics = data.metrics;
  if (!metrics) {
    console.error(`跳过 ${basename(file)}：没有 metrics 字段（可能不是本工具导出的文件）`);
    continue;
  }
  sessions.push({ name: basename(file).replace(/\.json$/i, ''), meta: data.meta ?? {}, metrics });
}

if (sessions.length === 0) {
  console.error('没有可用的数据。');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------

/** 秒，保留一位小数。缺值统一给「—」，不带单位后缀 —— 免得出现「— s」这种残句 */
const sec = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} s` : '—');
const pct = (v) => (typeof v === 'number' ? `${(v * 100).toFixed(0)}%` : '—');

function median(values) {
  const nums = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

const mean = (values) => {
  const nums = values.filter((v) => typeof v === 'number');
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

const lines = [];
const say = (s = '') => lines.push(s);

say(`# 埋点数据汇总`);
say();
say(`- 生成时刻：${new Date().toISOString()}`);
say(`- 样本数：${sessions.length} 份导出文件`);
say(`- 数据来源：各文件自带的 metrics（游戏内 computeMetrics 产出，未在此处重算）`);
say();

// —— 逐个被试 ——
say(`## 一、逐份明细`);
say();
say('| 文件 | 被试 | 记录数 | 完成率 | 会话时长 | 首次播种 | 操作步数 | 无效输入 | 误操作率 |');
say('|---|---|---|---|---|---|---|---|---|');
for (const s of sessions) {
  const m = s.metrics;
  say(
    `| ${s.name} | ${s.meta.participant ?? '—'} | ${m.total} | ${m.doneCount}/${m.tasks.length}（${pct(m.completionRate)}） | ` +
      `${sec(m.elapsedMs)} | ${sec(m.firstPlantMs)} | ${m.steps} | ${m.errors} | ${pct(m.errorRate)} |`,
  );
}
say();

// —— 任务级耗时 ——
say(`## 二、各任务完成情况与耗时（秒）`);
say();
const taskTitles = sessions[0].metrics.tasks.map((t) => `${t.order} ${t.short}`);
say(`| 文件 | ${taskTitles.join(' | ')} |`);
say(`|---|${taskTitles.map(() => '---').join('|')}|`);
for (const s of sessions) {
  const cells = s.metrics.tasks.map((t) => (t.done ? sec(t.durationMs) : '未完成'));
  say(`| ${s.name} | ${cells.join(' | ')} |`);
}
say();
say('> 耗时自上一张任务卡完成时起算；首张卡自会话零点起算。');
say('> 若某张卡之前有卡未完成，该卡窗口退到会话起点（详见 metricsSystem 的说明）。');
say();

// —— 总体统计 ——
const completionRates = sessions.map((s) => s.metrics.completionRate);
const firstPlants = sessions.map((s) => s.metrics.firstPlantMs).filter((v) => typeof v === 'number');
const allTaskDurations = sessions.flatMap((s) => s.metrics.tasks.filter((t) => t.done).map((t) => t.durationMs));

say(`## 三、总体统计`);
say();
say(`| 指标 | 中位数 | 均值 | n |`);
say(`|---|---|---|---|`);
say(`| 任务完成率 | ${pct(median(completionRates))} | ${pct(mean(completionRates))} | ${completionRates.length} |`);
say(`| 首次播种耗时（秒） | ${sec(median(firstPlants))} | ${sec(mean(firstPlants))} | ${firstPlants.length} |`);
say(`| 单卡完成耗时（秒） | ${sec(median(allTaskDurations))} | ${sec(mean(allTaskDurations))} | ${allTaskDurations.length} |`);
say();
say('> 中位数是主指标：本项目的样本量是 5 人，均值会被单个极端值带跑。');
say('> 立项文档 H1 的判据是「首次播种耗时中位数相对基线降幅 ≥ 30%」，基线来自第 1 周认知走查。');
say();

// —— 漏斗：卡在哪一步 ——
say(`## 四、流失环节（漏斗）`);
say();
const total = sessions.length;
const conditionStats = new Map();
for (const s of sessions) {
  for (const task of s.metrics.tasks) {
    for (const cond of task.conditions) {
      const key = `${task.order}｜${cond.label}`;
      const row = conditionStats.get(key) ?? { hit: 0, total: 0 };
      row.total += 1;
      if (cond.done) row.hit += 1;
      conditionStats.set(key, row);
    }
  }
}
say('| 达成条件 | 达成人数 | 达成率 |');
say('|---|---|---|');
for (const [key, row] of conditionStats) {
  say(`| ${key} | ${row.hit}/${row.total} | ${pct(row.hit / total)} |`);
}
say();
say('> 达成率明显低于同卡其他条件的，就是这一步卡住了多数被试 —— ');
say('> 4.7「问题修复」的清单应当从这里来，而不是凭主观感受。');
say();

// —— 事件排行 ——
const eventTotals = new Map();
for (const s of sessions) {
  for (const c of s.metrics.counts) {
    eventTotals.set(c.label, (eventTotals.get(c.label) ?? 0) + c.count);
  }
}
const topEvents = [...eventTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
say(`## 五、全部样本合计的高频事件（前 10）`);
say();
say('| 事件 | 次数 |');
say('|---|---|');
for (const [label, count] of topEvents) say(`| ${label} | ${count} |`);
say();

const report = lines.join('\n');
if (outPath) {
  writeFileSync(outPath, report, 'utf8');
  console.log(`已写出 ${outPath}（${sessions.length} 份样本）`);
} else {
  console.log(report);
}
