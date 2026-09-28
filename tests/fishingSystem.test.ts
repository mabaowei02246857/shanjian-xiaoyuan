import { describe, expect, it } from 'vitest';

import {
  CAST_FAR,
  CAST_MID,
  CAST_ZONE_LABELS,
  castDoubleChance,
  castHitRate,
  castZone,
} from '../src/systems/fishingSystem';

describe('钓鱼：蓄力力度 → 落点档位', () => {
  it('三个档位按力度分界，门槛值归入更高一档', () => {
    expect(castZone(0)).toBe('shallow');
    expect(castZone(CAST_MID - 0.01)).toBe('shallow');
    expect(castZone(CAST_MID)).toBe('mid');
    expect(castZone(CAST_FAR - 0.01)).toBe('mid');
    expect(castZone(CAST_FAR)).toBe('deep');
    expect(castZone(1)).toBe('deep');
  });

  it('力度越界也能安全计算（夹在 0..1）', () => {
    expect(castZone(-5)).toBe('shallow');
    expect(castZone(9)).toBe('deep');
    expect(castHitRate(-5)).toBeCloseTo(0.45, 5);
    expect(castHitRate(9)).toBeCloseTo(0.87, 5);
  });

  it('命中率随力度单调上升 —— 「蓄得久更划算」必须能被算出来', () => {
    expect(castHitRate(0)).toBeLessThan(castHitRate(0.4));
    expect(castHitRate(0.4)).toBeLessThan(castHitRate(0.8));
    expect(castHitRate(0)).toBeCloseTo(0.45, 5);
    expect(castHitRate(1)).toBeCloseTo(0.87, 5);
  });

  it('双尾只有深水才有 —— 它是远投的独家回报', () => {
    expect(castDoubleChance(0)).toBe(0);
    expect(castDoubleChance(CAST_MID)).toBe(0);
    expect(castDoubleChance(CAST_FAR)).toBeGreaterThan(0);
    expect(castDoubleChance(1)).toBeGreaterThan(0);
  });

  it('每一档都有给玩家的文案', () => {
    for (const zone of ['shallow', 'mid', 'deep'] as const) {
      expect(CAST_ZONE_LABELS[zone].length).toBeGreaterThan(0);
    }
  });
});
