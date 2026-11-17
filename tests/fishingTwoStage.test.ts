import { describe, expect, it } from 'vitest';

import {
  FISHES,
  RARITY_WEIGHT,
  fishCandidates,
} from '../src/data/fish';
import {
  biteDelayMs,
  castAttractsFish,
  castQuality,
  createTension,
  pickFish,
  tensionConfigFor,
  tensionStep,
  tensionZoneCenter,
  tensionZoneWidth,
} from '../src/systems/fishingSystem';

describe('钓鱼两段式：第一段抛准', () => {
  it('落点距离分三档，门槛归入更优一档', () => {
    expect(castQuality(0)).toBe('perfect');
    expect(castQuality(12)).toBe('perfect');
    expect(castQuality(12.01)).toBe('good');
    expect(castQuality(26)).toBe('good');
    expect(castQuality(26.01)).toBe('poor');
  });

  it('只有完美/良好会吸引鱼 —— 命中不再由隐藏概率决定', () => {
    expect(castAttractsFish('perfect')).toBe(true);
    expect(castAttractsFish('good')).toBe(true);
    expect(castAttractsFish('poor')).toBe(false);
  });

  it('完美圈咬钩更快，落空不产生等待', () => {
    expect(biteDelayMs('perfect')).toBeLessThan(biteDelayMs('good'));
    expect(biteDelayMs('poor')).toBe(0);
  });
});

describe('钓鱼两段式：第二段张力', () => {
  const cfg = tensionConfigFor('common');

  it('张力时长落在 3–8 秒', () => {
    for (const rarity of ['common', 'uncommon', 'rare'] as const) {
      const c = tensionConfigFor(rarity);
      expect(c.durationMs).toBeGreaterThanOrEqual(3000);
      expect(c.durationMs).toBeLessThanOrEqual(8000);
    }
  });

  it('绿区随时间收窄，辅助模式更宽', () => {
    expect(tensionZoneWidth(0, cfg)).toBeCloseTo(cfg.baseZone, 5);
    expect(tensionZoneWidth(cfg.durationMs, cfg)).toBeCloseTo(cfg.minZone, 5);
    expect(tensionZoneWidth(0, tensionConfigFor('common', true))).toBeGreaterThan(cfg.baseZone);
  });

  it('相同输入序列得到相同结果 —— 可预测性是验收项', () => {
    const run = () => {
      let s = createTension();
      const pointers = [0.5, 0.55, 0.6, 0.4, 0.5, 0.5];
      for (const p of pointers) s = tensionStep(s, p, 200, cfg);
      return s;
    };
    expect(run()).toEqual(run());
  });

  it('指针稳稳停在绿区 → 必然收线成功，不随机脱钩', () => {
    let s = createTension();
    for (let t = 0; t < 40 && s.status === 'running'; t += 1) {
      const center = tensionZoneCenter(s.elapsedMs, cfg);
      s = tensionStep(s, center, 200, cfg);
    }
    expect(s.status).toBe('success');
    expect(s.progress).toBe(1);
  });

  it('全程脱离绿区 → 必然失败', () => {
    let s = createTension();
    for (let t = 0; t < 40 && s.status === 'running'; t += 1) {
      const center = tensionZoneCenter(s.elapsedMs, cfg);
      const away = center > 0.5 ? 0 : 1;
      s = tensionStep(s, away, 200, cfg);
    }
    expect(s.status).toBe('failed');
    expect(s.progress).toBe(0);
  });

  it('辅助模式的绿区更难脱离（同样偏离量下进度损失更小）', () => {
    const normal = tensionStep(createTension(), 0.9, 200, tensionConfigFor('common'));
    const assist = tensionStep(createTension(), 0.9, 200, tensionConfigFor('common', true));
    expect(assist.progress).toBeGreaterThanOrEqual(normal.progress);
  });

  it('结束状态不可再推进（成功/失败都是终态）', () => {
    const done = { progress: 1, elapsedMs: 8000, status: 'success' as const };
    expect(tensionStep(done, 0, 200, cfg)).toEqual(done);
  });
});

describe('鱼种池：稀有度只影响权重', () => {
  it('八种鱼都有 id / 名称 / 稀有度 / 水域', () => {
    expect(FISHES).toHaveLength(8);
    for (const fish of FISHES) {
      expect(fish.id).toMatch(/^F\d{2}$/);
      expect(fish.name.length).toBeGreaterThan(0);
      expect(fish.zones.length).toBeGreaterThan(0);
    }
  });

  it('按水域 + 天气 + 节气筛选候选', () => {
    const deepSunnyQiufen = fishCandidates('deep', 'sunny', 'qiufen');
    expect(deepSunnyQiufen.some((f) => f.id === 'F06')).toBe(false); // 鲈鱼限定雨天/阴天
    expect(deepSunnyQiufen.some((f) => f.id === 'F07')).toBe(true); // 鳜鱼白露/秋分
    const deepRainQiufen = fishCandidates('deep', 'rain', 'qiufen');
    expect(deepRainQiufen.some((f) => f.id === 'F06')).toBe(true);
  });

  it('浅水在非夏季节气没有河虾，夏至有', () => {
    expect(fishCandidates('shallow', 'sunny', 'mangzhong').some((f) => f.id === 'F08')).toBe(false);
    expect(fishCandidates('shallow', 'sunny', 'xiazhi').some((f) => f.id === 'F08')).toBe(true);
  });

  it('抽取权重：rng=0 取第一条，稀有度权重可计算', () => {
    const cands = fishCandidates('deep', 'rain', 'qiufen');
    expect(pickFish(cands, () => 0)).toBe(cands[0]);
    const weights = cands.map((f) => RARITY_WEIGHT[f.rarity]);
    expect(Math.min(...weights)).toBe(1);
    expect(Math.max(...weights)).toBe(6);
  });

  it('空候选返回 undefined（水域无鱼时不崩溃）', () => {
    expect(pickFish([], () => 0)).toBeUndefined();
  });
});
