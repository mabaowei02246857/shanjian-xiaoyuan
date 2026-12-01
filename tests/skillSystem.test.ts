import { describe, expect, it } from 'vitest';

import { EventBus } from '../src/bus';
import {
  FORAGING_HITS_SAVED_BY_LEVEL,
  foragingHitsSaved,
  LEVEL_THRESHOLDS,
  levelForXp,
  MAX_SKILL_LEVEL,
  passiveFactor,
  SKILL_IDS,
  SKILL_LABEL,
  WILT_TOLERANCE_BY_LEVEL,
  wiltToleranceDays,
  xpToNext,
} from '../src/data/skills';
import { SkillSystem } from '../src/systems/skillSystem';
import { makeWorld } from './helpers';

/**
 * 技能系统（B5）。
 *
 * 四条线经验只来自有成本 / 有产出的动作：耕种（播种/收获）、觅食（采集/伐木/收蛋/清杂物）、
 * 钓鱼（收竿/鱼池）、社交（送礼/委托）。加工坊与纯交谈不计经验，防止零成本刷等级。
 */

describe('技能纯函数', () => {
  it('阈值表下标即等级，满级下标与常量一致', () => {
    expect(LEVEL_THRESHOLDS[0]).toBe(0);
    expect(MAX_SKILL_LEVEL).toBe(LEVEL_THRESHOLDS.length - 1);
  });

  it('levelForXp 按累计经验落档，非法/负值回退 0 级', () => {
    expect(levelForXp(0)).toBe(0);
    expect(levelForXp(9)).toBe(0);
    expect(levelForXp(10)).toBe(1);
    expect(levelForXp(24)).toBe(1);
    expect(levelForXp(25)).toBe(2);
    expect(levelForXp(Infinity)).toBe(0);
    expect(levelForXp(-3)).toBe(0);
    expect(levelForXp(NaN)).toBe(0);
  });

  it('xpToNext 满级返回 0，其余返回距下一级差值', () => {
    expect(xpToNext(0, 0)).toBe(LEVEL_THRESHOLDS[1]);
    expect(xpToNext(1, 10)).toBe(LEVEL_THRESHOLDS[2] - 10);
    expect(xpToNext(MAX_SKILL_LEVEL, 999)).toBe(0);
  });
});

const PLANT = { cropId: 'C01', x: 0, y: 0, day: 1, seasonFit: true };
const HARVEST = { cropId: 'C01', yield: 1, day: 1, quality: 'normal' as const };

describe('技能经验累计', () => {
  it('开局四条线均为 0 经验 0 级', () => {
    const w = makeWorld();
    for (const id of SKILL_IDS) {
      expect(w.skill.xpOf(id)).toBe(0);
      expect(w.skill.levelOf(id)).toBe(0);
    }
  });

  it('耕种：播种 +2、收获 +4', () => {
    const w = makeWorld();
    w.bus.emit('crop:planted', PLANT);
    w.bus.emit('crop:planted', PLANT);
    expect(w.skill.xpOf('farming')).toBe(4);
    w.bus.emit('crop:harvested', HARVEST);
    expect(w.skill.xpOf('farming')).toBe(8);
  });

  it('觅食：野外采集/收蛋/伐木 +2，清杂物 +1', () => {
    const w = makeWorld();
    for (const kind of ['orchard', 'coop', 'woods', 'grove'] as const) {
      w.bus.emit('facility:used', { facilityId: kind, kind, used: 1, day: 1 });
    }
    expect(w.skill.xpOf('foraging')).toBe(8);
    w.bus.emit('debris:cleared', { x: 0, y: 0, kind: 'weed' });
    expect(w.skill.xpOf('foraging')).toBe(9);
  });

  it('钓鱼：鱼池捞鱼 +2，收竿有获 +4', () => {
    const w = makeWorld();
    w.bus.emit('facility:used', { facilityId: 'dock', kind: 'dock', used: 1, day: 1 });
    expect(w.skill.xpOf('fishing')).toBe(2);
    w.bus.emit('fishing:reel', {});
    expect(w.skill.xpOf('fishing')).toBe(6);
  });

  it('社交：送礼 +2、完成委托 +5', () => {
    const w = makeWorld();
    w.bus.emit('npc:gifted', { npcId: 'n1', itemId: 'x', taste: 'liked', gain: 2, baseGain: 2, leveledUp: false });
    expect(w.skill.xpOf('social')).toBe(2);
    w.bus.emit('quest:fulfilled', { questId: 'q1', npcId: 'n1', itemId: 'x', qty: 1, rewardMoney: 10, rewardRelation: 3, leveledUp: false });
    expect(w.skill.xpOf('social')).toBe(7);
  });

  it('护栏：加工坊不计经验，纯交谈不给社交经验', () => {
    const w = makeWorld();
    w.bus.emit('facility:used', { facilityId: 'workshop', kind: 'workshop', used: 1, day: 1 });
    w.bus.emit('npc:interact', { npcId: 'n1' });
    expect(w.skill.xpOf('foraging')).toBe(0);
    expect(w.skill.xpOf('fishing')).toBe(0);
    expect(w.skill.xpOf('social')).toBe(0);
  });
});

