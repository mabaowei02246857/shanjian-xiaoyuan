import { describe, expect, it } from 'vitest';

import { EventBus } from '../src/bus';
import {
  BAIT_ID,
  FISH_ID,
  MATERIAL_IDS,
  PROCESSED_IDS,
  WILD_IDS,
  collectionAllIds,
  collectionTotalOf,
  produceId,
  seedId,
} from '../src/data/items';
import { CollectionSystem } from '../src/systems/collectionSystem';
import { collect, makeWorld } from './helpers';

/**
 * 图鉴与成就系统（A7）。
 *
 * 收录口径：作物收成 / 鲜鱼 / 野外采集 / 加工品；种子、鱼饵、物资不收录。
 * 收集集合只增不减（卖出不影响图鉴）；累计收入口径 B = 正入账累计，开局资金与支出不计。
 */

const CROP = produceId('C01');
const SEED = seedId('C01');

function feedInventory(w: ReturnType<typeof makeWorld>, itemIds: string[]): void {
  w.bus.emit('inventory:changed', { slots: itemIds.map((itemId) => ({ itemId, count: 1 })) });
}

describe('图鉴收录分组', () => {
  it('开局为空图鉴、累计收入 0', () => {
    const w = makeWorld();
    expect(w.collection.collectedIds).toHaveLength(0);
    expect(w.collection.earned).toBe(0);
  });

  it('四类物品并入图鉴，种子/鱼饵/物资不收录', () => {
    const w = makeWorld();
    feedInventory(w, [
      CROP,
      FISH_ID,
      WILD_IDS.berry,
      WILD_IDS.preserve,
      PROCESSED_IDS.tofu,
      SEED,
      MATERIAL_IDS.fiber,
      BAIT_ID,
    ]);
    const ids = w.collection.collectedIds;
    expect(ids).toContain(CROP);
    expect(ids).toContain(FISH_ID);
    expect(ids).toContain(WILD_IDS.berry);
    expect(ids).toContain(WILD_IDS.preserve);
    expect(ids).toContain(PROCESSED_IDS.tofu);
    expect(ids).not.toContain(SEED);
    expect(ids).not.toContain(MATERIAL_IDS.fiber);
    expect(ids).not.toContain(BAIT_ID);
  });

  it('收集只增不减：后续快照不含已收录物品也不删除', () => {
    const w = makeWorld();
    feedInventory(w, [CROP, FISH_ID]);
    feedInventory(w, [SEED, MATERIAL_IDS.wood]);
    expect(w.collection.collectedIds).toContain(CROP);
    expect(w.collection.collectedIds).toContain(FISH_ID);
  });
});

describe('分组进度', () => {
  it('单组部分收集时 collected 计数、done 为 false', () => {
    const w = makeWorld();
    feedInventory(w, [CROP]);
    const p = w.collection.progress();
    expect(p.crop.collected).toBe(1);
    expect(p.crop.total).toBe(collectionTotalOf('crop').length);
    expect(p.crop.done).toBe(false);
  });

  it('鱼只有一种，入手即该组集齐', () => {
    const w = makeWorld();
    feedInventory(w, [FISH_ID]);
    expect(w.collection.progress().fish).toEqual({ collected: 1, total: 1, done: true });
  });
});

describe('收集类成就', () => {
  it('首次获得各类物品各触发一条解锁，重复获得不重复触发', () => {
    const w = makeWorld();
    const unlocked = collect(w.bus, 'achievement:unlocked');

    feedInventory(w, [CROP]);
    expect(unlocked.map((u) => u.achievementId)).toContain('first-crop');

    feedInventory(w, [FISH_ID]);
    expect(unlocked.map((u) => u.achievementId)).toContain('first-fish');

    feedInventory(w, [WILD_IDS.mushroom]);
    expect(unlocked.map((u) => u.achievementId)).toContain('first-forage');

    feedInventory(w, [PROCESSED_IDS.jam]);
    expect(unlocked.map((u) => u.achievementId)).toContain('first-processed');

    // 再喂一次同一批，不应产生新的解锁事件
    const before = unlocked.length;
    feedInventory(w, [CROP, FISH_ID, WILD_IDS.mushroom, PROCESSED_IDS.jam]);
    expect(unlocked).toHaveLength(before);
  });

  it('作物全部收录后解锁「作物图鉴集齐」', () => {
    const w = makeWorld();
    const unlocked = collect(w.bus, 'achievement:unlocked');
    feedInventory(w, collectionTotalOf('crop'));
    expect(unlocked.map((u) => u.achievementId)).toContain('crop-all');
    expect(w.collection.progress().crop.done).toBe(true);
  });

  it('全部收录后解锁「图鉴全收集」', () => {
    const w = makeWorld();
    const unlocked = collect(w.bus, 'achievement:unlocked');
    feedInventory(w, collectionAllIds());
    expect(unlocked.map((u) => u.achievementId)).toContain('collection-all');
  });
});

describe('累计收入成就（口径 B）', () => {
  it('正入账累加累计收入，负支出不计', () => {
    const w = makeWorld();
    w.bus.emit('money:changed', { money: 120, delta: 30 });
    w.bus.emit('money:changed', { money: 150, delta: 30 });
    w.bus.emit('money:changed', { money: 100, delta: -50 });
    expect(w.collection.earned).toBe(60);
  });

  it('累计收入跨过阈值解锁对应成就', () => {
    const w = makeWorld();
    const unlocked = collect(w.bus, 'achievement:unlocked');
    w.bus.emit('money:changed', { money: 100, delta: 100 });
    expect(unlocked.map((u) => u.achievementId)).toContain('earn-100');
    expect(w.collection.achievements().find((a) => a.id === 'earn-100')?.done).toBe(true);
  });
});

describe('存档往返', () => {
  it('收集集合与累计收入随 toJSON/load 往返保留', () => {
    const w = makeWorld();
    feedInventory(w, [CROP, FISH_ID, WILD_IDS.egg]);
    w.bus.emit('money:changed', { money: 140, delta: 140 });

    const restored = new CollectionSystem(new EventBus());
    restored.load(w.collection.toJSON());

    expect(restored.collectedIds).toEqual(expect.arrayContaining([CROP, FISH_ID, WILD_IDS.egg]));
    expect(restored.earned).toBe(140);
  });

  it('非法 itemId 与负累计收入被容错过滤', () => {
    const restored = new CollectionSystem(new EventBus());
    restored.load({ collected: ['bad:id', 123 as unknown as string], earned: -5 });
    expect(restored.collectedIds).toHaveLength(0);
    expect(restored.earned).toBe(0);
  });

  it('读档恢复的已达成成就不重复弹 toast', () => {
    const w = makeWorld();
    feedInventory(w, collectionAllIds());
    w.bus.emit('money:changed', { money: 600, delta: 600 });
    const snapshot = w.collection.toJSON();

    const bus2 = new EventBus();
    const restored = new CollectionSystem(bus2);
    const unlocked = collect(bus2, 'achievement:unlocked');
    restored.load(snapshot);

    expect(unlocked).toHaveLength(0);
    expect(restored.achievements().every((a) => a.done)).toBe(true);
  });
});

describe('新开局重置', () => {
  it('clear 清空收集集合与累计收入', () => {
    const w = makeWorld();
    feedInventory(w, [CROP]);
    w.bus.emit('money:changed', { money: 90, delta: 90 });
    w.collection.clear();
    expect(w.collection.collectedIds).toHaveLength(0);
    expect(w.collection.earned).toBe(0);
    expect(w.collection.achievements().every((a) => !a.done)).toBe(true);
  });
});
