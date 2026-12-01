import { describe, expect, it } from 'vitest';

import {
  CAST_FAR,
  CAST_MID,
  CAST_ZONE_LABELS,
  castDoubleChance,
  castHitRate,
  castZone,
  createTension,
  tensionConfigFor,
  tensionStep,
  tensionZoneCenter,
  tensionZoneWidth,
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

describe('钓鱼：收线张力小游戏（2026-11-20 放宽后数值护栏）', () => {
  it('三档稀有度时长：普通 3.5s / 少见 5s / 稀有 7s', () => {
    expect(tensionConfigFor('common').durationMs).toBe(3500);
    expect(tensionConfigFor('uncommon').durationMs).toBe(5000);
    expect(tensionConfigFor('rare').durationMs).toBe(7000);
  });

  it('普通档绿区更宽、摆动更慢（base 0.48 / min 0.24 / 周期 3200ms）', () => {
    const cfg = tensionConfigFor('common');
    expect(cfg.baseZone).toBeCloseTo(0.48, 5);
    expect(cfg.minZone).toBeCloseTo(0.24, 5);
    expect(cfg.periodMs).toBe(3200);
    expect(cfg.assist).toBeUndefined();
  });

  it('辅助模式只放宽不改变奖励（base 0.62 / min 0.30 / 周期 3600ms）', () => {
    const cfg = tensionConfigFor('common', true);
    expect(cfg.baseZone).toBeCloseTo(0.62, 5);
    expect(cfg.minZone).toBeCloseTo(0.3, 5);
    expect(cfg.periodMs).toBe(3600);
    expect(cfg.assist).toBe(true);
  });

  it('初始张力进度 0.35、状态 running', () => {
    const s = createTension();
    expect(s.progress).toBeCloseTo(0.35, 5);
    expect(s.elapsedMs).toBe(0);
    expect(s.status).toBe('running');
  });

  it('绿区宽度随时间从 base 线性收窄到 min；辅助档再 ×1.35', () => {
    const cfg = tensionConfigFor('common');
    expect(tensionZoneWidth(0, cfg)).toBeCloseTo(cfg.baseZone, 5);
    expect(tensionZoneWidth(cfg.durationMs, cfg)).toBeCloseTo(cfg.minZone, 5);
    const assist = tensionConfigFor('common', true);
    expect(tensionZoneWidth(0, assist)).toBeCloseTo(Math.min(1, assist.baseZone * 1.35), 5);
  });

  it('技能被动系数放大绿区宽度，不改变时长与摆动周期', () => {
    const base = tensionConfigFor('common');
    const boosted = tensionConfigFor('common', false, 1.2);
    expect(boosted.durationMs).toBe(base.durationMs);
    expect(boosted.periodMs).toBe(base.periodMs);
    expect(tensionZoneWidth(0, boosted)).toBeCloseTo(Math.min(1, base.baseZone * 1.2), 5);
    // 默认系数 1.0 与无加成一致
    expect(tensionZoneWidth(0, base)).toBeCloseTo(
      tensionZoneWidth(0, tensionConfigFor('common', false, 1)),
      5,
    );
  });

  it('绿区中心正弦摆动：起点居中，振幅 0.26，1/4 周期到峰值、3/4 周期到谷值', () => {
    const cfg = tensionConfigFor('common');
    expect(tensionZoneCenter(0, cfg)).toBeCloseTo(0.5, 5);
    expect(tensionZoneCenter(cfg.periodMs / 4, cfg)).toBeCloseTo(0.5 + 0.26, 5);
    expect(tensionZoneCenter((cfg.periodMs * 3) / 4, cfg)).toBeCloseTo(0.5 - 0.26, 5);
  });

  it('指针在区内进度按 1 倍速增长，区外按 1.25 倍速倒退', () => {
    const cfg = tensionConfigFor('common');
    const inZone = tensionStep(createTension(), 0.5, 100, cfg);
    expect(inZone.progress).toBeCloseTo(0.35 + 100 / cfg.durationMs, 5);
    const outZone = tensionStep(createTension(), 0, 100, cfg);
    expect(outZone.progress).toBeCloseTo(0.35 - 100 / (cfg.durationMs * 1.25), 5);
  });

  it('进度满 1 判成功，归零判失败，到时未满也判失败', () => {
    const cfg = tensionConfigFor('common');
    const win = tensionStep({ progress: 0.99, elapsedMs: 0, status: 'running' }, 0.5, 100, cfg);
    expect(win.status).toBe('success');
    const lose = tensionStep({ progress: 0.01, elapsedMs: 0, status: 'running' }, 0, 100, cfg);
    expect(lose.status).toBe('failed');
    const timeout = tensionStep(
      { progress: 0.5, elapsedMs: cfg.durationMs - 1, status: 'running' },
      0.5,
      100,
      cfg,
    );
    expect(timeout.status).toBe('failed');
  });
});
