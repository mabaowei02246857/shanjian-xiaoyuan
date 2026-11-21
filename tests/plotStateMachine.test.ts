import { describe, expect, it } from 'vitest';

import { createEmptyPlot } from '../src/types/game';
import type { PlotAction, PlotLifecycle, PlotState } from '../src/types/game';
import {
  legalActionsFrom,
  plotLifecycle,
  transition,
} from '../src/systems/plotStateMachine';
import { range } from './helpers';

/**
 * 地块状态机 —— 流程表任务 2.4。
 * 完成标准：「五种状态的非法迁移被明确拒绝」，因此本文件最重要的一组用例
 * 是把 5 × 6 = 30 种组合**穷举**一遍，逐条核对合法与非法。
 */

const STATES: PlotLifecycle[] = ['wild', 'tilled', 'growing', 'harvestable', 'wilted'];
const ACTIONS: PlotAction[] = ['till', 'sow', 'water', 'harvest', 'clear', 'wither'];

/** 期望的合法迁移表。与实现分开写一遍，避免「实现改了测试跟着改」的假通过 */
const EXPECTED: Array<[PlotLifecycle, PlotAction, PlotLifecycle]> = [
  ['wild', 'till', 'tilled'],
  ['tilled', 'sow', 'growing'],
  ['growing', 'water', 'growing'],
  ['growing', 'wither', 'wilted'],
  ['harvestable', 'harvest', 'tilled'],
  ['wilted', 'clear', 'tilled'],
];

describe('transition —— 合法迁移', () => {
  it.each(EXPECTED)('%s 执行 %s 应迁移到 %s', (from, action, to) => {
    const result = transition(from, action);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.next).toBe(to);
  });

  it('合法迁移的总数恰好是 6 条', () => {
    let count = 0;
    for (const s of STATES) for (const a of ACTIONS) if (transition(s, a).ok) count += 1;
    expect(count).toBe(EXPECTED.length);
  });
});

describe('transition —— 非法迁移被明确拒绝', () => {
  it('30 种组合中除 6 条合法迁移外，其余 24 条全部被拒绝', () => {
    const legalKeys = new Set(EXPECTED.map(([s, a]) => `${s}|${a}`));
    const rejected: string[] = [];

    for (const s of STATES) {
      for (const a of ACTIONS) {
        const key = `${s}|${a}`;
        const result = transition(s, a);
        if (legalKeys.has(key)) {
          expect(result.ok, `${key} 应当合法`).toBe(true);
        } else {
          expect(result.ok, `${key} 应当被拒绝`).toBe(false);
          rejected.push(key);
        }
      }
    }
    expect(rejected).toHaveLength(24);
  });

  it('每条拒绝都带有非空的原因，而不是静默失败', () => {
    const legalKeys = new Set(EXPECTED.map(([s, a]) => `${s}|${a}`));
    for (const s of STATES) {
      for (const a of ACTIONS) {
        if (legalKeys.has(`${s}|${a}`)) continue;
        const result = transition(s, a);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason.length).toBeGreaterThan(0);
          // 原因里要能看出是哪个状态拦下的，便于玩家理解
          expect(result.reason).toContain('不能');
        }
      }
    }
  });

  it('荒地不能播种 —— 必须先锄地', () => {
    const result = transition('wild', 'sow');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('荒地不能播种');
  });

  it('可收获状态不能浇水，只能收获', () => {
    expect(transition('harvestable', 'water').ok).toBe(false);
    expect(transition('harvestable', 'harvest').ok).toBe(true);
  });

  it('只有生长中的地块会枯萎 —— 空地与已成熟都不走 wither', () => {
    for (const s of STATES) {
      expect(transition(s, 'wither').ok, `${s} 的 wither`).toBe(s === 'growing');
    }
  });

  it('已枯萎的地不能播种，必须先清苗', () => {
    expect(transition('wilted', 'sow').ok).toBe(false);
    expect(transition('wilted', 'clear').ok).toBe(true);
  });
});

describe('legalActionsFrom', () => {
  it('返回的动作与迁移表一致', () => {
    const sorted = (s: PlotLifecycle) => [...legalActionsFrom(s)].sort();
    expect(sorted('wild')).toEqual(['till']);
    expect(sorted('tilled')).toEqual(['sow']);
    expect(sorted('growing')).toEqual(['water', 'wither']);
    expect(sorted('harvestable')).toEqual(['harvest']);
    expect(sorted('wilted')).toEqual(['clear']);
  });

  it('每个状态至少有一个合法动作，不存在死状态', () => {
    for (const s of STATES) expect(legalActionsFrom(s).length).toBeGreaterThan(0);
  });
});

describe('plotLifecycle —— 由可序列化状态推算地块状态', () => {
  const today = 6;

  it('未锄地 → 荒地', () => {
    expect(plotLifecycle(createEmptyPlot(), today)).toBe('wild');
  });

  it('已锄地但没下种 → 已整地', () => {
    const plot: PlotState = { tilled: true, cropId: null, plantedDay: null, wateredDays: [], fertilized: false };
    expect(plotLifecycle(plot, today)).toBe('tilled');
  });

  it('作物未成熟 → 生长中', () => {
    const plot: PlotState = { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: [], fertilized: false };
    expect(plotLifecycle(plot, today)).toBe('growing');
  });

  it('作物成熟 → 可收获', () => {
    // C01 黄瓜需 6 个有效生长日；夏至（适播节气）第 6 天播种，第 6–11 天浇满
    const plot: PlotState = { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: range(6, 11), fertilized: false };
    expect(plotLifecycle(plot, 11)).toBe('harvestable');
  });

  it('连续断水 → 已枯萎', () => {
    const plot: PlotState = { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: [6], fertilized: false };
    expect(plotLifecycle(plot, 9)).toBe('wilted');
  });

  it('作物编号无法识别时按空地处理，不抛错', () => {
    const plot: PlotState = { tilled: true, cropId: 'C99', plantedDay: 6, wateredDays: [], fertilized: false };
    expect(plotLifecycle(plot, 6)).toBe('tilled');
  });

  it('只有作物编号却没有播种日时按空地处理', () => {
    const plot: PlotState = { tilled: true, cropId: 'C01', plantedDay: null, wateredDays: [], fertilized: false };
    expect(plotLifecycle(plot, 6)).toBe('tilled');
  });

  it('五种状态都能被推算出来（不存在无法到达的状态）', () => {
    const cases: PlotState[] = [
      createEmptyPlot(),
      { tilled: true, cropId: null, plantedDay: null, wateredDays: [], fertilized: false },
      { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: [], fertilized: false },
      { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: range(6, 11), fertilized: false },
      { tilled: true, cropId: 'C01', plantedDay: 6, wateredDays: [6], fertilized: false },
    ];
    const days = [6, 6, 6, 11, 9];
    const observed = cases.map((p, i) => plotLifecycle(p, days[i]));
    expect([...observed].sort()).toEqual(['growing', 'harvestable', 'tilled', 'wild', 'wilted']);
  });
});
