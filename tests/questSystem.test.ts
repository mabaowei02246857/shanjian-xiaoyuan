import { describe, expect, it } from 'vitest';

import { produceId, WILD_IDS } from '../src/data/items';
import { QUEST_TEMPLATES, questForDay } from '../src/data/quests';
import { fulfillQuest, takeSnapshot } from '../src/session';
import { cloneStore, collect, makeWorld } from './helpers';

const CORN = produceId('C04');
const BERRY = WILD_IDS.berry;

describe('A5 委托模板（questForDay 确定性轮换）', () => {
  it('同一天恒定，按天数取模轮换，不抽随机', () => {
    expect(questForDay(1).id).toBe(QUEST_TEMPLATES[0].id);
    expect(questForDay(2).id).toBe(QUEST_TEMPLATES[1].id);
    expect(questForDay(QUEST_TEMPLATES.length).id).toBe(QUEST_TEMPLATES.at(-1)!.id);
    // 绕一圈回到第一条
    expect(questForDay(QUEST_TEMPLATES.length + 1).id).toBe(QUEST_TEMPLATES[0].id);
  });

  it('每条委托都指向有效 NPC 与可交付收成，报酬为正', () => {
    for (const t of QUEST_TEMPLATES) {
      expect(['N01', 'N02', 'N03']).toContain(t.npcId);
      expect(t.qty).toBeGreaterThan(0);
      expect(t.rewardMoney).toBeGreaterThan(0);
      expect(t.rewardRelation).toBeGreaterThan(0);
    }
  });
});

describe('A5 委托交差编排（fulfillQuest）', () => {
  it('交差成功：扣物品、发报酬、加好感、标记完成并广播', () => {
    const { world, inventory, economy, bus } = makeWorld();
    const done = collect(bus, 'quest:fulfilled');
    inventory.add(CORN, 2);
    const moneyBefore = economy.money;
    const active = world.quest.active()!;
    expect(active.template.itemId).toBe(CORN);

    const r = fulfillQuest(world, world.quest.currentQuest()!.template.npcId);

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rewardMoney).toBe(active.template.rewardMoney);
      expect(r.rewardRelation).toBe(active.template.rewardRelation);
    }
    expect(inventory.countOf(CORN)).toBe(1);
    expect(economy.money).toBe(moneyBefore + active.template.rewardMoney);
    expect(world.quest.active()).toBeNull();
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ questId: active.template.id, npcId: active.template.npcId, qty: 1 });
  });

  it('交差必须找发布委托的邻居：找错人不扣物、不发钱、不消耗委托', () => {
    const { world, inventory, economy } = makeWorld();
    const active = world.quest.active()!;
    expect(active.template.npcId).toBe('N01');
    inventory.add(active.template.itemId, active.template.qty);
    const moneyBefore = economy.money;

    const wrong = fulfillQuest(world, 'N02');

    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.reason).toContain('陈伯');
    expect(inventory.countOf(active.template.itemId)).toBe(active.template.qty);
    expect(economy.money).toBe(moneyBefore);
    expect(world.quest.active()).not.toBeNull();
  });

  it('背包不足时拒绝：物品与钱都不变，委托仍待办', () => {
    const { world, inventory, economy, bus } = makeWorld();
    const done = collect(bus, 'quest:fulfilled');
    const moneyBefore = economy.money;

    const r = fulfillQuest(world, world.quest.currentQuest()!.template.npcId);

    expect(r.ok).toBe(false);
    expect(inventory.countOf(CORN)).toBe(0);
    expect(economy.money).toBe(moneyBefore);
    expect(world.quest.active()).not.toBeNull();
    expect(done).toHaveLength(0);
  });

  it('当日已交差后不可重复领奖', () => {
    const { world, inventory, economy } = makeWorld();
    inventory.add(CORN, 2);
    fulfillQuest(world, world.quest.currentQuest()!.template.npcId);
    const moneyBefore = economy.money;

    const again = fulfillQuest(world, world.quest.currentQuest()!.template.npcId);

    expect(again.ok).toBe(false);
    expect(economy.money).toBe(moneyBefore);
  });
});

