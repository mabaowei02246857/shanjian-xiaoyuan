import { describe, expect, it } from 'vitest';

import { INITIAL_MONEY } from '../src/config';
import { ITEM_BY_ID, produceId, seedId } from '../src/data/items';
import { INVENTORY_SLOTS } from '../src/systems/inventorySystem';
import { collect, makeWorld } from './helpers';

/**
 * 经济系统 —— 流程表任务 2.7。
 * 完成标准：「出售后货币数值正确累加，种子成本正确扣除」。
 * 另有一组用例专门盯**事务原子性** —— 失败的一笔交易不能留下任何痕迹。
 */

const SEED = seedId('C03');
const SEED_PRICE = ITEM_BY_ID.get(SEED)!.price;
const PRODUCE = produceId('C03');
const PRODUCE_PRICE = ITEM_BY_ID.get(PRODUCE)!.price;

describe('EconomySystem —— 初始状态', () => {
  it('开局持有初始资金', () => {
    const w = makeWorld();
    expect(w.economy.money).toBe(INITIAL_MONEY);
  });

  it('构造时广播一次货币变化，供界面初始化', () => {
    const w = makeWorld();
    const changes = collect(w.bus, 'money:changed');
    w.economy.reset();
    expect(changes.at(-1)?.money).toBe(INITIAL_MONEY);
  });
});

