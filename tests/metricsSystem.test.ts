import { describe, expect, it } from 'vitest';

import type { AnalyticsRecord } from '../src/systems/analyticsSystem';
import {
  buildExport,
  computeMetrics,
  formatDuration,
  toCsv,
} from '../src/systems/metricsSystem';

/**
 * 指标换算的单元测试 —— 流程表 5.6 的验收对象。
 *
 * 面板上那几个数字看着简单，但每一条都对应一个会出错的口径：
 * 「操作步数」数错类别会把一次浇水算成三次；「完成耗时」错认起点
 * 会让第二张卡凭空多出第一张的时间；「首次播种耗时」没有零点就只能
 * 从第一条记录开始算，而这个值会被系统性低估。这些都是**看不出来**的错，
 * 只有把口径固定成用例才能发现。
 *
 * 全部用例都手工构造记录数组，不依赖任何系统 —— 测的是换算，不是采集。
 */

/** 造一条记录 */
function rec(name: string, ts: number, payload: unknown = {}): AnalyticsRecord {
  return { name, payload, ts };
}

/**
 * 按 RFC 4180 把一行 CSV 拆回字段。
 * 测试里自己写一遍解析而不是引第三方库，是为了让「转义对不对」
 * 这件事有个独立的判断标准 —— 用实现的同一套逻辑去验实现，等于没验。
 */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cell);
      cell = '';
    } else {
      cell += ch;
    }
  }
  out.push(cell);
  return out;
}

/** 一局完整跑通的记录流：四张卡依次完成，中间夹一次无效点击 */
function fullSession(): AnalyticsRecord[] {
  return [
    rec('session:start', 0, { at: 0, firstVisit: true, viewport: { w: 1920, h: 1080 } }),
    rec('ui:mistap', 5_000, { x: 10, y: 20 }),
    rec('crop:planted', 10_000, { cropId: 'C01', x: 1, y: 1, day: 1, seasonFit: true }),
    rec('crop:harvested', 20_000, { cropId: 'C01', yield: 3, day: 8 }),
    rec('trade:sold', 25_000, { itemId: 'C01', qty: 3, unitPrice: 10, total: 30, money: 150 }),
    rec('npc:interact', 26_000, { npcId: 'N01' }),
    rec('relation:stageChanged', 30_000, { npcId: 'N01', from: 0, to: 1, stageName: '点头之交' }),
    rec('craft:done', 32_000, { recipeId: 'crate', capacity: 8 }),
    rec('craft:done', 40_000, { recipeId: 'big-can', upgrade: 'watering' }),
  ];
}

describe('会话起点', () => {
  it('取最后一条 session:start，而不是第一条', () => {
    // 跨会话累积是常态：主持人换被试时清档重开，旧记录仍在存储里。
    // 若从头找，第二位被试的耗时会把第一位的一并算上。
    const records = [
      rec('session:start', 0),
      rec('crop:planted', 1_000),
      rec('session:start', 500_000),
      rec('crop:planted', 505_000),
    ];
    const m = computeMetrics(records, 600_000);
    expect(m.startedAt).toBe(500_000);
    expect(m.firstPlantMs).toBe(5_000);
    // 上一次会话的两条记录不该混进来 —— 混进来不但会把完成率抬高，
    // 还会让「首次播种」落在开局之前，算出一个负的耗时
    expect(m.total).toBe(2);
  });

  it('没有 session:start 时退回第一条记录，不崩', () => {
    const m = computeMetrics([rec('crop:planted', 7_000)], 8_000);
    expect(m.startedAt).toBe(7_000);
    expect(m.firstPlantMs).toBe(0);
  });

  it('空记录：完成率为 0，耗时为空，不抛异常', () => {
    const m = computeMetrics([], 1_234);
    expect(m.total).toBe(0);
    expect(m.steps).toBe(0);
    expect(m.errorRate).toBe(0);
    expect(m.firstPlantMs).toBeNull();
    expect(m.completionRate).toBe(0);
    expect(m.doneCount).toBe(0);
    expect(m.elapsedMs).toBe(0);
    expect(m.tasks).toHaveLength(4);
    expect(m.tasks.every((t) => t.durationMs === null)).toBe(true);
  });
});

