import { describe, expect, it } from 'vitest';

import {
  BAIT_ID,
  MATERIAL_IDS,
  produceId,
  seedId,
} from '../src/data/items';
import { collect, makeWorld } from './helpers';

const C01 = produceId('C01');

describe('A6 出货箱 —— 放入暂存', () => {
  it('收成入箱：背包减一份、箱子暂存累加，钱不立即入账', () => {
    const { world, inventory, economy, bus } = makeWorld();
    const deposited = collect(bus, 'delivery:deposited');
    inventory.add(C01, 2);
    const moneyBefore = economy.money;

    const r = world.delivery.deposit(C01, 2);

    expect(r.ok).toBe(true);
    expect(inventory.countOf(C01)).toBe(0);
    expect(world.delivery.pendingCount()).toBe(2);
    expect(economy.money).toBe(moneyBefore); // 尚未结算
    expect(deposited).toHaveLength(1);
    expect(deposited[0]).toMatchObject({ itemId: C01, qty: 2 });
  });

  it('物资可入箱；种子 / 鱼饵不可入箱，背包不扣', () => {
    const { world, inventory } = makeWorld();
    inventory.add(MATERIAL_IDS.wood, 1);
    inventory.add(seedId('C01'), 1);
    inventory.add(BAIT_ID, 1);

    expect(world.delivery.deposit(MATERIAL_IDS.wood, 1).ok).toBe(true);
    expect(world.delivery.deposit(seedId('C01'), 1).ok).toBe(false);
    expect(world.delivery.deposit(BAIT_ID, 1).ok).toBe(false);

    expect(inventory.countOf(MATERIAL_IDS.wood)).toBe(0);
    expect(inventory.countOf(seedId('C01'))).toBe(1);
    expect(inventory.countOf(BAIT_ID)).toBe(1);
  });

  it('背包不足时拒绝，箱子与背包都不变', () => {
    const { world, inventory } = makeWorld();
    const r = world.delivery.deposit(C01, 1);
    expect(r.ok).toBe(false);
    expect(world.delivery.pendingCount()).toBe(0);
    expect(inventory.countOf(C01)).toBe(0);
  });

  it('面板预览按牌价预估总额，品质条目按派生价计入', () => {
    const { world, inventory } = makeWorld();
    inventory.add(C01, 2);
    world.delivery.deposit(C01, 2);
    // C01 基础价 12，两份预估 24
    expect(world.delivery.pendingTotal()).toBe(24);
  });
});

describe('A6 出货箱 —— 隔夜结算', () => {
  it('换日把暂存按牌价入账并清空箱子，广播结算明细', () => {
    const { world, inventory, economy, bus, time } = makeWorld();
    const settled = collect(bus, 'delivery:settled');
    inventory.add(C01, 2);
    world.delivery.deposit(C01, 2);
    const moneyBefore = economy.money;

    time.advanceDayManually();

    expect(world.delivery.pendingCount()).toBe(0);
    expect(economy.money).toBe(moneyBefore + 24);
    expect(settled).toHaveLength(1);
    expect(settled[0].total).toBe(24);
    expect(settled[0].entries).toHaveLength(1);
  });

  it('空箱换日不入账、不广播结算', () => {
    const { economy, bus, time } = makeWorld();
    const settled = collect(bus, 'delivery:settled');
    const moneyBefore = economy.money;

    time.advanceDayManually();

    expect(economy.money).toBe(moneyBefore);
    expect(settled).toHaveLength(0);
  });

  it('多种物品混合结算按各自牌价合计', () => {
    const { world, inventory, economy, time } = makeWorld();
    const wood = MATERIAL_IDS.wood;
    inventory.add(C01, 1);
    inventory.add(wood, 1);
    world.delivery.deposit(C01, 1);
    world.delivery.deposit(wood, 1);
    const expected = world.delivery.pendingTotal();
    const moneyBefore = economy.money;
    time.advanceDayManually();

    expect(economy.money - moneyBefore).toBe(expected);
    expect(world.delivery.pendingCount()).toBe(0);
  });
});

describe('A6 出货箱 —— 存档往返', () => {
  it('暂存清单随存档恢复，未知物品与种子被过滤', () => {
    const first = makeWorld();
    first.inventory.add(C01, 2);
    first.world.delivery.deposit(C01, 2);

    const snap = first.world.delivery.toJSON();
    const second = makeWorld();
    second.world.delivery.load({ ...snap, [seedId('C01')]: 3, 'produce:unknown': 1 });

    expect(second.world.delivery.pendingCount()).toBe(2);
    expect(second.world.delivery.entries()[0].itemId).toBe(C01);
  });

  it('读档对齐到当天，不会立刻误结算', () => {
    const first = makeWorld();
    first.inventory.add(C01, 2);
    first.world.delivery.deposit(C01, 2);
    const snap = first.world.delivery.toJSON();

    const second = makeWorld();
    second.world.delivery.load(snap);
    // 读回后仍是当天，箱子里的东西保留，未被结算
    expect(second.world.delivery.pendingCount()).toBe(2);
  });

  it('重开一局清空箱子', () => {
    const { world, inventory } = makeWorld();
    inventory.add(C01, 1);
    world.delivery.deposit(C01, 1);
    world.delivery.reset();
    expect(world.delivery.pendingCount()).toBe(0);
  });
});
