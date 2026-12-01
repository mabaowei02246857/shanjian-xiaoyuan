import { describe, expect, it } from 'vitest';

import { CROPS, CROP_BY_ID } from '../src/data/crops';
import type { CropConfig } from '../src/data/crops';
import { DAYS_PER_SEASON, SEASONS } from '../src/data/seasons';
import { WILT_AFTER_DRY_DAYS, getProgress, getStage, getYield, gradeCrop, isSeasonFit } from '../src/systems/cropSystem';
import type { CropStage, SeasonId } from '../src/types/game';
import { range } from './helpers';

/**
 * 系统层单元测试。
 *
 * 这些用例全程不启动浏览器 —— 这正是约束二（生长为纯函数）想要换来的能力：
 * 规则可以在 Node 环境下被独立验证，界面调整不会影响这些测试。
 *
 * 流程表任务 2.3 的完成标准是「覆盖全部作物与 5 个阶段」，
 * 因此本文件除了针对 C01 的细粒度用例外，还有一组遍历全部作物的用例。
 *
 * 任务 3.4 之后：getStage 会按「播种当天的节气」判定是否适播，
 * 非适播播种整茬减速到 60%。因此测试里每个作物的播种日都取它
 * 适播节气的第一天（否则在第 1 天种黄瓜会被判为跨节气减速，
 * 成长天数与预期不符 —— 那并非测试想要验证的行为）。
 */

/** 取作物配置，取不到直接抛错（避免使用非空断言） */
function crop(id: string): CropConfig {
  const found = CROP_BY_ID.get(id);
  if (!found) throw new Error(`未找到作物配置：${id}`);
  return found;
}

/** 节气 id → 该节气第一天的游戏日（芒种=1，夏至=6，小暑=11 …） */
function seasonStartDay(season: SeasonId): number {
  const idx = SEASONS.findIndex((s) => s.id === season);
  return idx * DAYS_PER_SEASON + 1;
}

describe('getStage —— 作物生长纯函数', () => {
  // C01 黄瓜：生长日 6，适播节气夏至（第 6 天起）
  const cucumber = crop('C01');
  const start = seasonStartDay('xiazhi');

  it('播种当天未浇水时处于种子阶段', () => {
    expect(getStage(cucumber, start, [], start)).toBe('seed');
  });

  it('有效生长日达标后成熟', () => {
    expect(getStage(cucumber, start, range(start, start + 5), start + 5)).toBe('mature');
  });

  it('浇水不足时按进度给出中间阶段', () => {
    // 2 / 6 ≈ 0.33，低于 0.5 → 幼芽
    expect(getStage(cucumber, start, [start, start + 1], start + 1)).toBe('sprout');
    // 3 / 6 = 0.5，达到 0.5 → 生长中
    expect(getStage(cucumber, start, range(start, start + 2), start + 2)).toBe('growing');
  });

  it('连续断水达到阈值则枯萎', () => {
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS)).toBe('wilted');
  });

  it('未达到枯萎阈值时不判枯萎', () => {
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS - 1)).not.toBe('wilted');
  });

  it('耕种宽容：额外宽容天数抬高枯萎阈值，达到抬高后的阈值才枯萎（不增产、不改品质）', () => {
    // 宽容 1 天：阈值 3 → 4；断水 3 天仍生长，断水 4 天才枯
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS, 1)).not.toBe('wilted');
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS + 1, 1)).toBe('wilted');
    // 宽容 2 天：阈值 3 → 5；断水 4 天仍生长
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS + 1, 2)).not.toBe('wilted');
    expect(getStage(cucumber, start, [start], start + WILT_AFTER_DRY_DAYS + 2, 2)).toBe('wilted');
  });

  it('已成熟的作物不会因断水而枯萎', () => {
    // 浇满 6 天成熟后，再过 5 天没浇水，仍应保持成熟（D7 零惩罚失败）
    expect(getStage(cucumber, start, range(start, start + 5), start + 10)).toBe('mature');
  });

  it('同一组输入必然得到同一结果（纯函数性质）', () => {
    const watered = [start, start + 2, start + 4];
    expect(getStage(cucumber, start, watered, start + 4)).toBe(
      getStage(cucumber, start, watered, start + 4),
    );
  });

  it('不修改传入的浇水日列表（无副作用）', () => {
    const watered = [start, start + 1];
    const snapshot = [...watered];
    getStage(cucumber, start, watered, start + 4);
    expect(watered).toEqual(snapshot);
  });

  it('播种日之前的日期视为种子', () => {
    expect(getStage(cucumber, start, [], start - 1)).toBe('seed');
  });
});

