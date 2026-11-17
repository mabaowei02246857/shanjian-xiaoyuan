import { describe, expect, it } from 'vitest';

import { SAVE_KEY, SAVE_VERSION } from '../src/systems/saveSystem';
import type { StorySave } from '../src/systems/storySystem';
import type { NpcMemorySave } from '../src/systems/npcMemorySystem';
import type { FishJournalSave } from '../src/systems/fishJournalSystem';
import type { FestivalStateSave } from '../src/systems/festivalStateSystem';
import { collect, makeWorld } from './helpers';

/**
 * v2 改造：五个新状态纯逻辑骨架单测。
 *
 * 覆盖：默认出厂值、幂等登记、上限裁剪、事件广播、序列化往返、脏数据容错、
 * v3 → v4 存档迁移占位。本批不接场景表现层，全部在 Node 下运行。
 */

describe('StorySystem（剧情篇章 / 节点 / 事件）', () => {
  it('出厂为开局首幕，节点与事件均为空', () => {
    const w = makeWorld();
    expect(w.story.currentAct()).toBe('act-1');
    expect(w.story.completedNodes()).toEqual([]);
    expect(w.story.triggeredEvents()).toEqual([]);
  });

  it('完成节点幂等：首次登记成功，重复调用返回 false', () => {
    const w = makeWorld();
    expect(w.story.completeNode('node-a')).toBe(true);
    expect(w.story.completeNode('node-a')).toBe(false);
    expect(w.story.completedNodes()).toEqual(['node-a']);
  });

  it('触发一次性事件幂等：首次广播，重复不重复广播、不重复登记', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'story:eventTriggered');
    expect(w.story.triggerEvent('evt-1', 3)).toBe(true);
    expect(w.story.triggerEvent('evt-1', 3)).toBe(false);
    expect(w.story.triggeredEvents()).toEqual(['evt-1']);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ eventId: 'evt-1', day: 3 });
  });

  it('切换合法篇章广播 actChanged；非法编号与同幕重复被忽略', () => {
    const w = makeWorld();
    const acts = collect(w.bus, 'story:actChanged');
    expect(w.story.setAct('act-2')).toBe(true);
    expect(w.story.setAct('act-2')).toBe(false);
    expect(w.story.setAct('nope')).toBe(false);
    expect(w.story.currentAct()).toBe('act-2');
    expect(acts).toEqual([{ from: 'act-1', to: 'act-2' }]);
  });

  it('序列化 → 读档往返一致；非法篇章回退首幕，脏列表项被过滤', () => {
    const w = makeWorld();
    w.story.completeNode('node-a');
    w.story.triggerEvent('evt-1', 2);
    w.story.setAct('act-3');

    const snap = w.story.toJSON();
    const revived = makeWorld().story;
    revived.load(snap);
    expect(revived.currentAct()).toBe('act-3');
    expect(revived.completedNodes()).toEqual(['node-a']);
    expect(revived.triggeredEvents()).toEqual(['evt-1']);

    revived.load({ act: 'ghost', nodes: ['ok', 1, null], events: [true, 'e-x'] } as StorySave);
    expect(revived.currentAct()).toBe('act-1');
    expect(revived.completedNodes()).toEqual(['ok']);
    expect(revived.triggeredEvents()).toEqual(['e-x']);
  });

  it('reset 回到首幕并清空节点与事件', () => {
    const w = makeWorld();
    w.story.completeNode('node-a');
    w.story.triggerEvent('evt-1', 1);
    w.story.setAct('act-4');
    w.story.reset();
    expect(w.story.currentAct()).toBe('act-1');
    expect(w.story.completedNodes()).toEqual([]);
    expect(w.story.triggeredEvents()).toEqual([]);
  });
});

describe('NpcScheduleSystem（日程解析，纯派生）', () => {
  it('按上下文解析位置（陈伯中午在村口、清晨在家）；未登记 NPC 返回 null', () => {
    const w = makeWorld();
    const noon = { day: 1, weather: 'sunny', act: 'act-1', progress: 0.5 } as const;
    expect(w.npcSchedule.locationOf('N01', noon)).toBe('village');
    expect(w.npcSchedule.locationOf('N01', { ...noon, progress: 0.1 })).toBe('n1');
    expect(w.npcSchedule.locationOf('N99', noon)).toBeNull();
  });

  it('派生状态不持久化：toJSON 为 undefined，load/reset 不抛错', () => {
    const w = makeWorld();
    expect(w.npcSchedule.toJSON()).toBeUndefined();
    expect(() => w.npcSchedule.load()).not.toThrow();
    expect(() => w.npcSchedule.reset()).not.toThrow();
  });
});