describe('A5 委托跨日刷新', () => {
  it('未完成的委托换日判过期，并挂出当日新委托', () => {
    const { world, bus, time } = makeWorld();
    const expired = collect(bus, 'quest:expired');
    const posted = collect(bus, 'quest:posted');
    const firstId = world.quest.active()!.template.id;

    time.advanceDayManually();

    expect(expired).toHaveLength(1);
    expect(expired[0].questId).toBe(firstId);
    expect(posted).toHaveLength(1);
    expect(world.quest.active()!.template.id).not.toBe(firstId);
    const board = world.quest.board();
    expect(board).toHaveLength(2);
    expect(board[0].expired).toBe(false);
    expect(board[1]).toMatchObject({ day: 1, done: false, expired: true });
  });

  it('已完成的委托换日不再判过期，直接刷新下一条', () => {
    const { world, inventory, bus, time } = makeWorld();
    const expired = collect(bus, 'quest:expired');
    inventory.add(CORN, 1);
    fulfillQuest(world, world.quest.currentQuest()!.template.npcId);

    time.advanceDayManually();

    expect(expired).toHaveLength(0);
    expect(world.quest.active()).not.toBeNull();
    expect(world.quest.board()[1]).toMatchObject({ day: 1, done: true, expired: false });
  });
});

describe('A5 委托存档往返', () => {
  it('同天读档保留委托与完成标记', () => {
    const first = makeWorld();
    const snap = first.world.quest.toJSON();
    expect(snap).not.toBeNull();

    const second = makeWorld();
    second.world.quest.load(snap ?? undefined);

    expect(second.world.quest.currentQuest()!.template.id).toBe(snap!.templateId);
  });

  it('交差后的完成标记随存档恢复，不再可交', () => {
    const first = makeWorld();
    first.inventory.add(CORN, 1);
    fulfillQuest(first.world, first.world.quest.currentQuest()!.template.npcId);
    const snap = first.world.quest.toJSON();

    const second = makeWorld();
    second.world.quest.load(snap ?? undefined);

    expect(second.world.quest.active()).toBeNull();
  });

  it('过期历史经 SaveSystem 容错往返仍保留，旧委托继续置灰', () => {
    const first = makeWorld();
    first.time.advanceDayManually(); // 第 1 天未交，换日后进入过期历史
    first.save.save(takeSnapshot(first.world));

    const second = makeWorld();
    cloneStore(first.store, second.store);
    const restored = second.save.load();
    expect(restored?.quest?.history).toHaveLength(2);
    // 实际读档时 time 已恢复为存档日期，这里显式传入同一天，避免测试世界的时钟仍是第 1 天
    second.quest.load(restored?.quest, restored?.day);

    expect(second.quest.currentQuest()!.day).toBe(2);
    expect(second.quest.board()[1]).toMatchObject({ day: 1, done: false, expired: true });
  });

  it('存档日期与当天不一致时按当天重新挂出，旧委托不带进今天', () => {
    const second = makeWorld();
    second.world.quest.load({ templateId: 'q-corn', day: 99, done: false }, 1);

    expect(second.world.quest.currentQuest()!.day).toBe(1);
    expect(second.world.quest.active()).not.toBeNull();
  });

  it('重开一局按当天重新挂出委托', () => {
    const { world, inventory } = makeWorld();
    inventory.add(CORN, 1);
    fulfillQuest(world, world.quest.currentQuest()!.template.npcId);
    world.quest.reset();

    expect(world.quest.active()).not.toBeNull();
    expect(world.quest.currentQuest()!.template.id).toBe(questForDay(1).id);
  });

  it('野果委托（小满）也能正常交差', () => {
    // 第 3 天是山果委托：直接挂到第 3 天验证另一类物品路径
    const { world, inventory } = makeWorld();
    world.quest.reset(3);
    expect(world.quest.active()!.template.itemId).toBe(BERRY);
    inventory.add(BERRY, 1);

    const r = fulfillQuest(world, world.quest.currentQuest()!.template.npcId);
    expect(r.ok).toBe(true);
  });
});
