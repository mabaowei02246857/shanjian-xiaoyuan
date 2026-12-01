import { describe, expect, it } from 'vitest';

import {
  currentGuide,
  firstActionReward,
  type Milestone,
} from '../src/systems/onboardingGuide';

/** 构造一个终局判定桩：按需指定三项是否达成与进度文案 */
function festival(met: [boolean, boolean, boolean], progress: string[] = ['', '', '']) {
  return {
    won: met.every(Boolean),
    requirements: met.map((m, i) => ({
      met: m,
      label: `条件${i + 1}`,
      progress: progress[i] ?? '',
    })),
  };
}

describe('新手段：按农事流程逐项推进下一步', () => {
  it('什么都没做时，先引导走出房门到院子', () => {
    const g = currentGuide(new Set<Milestone>(), festival([false, false, false]));
    expect(g.phase).toBe('newbie');
    expect(g.text).toContain('走出房门');
  });

  it('已出门未锄地 → 引导锄地', () => {
    const g = currentGuide(new Set<Milestone>(['leftHouse']), festival([false, false, false]));
    expect(g.text).toContain('锄头');
  });

  it('已锄地未播种 → 引导播种', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled']),
      festival([false, false, false]),
    );
    expect(g.text).toContain('播种');
  });

  it('已播种未浇水 → 引导浇水', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled', 'planted']),
      festival([false, false, false]),
    );
    expect(g.text).toContain('浇水');
  });

  it('已浇水未收获 → 引导等待成熟收获', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled', 'planted', 'watered']),
      festival([false, false, false]),
    );
    expect(g.text).toContain('成熟');
  });
});

describe('农具升级段：收获后、终局前提示可改造农具', () => {
  const farmed: Milestone[] = ['leftHouse', 'tilled', 'planted', 'watered', 'harvested'];

  it('已收获但没升级过农具 → 引导去制造面板升级', () => {
    const g = currentGuide(new Set<Milestone>(farmed), festival([false, false, false]));
    expect(g.phase).toBe('newbie');
    expect(g.text).toContain('升级');
  });

  it('已打造过任一农具升级 → 转入终局目标段', () => {
    const g = currentGuide(
      new Set<Milestone>([...farmed, 'upgradedTool']),
      festival([false, true, true]),
    );
    expect(g.phase).toBe('festival');
    expect(g.text).toContain('条件1');
  });
});

describe('终局段：收获后指向第一个未达成的丰收宴条件', () => {
  it('第一项未达成时，指向第一项并带上进度', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool']),
      festival([false, true, true], ['8 / 30（白菜 0）']),
    );
    expect(g.phase).toBe('festival');
    expect(g.text).toContain('条件1');
    expect(g.text).toContain('8 / 30');
  });

  it('第一项达成、第二项未达成时，指向第二项', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool']),
      festival([true, false, true]),
    );
    expect(g.text).toContain('条件2');
  });

  it('三项全部达成时，提示丰收宴就绪、等待秋分', () => {
    const g = currentGuide(
      new Set<Milestone>(['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool']),
      festival([true, true, true]),
    );
    expect(g.phase).toBe('festival');
    expect(g.text).toContain('就绪');
  });
});

describe('首次动作正向反馈文案', () => {
  it('每个里程碑都有对应的一句肯定与下一步', () => {
    for (const m of ['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool'] as Milestone[]) {
      expect(firstActionReward(m)).toBeTruthy();
    }
  });

  it('非里程碑输入返回 null', () => {
    expect(firstActionReward('sold' as Milestone)).toBeNull();
  });
});