describe('NpcMemorySystem（NPC 最近记忆）', () => {
  it('记录一条记忆并广播；不同 NPC 互不干扰', () => {
    const w = makeWorld();
    const added = collect(w.bus, 'npc:memoryAdded');
    w.npcMemory.record('N01', { kind: 'gift', ref: 'C01', day: 1, text: '送了白菜' });
    w.npcMemory.record('N02', { kind: 'quest', day: 2, text: '交了委托' });
    expect(w.npcMemory.memoriesOf('N01')).toHaveLength(1);
    expect(w.npcMemory.memoriesOf('N02')).toHaveLength(1);
    expect(added).toHaveLength(2);
  });

  it('超出上限裁掉最旧的，只留最近 3 条', () => {
    const w = makeWorld();
    for (let i = 1; i <= 5; i += 1) {
      w.npcMemory.record('N01', { kind: 'behavior', day: i, text: `第 ${i} 次` });
    }
    const list = w.npcMemory.memoriesOf('N01');
    expect(list).toHaveLength(3);
    expect(list.map((e) => e.text)).toEqual(['第 3 次', '第 4 次', '第 5 次']);
  });

  it('序列化 → 读档往返一致；非法条目被丢弃', () => {
    const w = makeWorld();
    w.npcMemory.record('N01', { kind: 'gift', ref: 'C02', day: 3, text: '送了萝卜' });
    const snap = w.npcMemory.toJSON();

    const revived = makeWorld().npcMemory;
    revived.load(snap);
    expect(revived.memoriesOf('N01')).toEqual([
      { kind: 'gift', ref: 'C02', day: 3, text: '送了萝卜' },
    ]);

    revived.load({
      N01: [
        { kind: 'gift', day: 2, text: '合法' },
        { kind: 'ghost', day: 2, text: '类别非法' },
        { kind: 'gift', day: NaN, text: '日期非法' },
        { kind: 'gift', text: '缺日期' },
      ],
    } as NpcMemorySave);
    expect(revived.memoriesOf('N01')).toEqual([{ kind: 'gift', ref: undefined, day: 2, text: '合法' }]);
  });

  it('reset 清空全部记忆', () => {
    const w = makeWorld();
    w.npcMemory.record('N01', { kind: 'event', day: 1, text: '一起过节' });
    w.npcMemory.reset();
    expect(w.npcMemory.memoriesOf('N01')).toEqual([]);
  });
});

describe('FishJournalSystem（鱼图鉴）', () => {
  it('首次发现广播 fish:discovered；重复发现不再广播', () => {
    const w = makeWorld();
    const found = collect(w.bus, 'fish:discovered');
    expect(w.fishJournal.recordCatch('F01', 12).discovered).toBe(true);
    expect(w.fishJournal.recordCatch('F01', 20).discovered).toBe(false);
    expect(found).toEqual([{ fishId: 'F01' }]);
  });

  it('尺寸取历史最大值', () => {
    const w = makeWorld();
    w.fishJournal.recordCatch('F01', 8);
    w.fishJournal.recordCatch('F01', 15);
    w.fishJournal.recordCatch('F01', 6);
    expect(w.fishJournal.sizeOf('F01')).toBe(15);
    expect(w.fishJournal.has('F01')).toBe(true);
  });

  it('序列化 → 读档往返一致；脏尺寸被过滤', () => {
    const w = makeWorld();
    w.fishJournal.recordCatch('F01', 12);
    w.fishJournal.recordCatch('F02', 5);
    const snap = w.fishJournal.toJSON();

    const revived = makeWorld().fishJournal;
    revived.load(snap);
    expect(revived.discoveredIds().sort()).toEqual(['F01', 'F02']);
    expect(revived.sizeOf('F01')).toBe(12);

    revived.load({ discovered: ['F03', 2, null], sizes: { F03: 9, F04: -3, F05: 'x' } } as unknown as FishJournalSave);
    expect(revived.discoveredIds()).toEqual(['F03']);
    expect(revived.sizeOf('F03')).toBe(9);
    expect(revived.sizeOf('F04')).toBeNull();
  });

  it('reset 清空图鉴与尺寸', () => {
    const w = makeWorld();
    w.fishJournal.recordCatch('F01', 10);
    w.fishJournal.reset();
    expect(w.fishJournal.discoveredIds()).toEqual([]);
    expect(w.fishJournal.sizeOf('F01')).toBeNull();
  });
});

