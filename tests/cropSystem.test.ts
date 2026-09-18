import { describe, expect, it } from 'vitest';

import { CROP_BY_ID } from '../src/data/crops';
import type { CropConfig } from '../src/data/crops';
import { WILT_AFTER_DRY_DAYS, getProgress, getStage, isSeasonFit } from '../src/systems/cropSystem';

/**
 * 系统层单元测试。
 *
 * 这些用例全程不启动浏览器 —— 这正是约束二（生长为纯函数）想要换来的能力：
 * 规则可以在 Node 环境下被独立验证，界面调整不会影响这些测试。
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
    expect(getStage(cucumber, 1, [1, 2, 3, 4, 5, 6], 6)).toBe('mature');
  });

  it('浇水不足时按进度给出中间阶段', () => {
    // 2 / 6 ≈ 0.33，低于 0.5 → 幼芽
    expect(getStage(cucumber, 1, [1, 2], 2)).toBe('sprout');
    // 4 / 6 ≈ 0.67，达到 0.5 → 生长中
    expect(getStage(cucumber, 1, [1, 2, 3, 4], 4)).toBe('growing');
  });

  it('连续断水达到阈值则枯萎', () => {
    // 第 1 天浇过水，此后连续断水达到阈值
    expect(getStage(cucumber, 1, [1], 1 + WILT_AFTER_DRY_DAYS)).toBe('wilted');
  });

  it('未达到枯萎阈值时不判枯萎', () => {
    expect(getStage(cucumber, 1, [1], WILT_AFTER_DRY_DAYS)).not.toBe('wilted');
  });

  it('已成熟的作物不会因断水而枯萎', () => {
    // 浇满 6 天成熟后，再过 5 天没浇水，仍应保持成熟（D7 零惩罚失败）
    expect(getStage(cucumber, 1, [1, 2, 3, 4, 5, 6], 11)).toBe('mature');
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

describe('getProgress', () => {
  const cucumber = crop('C01');

  it('未浇水时为 0', () => {
    expect(getProgress(cucumber, 1, [], 1)).toBe(0);
  });

  it('浇水达标时为 1，且不会超过 1', () => {
    expect(getProgress(cucumber, 1, [1, 2, 3, 4, 5, 6], 6)).toBe(1);
    expect(getProgress(cucumber, 1, [1, 2, 3, 4, 5, 6, 7, 8], 8)).toBe(1);
  });
});

describe('isSeasonFit', () => {
  it('黄瓜的适播节气是夏至，芒种不适宜', () => {
    const cucumber = crop('C01');
    expect(isSeasonFit(cucumber, 'xiazhi')).toBe(true);
    expect(isSeasonFit(cucumber, 'mangzhong')).toBe(false);
  });
});