describe('技能升级广播', () => {
  it('跨档时广播 skill:leveledUp，载荷带前后等级与当前经验', () => {
    const bus = new EventBus();
    const skill = new SkillSystem(bus);
    const events: Array<{ skill: string; from: number; to: number; level: number; xp: number }> = [];
    bus.on('skill:leveledUp', (p) => events.push(p));

    // 耕种播种每次 +2，5 次 = 10 经验，跨过 10 的阈值升到 1 级
    for (let i = 0; i < 5; i += 1) bus.emit('crop:planted', PLANT);

    expect(skill.levelOf('farming')).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ skill: 'farming', from: 0, to: 1, level: 1, xp: 10 });
  });

  it('逐次累计跨过多个阈值时，每跨一档广播一次升级', () => {
    const bus = new EventBus();
    const skill = new SkillSystem(bus);
    const levels: number[] = [];
    bus.on('skill:leveledUp', (p) => { levels.push(p.to); });
    // 收获每次 +4，13 次 = 52 经验，依次跨过 10 / 25 / 45 三档到 3 级
    for (let i = 0; i < 13; i += 1) bus.emit('crop:harvested', HARVEST);
    expect(skill.levelOf('farming')).toBe(3);
    expect(levels).toEqual([1, 2, 3]);
  });
});

describe('技能存档往返', () => {
  it('toJSON 输出四条线经验，load 恢复且不重复弹升级', () => {
    const w = makeWorld();
    for (let i = 0; i < 5; i += 1) w.bus.emit('crop:planted', PLANT);
    const saved = w.skill.toJSON();
    expect(saved.farming).toBe(10);

    const fresh = makeWorld();
    let announced = 0;
    fresh.bus.on('skill:leveledUp', () => { announced += 1; });
    fresh.skill.load(saved);

    expect(fresh.skill.xpOf('farming')).toBe(10);
    expect(fresh.skill.levelOf('farming')).toBe(1);
    expect(announced).toBe(0);
  });

  it('load 容错：非法/负值/缺项回退 0，不认识的键丢弃', () => {
    const bus = new EventBus();
    const skill = new SkillSystem(bus);
    skill.load({ farming: -5, foraging: NaN, fishing: 'x' as unknown as number, social: 30, rogue: 99 });
    expect(skill.xpOf('farming')).toBe(0);
    expect(skill.xpOf('foraging')).toBe(0);
    expect(skill.xpOf('fishing')).toBe(0);
    expect(skill.xpOf('social')).toBe(30);
    expect(skill.levelOf('social')).toBe(2);
  });

  it('clear 清空全部经验', () => {
    const w = makeWorld();
    w.bus.emit('fishing:reel', {});
    w.skill.clear();
    expect(w.skill.xpOf('fishing')).toBe(0);
  });
});