describe('FestivalStateSystem（节气活动 / 宴席状态）', () => {
  it('活动标记幂等；邀请村民幂等并广播', () => {
    const w = makeWorld();
    const invited = collect(w.bus, 'festival:invited');
    expect(w.festivalState.markEvent('evt-mangzhong')).toBe(true);
    expect(w.festivalState.markEvent('evt-mangzhong')).toBe(false);
    expect(w.festivalState.invite('N01')).toBe(true);
    expect(w.festivalState.invite('N01')).toBe(false);
    expect(w.festivalState.completedEvents()).toEqual(['evt-mangzhong']);
    expect(w.festivalState.invitedNpcs()).toEqual(['N01']);
    expect(invited).toEqual([{ npcId: 'N01' }]);
  });

  it('提交菜品累加份数，非正整数份忽略；提交与结果各自广播', () => {
    const w = makeWorld();
    const dishes = collect(w.bus, 'festival:dishSubmitted');
    const result = collect(w.bus, 'festival:result');
    w.festivalState.submitDish('C01', 2);
    w.festivalState.submitDish('C01', 3);
    w.festivalState.submitDish('C02', 0);
    expect(w.festivalState.submittedDishes()).toEqual({ C01: 5 });
    expect(dishes).toEqual([
      { itemId: 'C01', qty: 2 },
      { itemId: 'C01', qty: 3 },
    ]);
    w.festivalState.setResult('good');
    expect(w.festivalState.currentResult()).toBe('good');
    expect(result).toEqual([{ result: 'good' }]);
  });

  it('序列化 → 读档往返一致；脏菜品份数与结果被过滤', () => {
    const w = makeWorld();
    w.festivalState.markEvent('evt-1');
    w.festivalState.invite('N02');
    w.festivalState.submitDish('C03', 4);
    w.festivalState.setResult('normal');
    const snap = w.festivalState.toJSON();

    const revived = makeWorld().festivalState;
    revived.load(snap);
    expect(revived.completedEvents()).toEqual(['evt-1']);
    expect(revived.invitedNpcs()).toEqual(['N02']);
    expect(revived.submittedDishes()).toEqual({ C03: 4 });
    expect(revived.currentResult()).toBe('normal');

    revived.load({
      events: ['e1', 5],
      invited: ['N03', false],
      dishes: { C01: 2, C02: -1, C03: 'x' },
      result: 7,
    } as unknown as FestivalStateSave);
    expect(revived.completedEvents()).toEqual(['e1']);
    expect(revived.invitedNpcs()).toEqual(['N03']);
    expect(revived.submittedDishes()).toEqual({ C01: 2 });
    expect(revived.currentResult()).toBeNull();
  });

  it('reset 清空活动、邀请、菜品与结果', () => {
    const w = makeWorld();
    w.festivalState.invite('N01');
    w.festivalState.submitDish('C01', 1);
    w.festivalState.setResult('good');
    w.festivalState.reset();
    expect(w.festivalState.invitedNpcs()).toEqual([]);
    expect(w.festivalState.submittedDishes()).toEqual({});
    expect(w.festivalState.currentResult()).toBeNull();
  });
});

describe('存档迁移占位（v3 → v4）', () => {
  const COLS = 20;
  const ROWS = 13;

  /** 写一份指定版本的基础存档到当前激活槽 */
  function seedSave(version: number, extra: Record<string, unknown> = {}) {
    const w = makeWorld();
    w.save.createSlot('迁移测试');
    const slotKey = `${SAVE_KEY}.${w.save.activeSlot}`;
    const base = {
      version,
      savedAt: 0,
      day: 1,
      money: 0,
      inventory: {},
      relations: {},
      farm: { cols: COLS, rows: ROWS, plots: new Array(COLS * ROWS).fill(null) },
      ...extra,
    };
    w.store.set(slotKey, JSON.stringify(base));
    return w;
  }

  it('v3 旧档迁移后可读，版本抬到 v4，新片段缺省为 undefined', () => {
    const w = seedSave(3);
    const data = w.save.load();
    expect(data).not.toBeNull();
    expect(data!.version).toBe(SAVE_VERSION);
    expect(data!.story).toBeUndefined();
    expect(data!.memories).toBeUndefined();
    expect(data!.fishJournal).toBeUndefined();
    expect(data!.festival).toBeUndefined();
  });

  it('v4 档原样通过校验', () => {
    const w = seedSave(4);
    expect(w.save.load()?.version).toBe(SAVE_VERSION);
  });

  it('未知版本（0 / 5）判为损坏，返回 null', () => {
    for (const v of [0, 5]) {
      const w = seedSave(v);
      expect(w.save.load()).toBeNull();
    }
  });

  it('新片段里的脏字段被 normalize 过滤，合法字段保留', () => {
    const w = seedSave(4, {
      story: { act: 'act-2', nodes: ['n1', 9], events: ['e1'] },
      fishJournal: { discovered: ['F01', null], sizes: { F01: 12, F02: -2 } },
    });
    const data = w.save.load();
    expect(data?.story).toEqual({ act: 'act-2', nodes: ['n1'], events: ['e1'] });
    expect(data?.fishJournal).toEqual({ discovered: ['F01'], sizes: { F01: 12 } });
  });
});
