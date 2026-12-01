import { describe, expect, it } from 'vitest';

import { moodTier, moodVisual } from '../src/data/animals';

/**
 * 牲口立绘的心情外观：三档阈值与 `moodTier` 对齐，只做轻微色温/体态差异。
 */
describe('牲口立绘心情外观', () => {
  it('欠佳档（0~1）偏灰、略收、呼吸更慢', () => {
    for (const mood of [0, 1]) {
      const vis = moodVisual(mood);
      expect(vis.tint).toBe(0x9fa9ad);
      expect(vis.alpha).toBe(0.92);
      expect(vis.scale).toBe(0.94);
      expect(vis.breathMs).toBe(2200);
      expect(moodTier(mood).label).toBe('欠佳');
    }
  });

  it('平常档（2~3）恢复原画色与标准体态', () => {
    for (const mood of [2, 3]) {
      const vis = moodVisual(mood);
      expect(vis.tint).toBeNull();
      expect(vis.alpha).toBe(1);
      expect(vis.scale).toBe(1);
      expect(vis.breathMs).toBe(1550);
      expect(moodTier(mood).label).toBe('平常');
    }
  });

  it('上佳档（4~5）偏暖、略挺、呼吸更轻快', () => {
    for (const mood of [4, 5]) {
      const vis = moodVisual(mood);
      expect(vis.tint).toBe(0xffedc2);
      expect(vis.scale).toBe(1.04);
      expect(vis.breathMs).toBe(1200);
      expect(moodTier(mood).label).toBe('上佳');
    }
  });

  it('非法心情按上下限钳制，不产生越界外观', () => {
    expect(moodVisual(Number.NaN)).toEqual(moodVisual(0));
    expect(moodVisual(-9)).toEqual(moodVisual(0));
    expect(moodVisual(99)).toEqual(moodVisual(5));
  });
});