describe('EconomySystem —— 买入种子', () => {
  it('买一包种子：钱减少、背包增加，金额等于单价', () => {
    const w = makeWorld();
    const moneyBefore = w.economy.money;

    const result = w.economy.buy(SEED, 1);
    expect(result.ok).toBe(true);
    expect(w.economy.money).toBe(moneyBefore - SEED_PRICE);
    expect(w.inventory.countOf(SEED)).toBe(1);
  });

  it('买多包按单价相乘扣款', () => {
    const w = makeWorld();
    const moneyBefore = w.economy.money;
    w.economy.buy(SEED, 5);
    expect(w.economy.money).toBe(moneyBefore - SEED_PRICE * 5);
    expect(w.inventory.countOf(SEED)).toBe(5);
  });

  it('广播的 delta 为负数且绝对值等于总价', () => {
    const w = makeWorld();
    const changes = collect(w.bus, 'money:changed');
    w.economy.buy(SEED, 2);
    const last = changes.at(-1)!;
    expect(last.delta).toBe(-SEED_PRICE * 2);
    expect(last.money).toBe(INITIAL_MONEY - SEED_PRICE * 2);
  });

  it('钱不够时拒绝，且金额与背包都不变（原子性）', () => {
    const w = makeWorld();
    const expensive = 'seed:C10'; // 甘薯种子 12 文
    const qty = Math.floor(INITIAL_MONEY / ITEM_BY_ID.get(expensive)!.price) + 1;

    const result = w.economy.buy(expensive, qty);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('钱不够');
    expect(w.economy.money).toBe(INITIAL_MONEY);
    expect(w.inventory.countOf(expensive)).toBe(0);
  });

  it('背包满时拒绝买入，且一分钱都不扣（原子性）', () => {
    const w = makeWorld();
    // 用 8 种种子占满格子；其中不含我们要买的那种
    const fillers = ['C01', 'C02', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09'].map(seedId);
    for (const id of fillers) w.inventory.add(id, 1);
    expect(w.inventory.usedSlots).toBe(INVENTORY_SLOTS);

    const moneyBefore = w.economy.money;
    const result = w.economy.buy(SEED, 1);

    expect(result.ok).toBe(false);
    // 这条是本文件最重要的一条断言：背包满导致的失败不能把钱扣走
    expect(w.economy.money).toBe(moneyBefore);
  });

  it('不能买收成', () => {
    const w = makeWorld();
    const result = w.economy.buy(PRODUCE, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('不是种子');
  });

  it('数量必须是正整数', () => {
    const w = makeWorld();
    expect(w.economy.buy(SEED, 0).ok).toBe(false);
    expect(w.economy.buy(SEED, -3).ok).toBe(false);
    expect(w.economy.buy('seed:C99', 1).ok).toBe(false);
  });
});

describe('EconomySystem —— 卖出收成', () => {
  it('卖一份收成：钱增加、背包减少', () => {
    const w = makeWorld();
    w.inventory.add(PRODUCE, 3);
    const moneyBefore = w.economy.money;

    const result = w.economy.sell(PRODUCE, 1);
    expect(result.ok).toBe(true);
    expect(w.economy.money).toBe(moneyBefore + PRODUCE_PRICE);
    expect(w.inventory.countOf(PRODUCE)).toBe(2);
  });

  it('全部卖出后该格子清空', () => {
    const w = makeWorld();
    w.inventory.add(PRODUCE, 2);
    const moneyBefore = w.economy.money;

    w.economy.sell(PRODUCE, 2);
    expect(w.economy.money).toBe(moneyBefore + PRODUCE_PRICE * 2);
    expect(w.inventory.countOf(PRODUCE)).toBe(0);
    expect(w.inventory.usedSlots).toBe(0);
  });

  it('数量不足时拒绝，钱货都不动（原子性）', () => {
    const w = makeWorld();
    w.inventory.add(PRODUCE, 1);
    const moneyBefore = w.economy.money;

    const result = w.economy.sell(PRODUCE, 5);
    expect(result.ok).toBe(false);
    expect(w.economy.money).toBe(moneyBefore);
    expect(w.inventory.countOf(PRODUCE)).toBe(1);
  });

  it('不能卖种子', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    const result = w.economy.sell(SEED, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('不是收成');
  });

  it('一买一卖的净收益等于「售价 − 种子价」', () => {
    const w = makeWorld();
    w.economy.buy(SEED, 1);
    w.inventory.add(PRODUCE, 1); // 模拟这一茬收成了
    w.economy.sell(PRODUCE, 1);
    expect(w.economy.money).toBe(INITIAL_MONEY - SEED_PRICE + PRODUCE_PRICE);
    expect(PRODUCE_PRICE).toBeGreaterThan(SEED_PRICE);
  });
});

describe('EconomySystem —— 事件与序列化', () => {
  it('买入与卖出分别广播 trade:bought / trade:sold，载荷含单价与总价', () => {
    const w = makeWorld();
    const bought = collect(w.bus, 'trade:bought');
    const sold = collect(w.bus, 'trade:sold');

    w.economy.buy(SEED, 2);
    expect(bought).toHaveLength(1);
    expect(bought[0]).toMatchObject({
      itemId: SEED,
      qty: 2,
      unitPrice: SEED_PRICE,
      total: SEED_PRICE * 2,
    });

    w.inventory.add(PRODUCE, 1);
    w.economy.sell(PRODUCE, 1);
    expect(sold).toHaveLength(1);
    expect(sold[0]).toMatchObject({ itemId: PRODUCE, qty: 1, total: PRODUCE_PRICE });
  });

  it('失败的交易不广播交易事件', () => {
    const w = makeWorld();
    const bought = collect(w.bus, 'trade:bought');
    w.economy.buy(SEED, 999);
    expect(bought).toHaveLength(0);
  });

  it('存档往返保持余额', () => {
    const w = makeWorld();
    w.economy.buy(SEED, 1);
    const money = w.economy.money;

    const other = makeWorld();
    other.economy.load(w.economy.toJSON());
    expect(other.economy.money).toBe(money);
  });

  it('非法余额退回初始资金，不让脏存档把经济打穿', () => {
    const w = makeWorld();
    w.economy.load({ money: -100 });
    expect(w.economy.money).toBe(INITIAL_MONEY);

    w.economy.load({ money: Number.NaN });
    expect(w.economy.money).toBe(INITIAL_MONEY);

    w.economy.load(undefined);
    expect(w.economy.money).toBe(INITIAL_MONEY);
  });

  it('零也是合法余额（钱花光了不该被重置）', () => {
    const w = makeWorld();
    w.economy.load({ money: 0 });
    expect(w.economy.money).toBe(0);
  });
});
