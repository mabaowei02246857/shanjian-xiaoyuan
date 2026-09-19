import { describe, expect, it } from 'vitest';

import { makeWorld } from './helpers';

/**
 * 自动计时（H3 的时间流速自变量）。
 *
 * 时间系统的 tick() 是「现实流逝时间 → 是否进入下一天」的纯判定，
 * 不依赖浏览器定时器，因此可以在 Node 下用假时间精确单测。
 * 这些用例验证的是 H3 的核心机制：流速可调、可自动推进、手动推进与自动计时并存。
 */

const MIN = 60_000;

describe('自动计时', () => {
  it('默认流速 12 分钟：累计满一个游戏日自动推进', () => {
    const w = makeWorld();
    expect(w.time.currentDay).toBe(1);

    w.time.tick(12 * MIN - 1);
    expect(w.time.currentDay, '差 1ms 还不该推进').toBe(1);

    w.time.tick(1);
    expect(w.time.currentDay, '满 12 分钟推进到第 2 日').toBe(2);
  });

  it('流速切换到 6 分钟：累计基准减半', () => {
    const w = makeWorld();
    w.time.setSpeed(6);

    w.time.tick(6 * MIN - 1);
    expect(w.time.currentDay).toBe(1);
    w.time.tick(1);
    expect(w.time.currentDay).toBe(2);
  });

  it('流速切换到 24 分钟：累计基准翻倍', () => {
    const w = makeWorld();
    w.time.setSpeed(24);

    w.time.tick(24 * MIN - 1);
    expect(w.time.currentDay).toBe(1);
    w.time.tick(1);
    expect(w.time.currentDay).toBe(2);
  });

  it('一次 tick 跨多个游戏日时逐日推进，且不越过终局', () => {
    const w = makeWorld();
    w.time.setSpeed(6);

    // 一次喂进 3 个游戏日的量
    w.time.tick(3 * 6 * MIN);
    expect(w.time.currentDay).toBe(4);
  });

  it('手动推进会重置当天已累计的现实时间（不「连续跳两天」）', () => {
    const w = makeWorld();
    w.time.setSpeed(12);

    // 已经过了 11 分钟，差 1 分钟自动推进；此时玩家手动点「下一天」
    w.time.tick(11 * MIN);
    w.time.advanceDayManually();
    expect(w.time.currentDay).toBe(2);

    // 手动推进后累计应归零：再喂 11 分钟也不该进入第 3 日
    w.time.tick(11 * MIN);
    expect(w.time.currentDay, '手动推进后重新累计，11 分钟不够推进').toBe(2);
    w.time.tick(1 * MIN);
    expect(w.time.currentDay).toBe(3);
  });

  it('到终局（第 40 日）后 tick 不再推进', () => {
    const w = makeWorld();
    w.time.setDay(40);
    w.time.setSpeed(6);

    w.time.tick(60 * MIN);
    expect(w.time.currentDay).toBe(40);
  });

  it('dayProgress 随累计线性增长，且被夹在 [0,1]', () => {
    const w = makeWorld();
    w.time.setSpeed(12);

    expect(w.time.dayProgress).toBe(0);
    w.time.tick(6 * MIN);
    expect(w.time.dayProgress).toBeCloseTo(0.5, 5);
    w.time.tick(6 * MIN);
    expect(w.time.dayProgress).toBe(0); // 推进后归零
  });

  it('切换流速会广播 time:speedChanged（H3 实验记录的自变量信号）', () => {
    const w = makeWorld();
    const seen: number[] = [];
    w.bus.on('time:speedChanged', (p) => seen.push(p.speed));

    w.time.setSpeed(24);
    expect(seen).toEqual([24]);
  });
});