describe('完成率与耗时', () => {
  it('四张卡全部达成时完成率为 1', () => {
    const m = computeMetrics(fullSession(), 60_000);
    expect(m.doneCount).toBe(4);
    expect(m.completionRate).toBe(1);
    expect(m.tasks.map((t) => t.id)).toEqual(['T1', 'T2', 'T3', 'T4']);
  });

  it('每张卡的耗时从上一张完成时算起，而不是都从开局算起', () => {
    const m = computeMetrics(fullSession(), 60_000);
    const [t1, t2, t3, t4] = m.tasks;
    // T1：开局(0) → 播种(10s)
    expect(t1.durationMs).toBe(10_000);
    // T2：播种(10s) → 卖出(25s)
    expect(t2.durationMs).toBe(15_000);
    // T3：卖出(25s) → 关系提升(30s)
    expect(t3.durationMs).toBe(5_000);
    // T4：关系提升(30s) → 造出大号水壶(40s)
    expect(t4.durationMs).toBe(10_000);
    expect(t1.startAtMs).toBe(0);
    expect(t2.startAtMs).toBe(10_000);
  });

  it('未完成的卡不给耗时（给「至今为止」会被读成「做完了但很慢」）', () => {
    const records = fullSession().slice(0, 6); // 只到 npc:interact
    const m = computeMetrics(records, 100_000);
    const t3 = m.tasks[2];
    expect(t3.done).toBe(false);
    expect(t3.durationMs).toBeNull();
  });

  it('首次播种耗时相对开局计算 —— H1 的因变量', () => {
    const m = computeMetrics(fullSession(), 60_000);
    expect(m.firstPlantMs).toBe(10_000);
  });

  it('从未播种时首次播种耗时为 null 而不是 0', () => {
    // 0 与「没做」在报告里是完全不同的两件事，不能混
    const m = computeMetrics([rec('session:start', 0), rec('plot:acted', 3_000)], 9_000);
    expect(m.firstPlantMs).toBeNull();
  });
});

describe('操作步数的口径', () => {
  it('只数玩家动作与无效输入，不数派生状态', () => {
    const m = computeMetrics(fullSession(), 60_000);
    // 动作：mistap, planted, harvested, sold, interact, craft×2 = 7
    // relation:stageChanged 属于 state，不入账
    expect(m.steps).toBe(7);
    expect(m.errors).toBe(1);
    expect(m.errorRate).toBeCloseTo(1 / 8, 6);
  });

  it('浇一次水不会因为连带事件被记成多次操作', () => {
    // 真实链路里一次浇水会同时产生 crop:watered、plot:stateChanged、
    // inventory:changed 三条记录。若不分类别，操作步数会虚高到三倍。
    const records = [
      rec('session:start', 0),
      rec('crop:watered', 1_000, { x: 1, y: 1, day: 1 }),
      rec('plot:stateChanged', 1_001, { x: 1, y: 1, from: 'growing', to: 'watered', action: 'water', day: 1 }),
      rec('inventory:changed', 1_002, { slots: [] }),
    ];
    const m = computeMetrics(records, 2_000);
    expect(m.steps).toBe(1);
    expect(m.byCategory).toMatchObject({ action: 1, state: 2, error: 0, meta: 1 });
  });

  it('误点与被拒分开计数（改进方向不同）', () => {
    const records = [
      rec('session:start', 0),
      rec('ui:mistap', 1_000, { x: 0, y: 0 }),
      rec('plot:actionRejected', 2_000, { x: 1, y: 1, action: 'water', from: 'wild', reason: '还没锄地', day: 1 }),
    ];
    const m = computeMetrics(records, 3_000);
    const t1 = m.tasks[0];
    expect(t1.mistaps).toBe(1);
    expect(t1.rejects).toBe(1);
    expect(m.errors).toBe(2);
  });

  it('各卡的步数互不重叠，且合计等于总步数', () => {
    const m = computeMetrics(fullSession(), 60_000);
    const sum = m.tasks.reduce((n, t) => n + t.steps, 0);
    expect(sum).toBe(m.steps);
  });
});

describe('任务三的关系判定', () => {
  it('重置时补发的 0→0 阶段上报不算「关系更近」', () => {
    // RelationSystem 在 reset / load 之后会为每位邻居补发一次 stageChanged
    // 上报当前状态。不过滤的话，开局第一秒就「完成任务三」，完成率虚高
    const records = [
      rec('session:start', 0),
      rec('relation:stageChanged', 100, { npcId: 'N01', from: 0, to: 0, stageName: '陌生' }),
      rec('relation:stageChanged', 120, { npcId: 'N02', from: 0, to: 0, stageName: '陌生' }),
    ];
    expect(computeMetrics(records, 1_000).tasks[2].done).toBe(false);
  });

  it('真正跨过一级才算完成', () => {
    const records = [
      rec('session:start', 0),
      rec('relation:stageChanged', 9_000, { npcId: 'N01', from: 0, to: 1, stageName: '点头之交' }),
    ];
    const m = computeMetrics(records, 10_000);
    expect(m.tasks[2].done).toBe(true);
    expect(m.tasks[2].durationMs).toBe(9_000);
  });
});