describe('getStage —— 覆盖全部作物与 5 个阶段', () => {
  /** 断言全部作物的配置字段都在合理范围内 */
  it('作物表共 15 种，且编号与生长日合法', () => {
    // 2026-11-21：新增 C15 小麦（大田作物）
    expect(CROPS).toHaveLength(15);
    for (const c of CROPS) {
      expect(c.id).toMatch(/^C\d{2}$/);
      expect(c.growDays).toBeGreaterThan(0);
      expect(c.basePrice).toBeGreaterThan(0);
    }
  });

  it('每种作物都能走完 种子 → 幼芽 → 生长中 → 成熟 四个阶段', () => {
    for (const c of CROPS) {
      const g = c.growDays;
      const start = seasonStartDay(c.sowSeason);

      // 种子：还没浇水
      expect(getStage(c, start, [], start), `${c.name} 种子阶段`).toBe('seed');

      // 幼芽：有效生长日 1 天，进度 1/g < 0.5
      expect(getStage(c, start, [start], start), `${c.name} 幼芽阶段`).toBe('sprout');

      // 生长中：有效生长日达到 g/2 但不足 g
      const mid = Math.ceil(g / 2);
      expect(mid, `${c.name} 的生长日应大于 1`).toBeLessThan(g);
      expect(getStage(c, start, range(start, start + mid - 1), start + mid - 1), `${c.name} 生长中阶段`).toBe(
        'growing',
      );

      // 成熟：浇满足够的有效生长日
      expect(getStage(c, start, range(start, start + g - 1), start + g - 1), `${c.name} 成熟阶段`).toBe(
        'mature',
      );
    }
  });

  it('每种作物未成熟时连续断水都会枯萎', () => {
    for (const c of CROPS) {
      const start = seasonStartDay(c.sowSeason);
      expect(getStage(c, start, [start], start + WILT_AFTER_DRY_DAYS), `${c.name} 枯萎阶段`).toBe('wilted');
    }
  });

  it('五种阶段取值在本组用例中全部被覆盖到', () => {
    const observed = new Set<CropStage>();
    for (const c of CROPS) {
      const g = c.growDays;
      const start = seasonStartDay(c.sowSeason);
      observed.add(getStage(c, start, [], start));
      observed.add(getStage(c, start, [start], start));
      observed.add(getStage(c, start, range(start, start + Math.ceil(g / 2) - 1), start + Math.ceil(g / 2) - 1));
      observed.add(getStage(c, start, range(start, start + g - 1), start + g - 1));
      observed.add(getStage(c, start, [start], start + WILT_AFTER_DRY_DAYS));
    }
    expect([...observed].sort()).toEqual(['growing', 'mature', 'seed', 'sprout', 'wilted']);
  });
});

