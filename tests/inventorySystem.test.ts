import { describe, expect, it } from 'vitest';

import { ITEMS, produceId, seedId } from '../src/data/items';
import { INVENTORY_SLOTS, STACK_LIMIT } from '../src/systems/inventorySystem';
import { collect, makeWorld } from './helpers';

/** 背包系统 —— 流程表任务 2.2 六模块之一、2.6 界面的数据来源 */

const CUCUMBER_SEED = seedId('C01');
const CUCUMBER = produceId('C01');

describe('InventorySystem —— 基本增减', () => {
  it('开局背包是空的', () => {
    const w = makeWorld();
    expect(w.inventory.entries()).toEqual([]);
    expect(w.inventory.usedSlots).toBe(0);
    expect(w.inventory.countOf(CUCUMBER_SEED)).toBe(0);
  });

  it('加入与取出数量正确', () => {
    const w = makeWorld();
    expect(w.inventory.add(CUCUMBER_SEED, 3).ok).toBe(true);
    expect(w.inventory.countOf(CUCUMBER_SEED)).toBe(3);
    expect(w.inventory.has(CUCUMBER_SEED, 3)).toBe(true);
    expect(w.inventory.has(CUCUMBER_SEED, 4)).toBe(false);

    expect(w.inventory.remove(CUCUMBER_SEED, 2).ok).toBe(true);
    expect(w.inventory.countOf(CUCUMBER_SEED)).toBe(1);
  });

  it('取完后该格子消失，不会留下数量为 0 的空格', () => {
    const w = makeWorld();
    w.inventory.add(CUCUMBER_SEED, 2);
    w.inventory.remove(CUCUMBER_SEED, 2);
    expect(w.inventory.entries()).toEqual([]);
    expect(w.inventory.usedSlots).toBe(0);
  });

  it('数量不足时整体拒绝，不做部分取出', () => {
    const w = makeWorld();
    w.inventory.add(CUCUMBER_SEED, 2);
    const result = w.inventory.remove(CUCUMBER_SEED, 3);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('不够');
    expect(w.inventory.countOf(CUCUMBER_SEED)).toBe(2);
  });

  it('拒绝非正整数与未知物品', () => {
    const w = makeWorld();
    expect(w.inventory.add(CUCUMBER_SEED, 0).ok).toBe(false);
    expect(w.inventory.add(CUCUMBER_SEED, -1).ok).toBe(false);
    expect(w.inventory.add(CUCUMBER_SEED, 1.5).ok).toBe(false);
    expect(w.inventory.add('seed:C99', 1).ok).toBe(false);
    expect(w.inventory.remove('seed:C99', 1).ok).toBe(false);
  });
});

describe('InventorySystem —— 容量约束', () => {
  it(`最多放 ${INVENTORY_SLOTS} 种物品，超出后拒绝新种类`, () => {
    const w = makeWorld();
    const kinds = ITEMS.filter((i) => i.kind === 'seed').slice(0, INVENTORY_SLOTS);
    for (const item of kinds) {
      expect(w.inventory.add(item.id, 1).ok, item.name).toBe(true);
    }
    expect(w.inventory.usedSlots).toBe(INVENTORY_SLOTS);

    // 第 9 种放不下
    const overflow = ITEMS.filter((i) => i.kind === 'seed')[INVENTORY_SLOTS];
    const result = w.inventory.add(overflow.id, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('格');
  });

  it('已有种类的堆叠不受格数限制（只是堆叠上限）', () => {
    const w = makeWorld();
    const kinds = ITEMS.filter((i) => i.kind === 'seed').slice(0, INVENTORY_SLOTS);
    for (const item of kinds) w.inventory.add(item.id, 1);

    // 背包满了，但往已有格子里继续加是可以的
    expect(w.inventory.add(kinds[0].id, 10).ok).toBe(true);
    expect(w.inventory.countOf(kinds[0].id)).toBe(11);
  });

  it(`单格堆叠不超过 ${STACK_LIMIT}`, () => {
    const w = makeWorld();
    expect(w.inventory.add(CUCUMBER_SEED, STACK_LIMIT).ok).toBe(true);
    const over = w.inventory.add(CUCUMBER_SEED, 1);
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.reason).toContain(String(STACK_LIMIT));
    expect(w.inventory.countOf(CUCUMBER_SEED)).toBe(STACK_LIMIT);
  });
});

describe('InventorySystem —— 分类与统计', () => {
  it('seeds / produces 按类别过滤，并保持获得顺序', () => {
    const w = makeWorld();
    w.inventory.add(seedId('C02'), 1);
    w.inventory.add(produceId('C01'), 2);
    w.inventory.add(seedId('C01'), 3);

    expect(w.inventory.seeds().map((s) => s.itemId)).toEqual([seedId('C02'), seedId('C01')]);
    expect(w.inventory.produces().map((s) => s.itemId)).toEqual([produceId('C01')]);
  });

  it('produceTotalOf 只统计指定作物的收成', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C01'), 4);
    w.inventory.add(produceId('C12'), 7);
    expect(w.inventory.produceTotalOf('C01')).toBe(4);
    expect(w.inventory.produceTotalOf('C12')).toBe(7);
    expect(w.inventory.produceTotal()).toBe(11);
  });
});

describe('InventorySystem —— 事件与序列化', () => {
  it('每次变化都广播全量快照', () => {
    const w = makeWorld();
    const changes = collect(w.bus, 'inventory:changed');

    w.inventory.add(CUCUMBER_SEED, 2);
    expect(changes).toHaveLength(1);
    expect(changes[0].slots).toEqual([{ itemId: CUCUMBER_SEED, count: 2 }]);

    w.inventory.remove(CUCUMBER_SEED, 1);
    expect(changes).toHaveLength(2);
    expect(changes[1].slots).toEqual([{ itemId: CUCUMBER_SEED, count: 1 }]);
  });

  it('存档往返保持一致', () => {
    const w = makeWorld();
    w.inventory.add(CUCUMBER_SEED, 5);
    w.inventory.add(CUCUMBER, 2);

    const other = makeWorld();
    other.inventory.load(w.inventory.toJSON());
    expect(other.inventory.entries()).toEqual(w.inventory.entries());
  });

  it('读档时跳过不认识的物品、夹紧越界数量', () => {
    const w = makeWorld();
    w.inventory.load({ 'seed:C01': 3, 'seed:C99': 5, 'produce:C01': -2, 'garbage': 1, 'seed:C02': 1000 });
    expect(w.inventory.entries()).toEqual([
      { itemId: 'seed:C01', count: 3 },
      { itemId: 'seed:C02', count: STACK_LIMIT },
    ]);
  });

  it('load(undefined) 得到空背包而不是抛错', () => {
    const w = makeWorld();
    w.inventory.add(CUCUMBER_SEED, 1);
    w.inventory.load(undefined);
    expect(w.inventory.entries()).toEqual([]);
  });
});