describe('任务四的产物判定', () => {
  it('造木箱不算，造大号水壶才算', () => {
    const base = [rec('session:start', 0)];
    const crate = computeMetrics([...base, rec('craft:done', 1_000, { recipeId: 'crate', capacity: 8 })], 2_000);
    expect(crate.tasks[3].done).toBe(false);

    const can = computeMetrics([...base, rec('craft:done', 1_000, { recipeId: 'big-can', upgrade: 'watering' })], 2_000);
    expect(can.tasks[3].done).toBe(true);
  });

  it('跳着做也算数：先造水壶再播种，两张卡各自成立', () => {
    // 可用性测试允许自由探索，判定只看结果是否达成，不预设先后
    const records = [
      rec('session:start', 0),
      rec('craft:done', 1_000, { recipeId: 'big-can', upgrade: 'watering' }),
      rec('crop:planted', 9_000, { cropId: 'C01' }),
    ];
    const m = computeMetrics(records, 10_000);
    expect(m.tasks[0].done).toBe(true); // T1 播种
    expect(m.tasks[3].done).toBe(true); // T4 大号水壶
    expect(m.doneCount).toBe(2);
    expect(m.completionRate).toBe(0.5);
  });

  it('任务二要求收获与卖出都发生，只收获不算完成', () => {
    const records = [
      rec('session:start', 0),
      rec('crop:planted', 1_000),
      rec('crop:harvested', 2_000, { cropId: 'C01', yield: 1 }),
    ];
    const m = computeMetrics(records, 3_000);
    expect(m.tasks[1].done).toBe(false);
    expect(m.tasks[1].conditions.map((c) => c.done)).toEqual([true, false]);
  });
});

describe('统计与排行', () => {
  it('事件计数按降序排，并带上中文标签与归类', () => {
    const m = computeMetrics(fullSession(), 60_000);
    const top = m.counts[0];
    const counts = m.counts.map((c) => c.count);
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);
    expect(m.counts.every((c) => c.label.length > 0)).toBe(true);
    expect(top.count).toBeGreaterThanOrEqual(1);
  });

  it('首次出现只统计真实发生过的动作', () => {
    const m = computeMetrics(fullSession(), 60_000);
    const planted = m.firsts.find((f) => f.name === 'crop:planted');
    const fished = m.firsts.find((f) => f.name === 'fishing:cast');
    expect(planted?.atMs).toBe(10_000);
    expect(fished?.atMs).toBeNull();
  });

  it('场景提示次数单独统计（H1 的自变量侧）', () => {
    const records = [
      rec('session:start', 0),
      rec('hint:shown', 500, { hintId: 'h1', x: 0, y: 0, day: 1 }),
      rec('hint:shown', 900, { hintId: 'h2', x: 0, y: 0, day: 1 }),
    ];
    expect(computeMetrics(records, 1_000).hints).toBe(2);
  });
});

describe('导出', () => {
  it('CSV 首行是表头，行数与记录数一致', () => {
    const records = fullSession();
    const lines = toCsv(records, 60_000).split('\r\n');
    expect(lines).toHaveLength(records.length + 1);
    expect(lines[0].startsWith('seq,ts,elapsedMs,event,label,category,payload')).toBe(true);
  });

  it('CSV 与 JSON 只导出本次会话，行数与面板口径一致', () => {
    // 面板说「本次 2 条」而导出文件里有 4 条的话，报告里的数字与附件对不上账
    const records = [
      rec('session:start', 0),
      rec('crop:planted', 1_000),
      rec('session:start', 500_000),
      rec('crop:planted', 505_000),
    ];
    expect(toCsv(records, 600_000).split('\r\n')).toHaveLength(3);
    expect(JSON.parse(buildExport(records, { participant: 'P1', exportedAt: 'x', appVersion: '0.1.0' }, 600_000)).records)
      .toHaveLength(2);
  });

  it('CSV 对含逗号与引号的载荷做转义（否则 Excel 会错列）', () => {
    // 断言方式是「把行解回来还得到 7 列」，而不是比对转义后的字面量 ——
    // 后者只能证明我照着实现写了一遍期望，证明不了 Excel 不会错列
    const csv = toCsv([rec('ui:mistap', 1_000, { note: 'a,b"c' })], 2_000);
    const [header, row] = csv.split('\r\n');
    expect(splitCsvLine(header)).toHaveLength(7);
    expect(splitCsvLine(row)).toHaveLength(7);
    expect(splitCsvLine(row)[6]).toBe('{"note":"a,b\\"c"}');
  });

  it('JSON 导出保留原始记录，可被解析回来', () => {
    const records = fullSession();
    const parsed = JSON.parse(buildExport(records, { participant: 'P3', exportedAt: 'x', appVersion: '0.1.0' }, 60_000));
    expect(parsed.meta.participant).toBe('P3');
    expect(parsed.meta.recordCount).toBe(records.length);
    expect(parsed.records).toHaveLength(records.length);
    // 顺带带上算好的指标，打开文件就能看懂
    expect(parsed.metrics.doneCount).toBe(4);
  });
});

describe('formatDuration', () => {
  it('未达成为「—」，秒级带一位小数，超过一分钟给分秒', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(0)).toBe('0 秒');
    expect(formatDuration(12_400)).toBe('12.4 秒');
    expect(formatDuration(83_000)).toBe('1 分 23 秒');
    expect(formatDuration(120_000)).toBe('2 分');
  });
});