describe('getProgress', () => {
  const cucumber = crop('C01');
  const start = seasonStartDay('xiazhi');

  it('未浇水时为 0', () => {
    expect(getProgress(cucumber, start, [], start)).toBe(0);
  });

  it('浇水达标时为 1，且不会超过 1', () => {
    expect(getProgress(cucumber, start, range(start, start + 5), start + 5)).toBe(1);
    expect(getProgress(cucumber, start, range(start, start + 7), start + 7)).toBe(1);
  });

  it('进度随有效生长日单调不减', () => {
    let prev = -1;
    for (let k = 0; k <= 6; k += 1) {
      const p = getProgress(cucumber, start, range(start, start + k - 1), Math.max(start, start + k - 1));
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
});

describe('getStage —— 非适播节气播种减速（任务 3.4）', () => {
  it('非适播节气播种：整茬成长系数降到 60%', () => {
    const cucumber = crop('C01'); // 适播夏至，growDays=6
    const wrongStart = 1; // 第 1 天是芒种，非适播

    // 非适播播种，浇 3 天，有效生长日 = 3 × 0.6 = 1.8（浮点近似）
    expect(3 * 0.6).toBeCloseTo(1.8, 5);
    expect(getStage(cucumber, wrongStart, range(1, 3), 3)).toBe('sprout'); // 1.8/6 < 0.5
  });

  it('非适播播种也能成熟，只是需要更多浇水日', () => {
    const cucumber = crop('C01'); // growDays=6
    const wrongStart = 1; // 芒种

    // 要凑满 6 个有效生长日，需浇 6 / 0.6 = 10 天；多浇 1 天留浮点裕量
    const watered = range(1, 11);
    expect(getStage(cucumber, wrongStart, watered, 11)).toBe('mature');
  });

  it('非适播播种不会死亡（不因节气不适而枯萎）', () => {
    const cucumber = crop('C01');
    const wrongStart = 1;
    // 连续 3 天断水才会枯萎；这里每天都浇、只是非适播减速，不应枯萎
    const watered = range(1, 6);
    expect(getStage(cucumber, wrongStart, watered, 6)).not.toBe('wilted');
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

  it('晚熟的白菜/萝卜在白露补种仍按适播满速，秋分不再适宜；其余作物不受影响', () => {
    const cabbage = crop('C12');
    const radish = crop('C11');
    expect(isSeasonFit(cabbage, 'bailu')).toBe(true);
    expect(isSeasonFit(radish, 'bailu')).toBe(true);
    expect(isSeasonFit(cabbage, 'qiufen')).toBe(false);
    expect(isSeasonFit(radish, 'qiufen')).toBe(false);
    expect(isSeasonFit(crop('C01'), 'bailu')).toBe(false);
  });
});

describe('gradeCrop —— 收获品质纯函数（A1）', () => {
  // C01 黄瓜：growDays=6，适播夏至（第 6 天起）
  const cucumber = crop('C01');
  const start = seasonStartDay('xiazhi');
  const end = start + cucumber.growDays - 1;

  it('适播 + 浇满整个生长周期 → 极品', () => {
    expect(gradeCrop(cucumber, start, range(start, end), end)).toBe('gold');
  });

  it('适播 + 浇水覆盖 ≥ 70% → 优质', () => {
    // 5/6 ≈ 0.83 ≥ 0.7
    expect(gradeCrop(cucumber, start, range(start, start + 4), end)).toBe('silver');
  });

  it('适播 + 浇水覆盖不足 70% → 普通', () => {
    // 4/6 ≈ 0.67 < 0.7
    expect(gradeCrop(cucumber, start, range(start, start + 3), end)).toBe('normal');
  });

  it('非适播播种即使浇满也最高只到优质，不产极品', () => {
    const wrongStart = 1; // 芒种，非适播
    expect(gradeCrop(cucumber, wrongStart, range(wrongStart, wrongStart + 5), wrongStart + 5)).toBe('silver');
  });

  it('同一组输入必然得到同一结果（纯函数性质）', () => {
    const watered = range(start, start + 4);
    expect(gradeCrop(cucumber, start, watered, end)).toBe(gradeCrop(cucumber, start, watered, end));
  });

  it('不修改传入的浇水日列表（无副作用）', () => {
    const watered = range(start, start + 3);
    const snapshot = [...watered];
    gradeCrop(cucumber, start, watered, end);
    expect(watered).toEqual(snapshot);
  });
});

describe('gradeCrop —— 施肥提质一档（肥料消耗品）', () => {
  const cucumber = crop('C01');
  const start = seasonStartDay('xiazhi');
  const end = start + cucumber.growDays - 1;

  it('普通品质施肥 → 优质', () => {
    // 4/6 ≈ 0.67 < 0.7 → 不施肥为 normal
    const watered = range(start, start + 3);
    expect(gradeCrop(cucumber, start, watered, end)).toBe('normal');
    expect(gradeCrop(cucumber, start, watered, end, true)).toBe('silver');
  });

  it('优质品质施肥 → 极品', () => {
    // 5/6 ≈ 0.83 ≥ 0.7 → 不施肥为 silver
    const watered = range(start, start + 4);
    expect(gradeCrop(cucumber, start, watered, end)).toBe('silver');
    expect(gradeCrop(cucumber, start, watered, end, true)).toBe('gold');
  });

  it('极品品质施肥封顶，不继续拔高', () => {
    const watered = range(start, end);
    expect(gradeCrop(cucumber, start, watered, end)).toBe('gold');
    expect(gradeCrop(cucumber, start, watered, end, true)).toBe('gold');
  });

  it('非适播浇满本为优质，施肥提到极品', () => {
    const wrongStart = 1; // 芒种，非适播
    expect(gradeCrop(cucumber, wrongStart, range(wrongStart, wrongStart + 5), wrongStart + 5)).toBe('silver');
    expect(gradeCrop(cucumber, wrongStart, range(wrongStart, wrongStart + 5), wrongStart + 5, true)).toBe('gold');
  });
});

describe('getYield —— 份数随品质（2026-11-29 完备化①）', () => {
  it('普通 1 / 优质 2 / 极品 3，确定性无随机', () => {
    expect(getYield('normal')).toBe(1);
    expect(getYield('silver')).toBe(2);
    expect(getYield('gold')).toBe(3);
  });
});
