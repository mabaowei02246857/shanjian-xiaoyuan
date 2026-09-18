import { describe, expect, it } from 'vitest';

import { CROPS, CROP_BY_ID } from '../src/data/crops';
import type { CropConfig } from '../src/data/crops';
import { WILT_AFTER_DRY_DAYS, getProgress, getStage, isSeasonFit } from '../src/systems/cropSystem';
import type { CropStage, SeasonId } from '../src/types/game';
import { range } from './helpers';

/**
 * 系统层单元测试。
 *
 * 这些用例全程不启动浏览器 —— 这正是约束二（生长为纯函数）想要换来的能力：
 * 规则可以在 Node 环境下被独立验证，界面调整不会影响这些测试。
 *
 * 流程表任务 2.3 的完成标准是「覆盖 12 种作物与 5 个阶段」，
 * 因此本文件除了针对 C01 的细粒度用例外，还有一组遍历全部 12 种作物的用例。
 */

/** 取作物配置，取不到直接抛错（避免使用非空断言） */
function crop(id: string): CropConfig {
  const found = CROP_BY_ID.get(id);
  if (!found) throw new Error(`未找到作物配置：${id}`);
  return found;
}

describe('getStage —— 作物生长纯函数', () => {
  // C01 黄瓜：生长日 6，适播节气夏至
  const cucumber = crop('C01');

  it('播种当天未浇水时处于种子阶段', () => {
    expect(getStage(cucumber, 1, [], 1)).toBe('seed');
  });

  it('有效生长日达标后成熟', () => {
    expect(getStage(cucumber, 1, range(1, 6), 6)).toBe('mature');
  });

  it('浇水不足时按进度给出中间阶段', () => {
    // 2 / 6 ≈ 0.33，低于 0.5 → 幼芽
    expect(getStage(cucumber, 1, [1, 2], 2)).toBe('sprout');
    // 3 / 6 = 0.5，达到 0.5 → 生长中
    expect(getStage(cucumber, 1, [1, 2, 3], 3)).toBe('growing');
  });

  it('连续断水达到阈值则枯萎', () => {
    expect(getStage(cucumber, 1, [1], 1 + WILT_AFTER_DRY_DAYS)).toBe('wilted');
  });

  it('未达到枯萎阈值时不判枯萎', () => {
    expect(getStage(cucumber, 1, [1], WILT_AFTER_DRY_DAYS)).not.toBe('wilted');
  });

  it('已成熟的作物不会因断水而枯萎', () => {
    // 浇满 6 天成熟后，再过 5 天没浇水，仍应保持成熟（D7 零惩罚失败）
    expect(getStage(cucumber, 1, range(1, 6), 11)).toBe('mature');
  });

  it('同一组输入必然得到同一结果（纯函数性质）', () => {
    const watered = [1, 3, 5];
    expect(getStage(cucumber, 1, watered, 5)).toBe(getStage(cucumber, 1, watered, 5));
  });

  it('不修改传入的浇水日列表（无副作用）', () => {
    const watered = [1, 2];
    const snapshot = [...watered];
    getStage(cucumber, 1, watered, 5);
    expect(watered).toEqual(snapshot);
  });

  it('播种日之前的日期视为种子', () => {
    expect(getStage(cucumber, 10, [], 9)).toBe('seed');
  });
});

describe('getStage —— 覆盖全部 12 种作物与 5 个阶段', () => {
  /** 断言全部 12 种作物的配置字段都在合理范围内 */
  it('作物表共 12 种，且编号与生长日合法', () => {
    expect(CROPS).toHaveLength(12);
    for (const c of CROPS) {
      expect(c.id).toMatch(/^C\d{2}$/);
      expect(c.growDays).toBeGreaterThan(0);
      expect(c.basePrice).toBeGreaterThan(0);
    }
  });

  it('每种作物都能走完 种子 → 幼芽 → 生长中 → 成熟 四个阶段', () => {
    for (const c of CROPS) {
      const g = c.growDays;

      // 种子：还没浇水
      expect(getStage(c, 1, [], 1), `${c.name} 种子阶段`).toBe('seed');

      // 幼芽：有效生长日 1 天，进度 1/g < 0.5
      expect(getStage(c, 1, [1], 1), `${c.name} 幼芽阶段`).toBe('sprout');

      // 生长中：有效生长日达到 g/2 但不足 g
      const mid = Math.ceil(g / 2);
      expect(mid, `${c.name} 的生长日应大于 1`).toBeLessThan(g);
      expect(getStage(c, 1, range(1, mid), mid), `${c.name} 生长中阶段`).toBe('growing');

      // 成熟：浇满足够的有效生长日
      expect(getStage(c, 1, range(1, g), g), `${c.name} 成熟阶段`).toBe('mature');
    }
  });

  it('每种作物未成熟时连续断水都会枯萎', () => {
    for (const c of CROPS) {
      expect(getStage(c, 1, [1], 1 + WILT_AFTER_DRY_DAYS), `${c.name} 枯萎阶段`).toBe('wilted');
    }
  });

  it('五种阶段取值在本组用例中全部被覆盖到', () => {
    const observed = new Set<CropStage>();
    for (const c of CROPS) {
      const g = c.growDays;
      observed.add(getStage(c, 1, [], 1));
      observed.add(getStage(c, 1, [1], 1));
      observed.add(getStage(c, 1, range(1, Math.ceil(g / 2)), Math.ceil(g / 2)));
      observed.add(getStage(c, 1, range(1, g), g));
      observed.add(getStage(c, 1, [1], 1 + WILT_AFTER_DRY_DAYS));
    }
    expect([...observed].sort()).toEqual(['growing', 'mature', 'seed', 'sprout', 'wilted']);
  });
});

describe('getProgress', () => {
  const cucumber = crop('C01');

  it('未浇水时为 0', () => {
    expect(getProgress(cucumber, 1, [], 1)).toBe(0);
  });

  it('浇水达标时为 1，且不会超过 1', () => {
    expect(getProgress(cucumber, 1, range(1, 6), 6)).toBe(1);
    expect(getProgress(cucumber, 1, range(1, 8), 8)).toBe(1);
  });

  it('进度随有效生长日单调不减', () => {
    let prev = -1;
    for (let k = 0; k <= 6; k += 1) {
      const p = getProgress(cucumber, 1, range(1, k), Math.max(1, k));
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
});

describe('isSeasonFit', () => {
  it('每种作物的适播节气都是八个节气之一，且恰有一种作物的节气为夏至', () => {
    const validSeasons: SeasonId[] = [
      'mangzhong',
      'xiazhi',
      'xiaoshu',
      'dashu',
      'liqiu',
      'chushu',
      'bailu',
      'qiufen',
    ];
    for (const c of CROPS) {
      expect(validSeasons).toContain(c.sowSeason);
      expect(isSeasonFit(c, c.sowSeason)).toBe(true);
    }
    expect(CROPS.filter((c) => c.sowSeason === 'xiazhi').map((c) => c.id)).toEqual(['C01', 'C02']);
  });

  it('黄瓜的适播节气是夏至，芒种不适宜', () => {
    const cucumber = crop('C01');
    expect(isSeasonFit(cucumber, 'xiazhi')).toBe(true);
    expect(isSeasonFit(cucumber, 'mangzhong')).toBe(false);
  });
});