describe('技能进度快照', () => {
  it('progress 按稳定顺序返回标签、等级、距下一级与满级标记', () => {
    const w = makeWorld();
    const progress = w.skill.progress();
    expect(progress.map((p) => p.skill)).toEqual([...SKILL_IDS]);
    for (const p of progress) {
      expect(p.label).toBe(SKILL_LABEL[p.skill]);
      expect(p.level).toBe(0);
      expect(p.maxed).toBe(false);
    }
  });
});

describe('技能被动加成（完备化②）', () => {
  it('0 级一律基准 1.0；fishing / social 随等级小幅上调，farming / foraging 倍率表保留 1.0（提效走独立宽容/减次表）', () => {
    expect(passiveFactor('fishing', 0)).toBe(1);
    expect(passiveFactor('foraging', 0)).toBe(1);
    expect(passiveFactor('farming', 0)).toBe(1);
    expect(passiveFactor('social', 0)).toBe(1);

    expect([1, 1.05, 1.1, 1.15, 1.2].map((_, lv) => passiveFactor('fishing', lv))).toEqual([
      1, 1.05, 1.1, 1.15, 1.2,
    ]);
    expect([1, 1, 1.1, 1.15, 1.2].map((_, lv) => passiveFactor('social', lv))).toEqual([
      1, 1, 1.1, 1.15, 1.2,
    ]);
    for (const lv of [0, 1, 2, 3, 4]) {
      expect(passiveFactor('farming', lv)).toBe(1);
      expect(passiveFactor('foraging', lv)).toBe(1);
    }
  });

  it('等级越界按 0 / 满级钳制，不抛错', () => {
    expect(passiveFactor('social', -3)).toBe(passiveFactor('social', 0));
    expect(passiveFactor('fishing', 99)).toBe(passiveFactor('fishing', MAX_SKILL_LEVEL));
  });
});

describe('耕种枯萎宽容 / 觅食敲击容错（2026-11-30）', () => {
  it('宽容天数与减次按档位表递增：0/1 级无加成，2/3 级 +1，满级 +2', () => {
    expect(WILT_TOLERANCE_BY_LEVEL).toEqual([0, 0, 1, 1, 2]);
    expect(FORAGING_HITS_SAVED_BY_LEVEL).toEqual([0, 0, 1, 1, 2]);

    for (const lv of [0, 1, 2, 3, 4]) {
      expect(wiltToleranceDays(lv)).toBe(WILT_TOLERANCE_BY_LEVEL[lv]);
      expect(foragingHitsSaved(lv)).toBe(FORAGING_HITS_SAVED_BY_LEVEL[lv]);
    }
  });

  it('等级越界钳制到 0 级 / 满级，不抛错', () => {
    expect(wiltToleranceDays(-3)).toBe(wiltToleranceDays(0));
    expect(wiltToleranceDays(99)).toBe(wiltToleranceDays(MAX_SKILL_LEVEL));
    expect(foragingHitsSaved(-3)).toBe(foragingHitsSaved(0));
    expect(foragingHitsSaved(99)).toBe(foragingHitsSaved(MAX_SKILL_LEVEL));
  });

  it('宽容天数 / 减次均为非负整数，且不改变产出份数（纯容错口径）', () => {
    for (const lv of [0, 1, 2, 3, 4]) {
      expect(Number.isInteger(wiltToleranceDays(lv))).toBe(true);
      expect(Number.isInteger(foragingHitsSaved(lv))).toBe(true);
      expect(wiltToleranceDays(lv)).toBeGreaterThanOrEqual(0);
      expect(foragingHitsSaved(lv)).toBeGreaterThanOrEqual(0);
    }
  });
});
