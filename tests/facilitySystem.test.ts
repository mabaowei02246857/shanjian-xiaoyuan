import { describe, expect, it } from 'vitest';

import { FACILITIES, facilityById } from '../src/data/facilities';
import { BAIT_ID, FISH_ID, WILD_IDS, produceId } from '../src/data/items';
import { makeWorld } from './helpers';

/**
 * 东侧六处设施的结算 —— 对应用户那句「新添加的建筑要有具体的实际的用途」。
 *
 * 这一组用例守的是三件事：
 *   1. **每天限次真的拦得住**（无限产出会把经济系统直接压垮）；
 *   2. **换日真的重置**（否则「明天再来」是句空话）；
 *   3. **失败路径没有副作用**（点了不成功却扣了东西，是这类交互最招骂的地方）。
 */

const f = (id: string) => {
  const found = facilityById(id);
  if (!found) throw new Error(`没有这个设施：${id}`);
  return found;
};

describe('设施表本身', () => {
  it('六处设施齐备，且 id 不重复', () => {
    expect(FACILITIES).toHaveLength(6);
    expect(new Set(FACILITIES.map((x) => x.id)).size).toBe(6);
  });

  it('每处都至少有 1 次/日的机会，且都写了动词', () => {
    for (const x of FACILITIES) {
      expect(x.dailyUses, `${x.name} 没有可用次数`).toBeGreaterThan(0);
      expect(x.verb.length, `${x.name} 没写动词`).toBeGreaterThan(0);
      expect(x.radius).toBeGreaterThan(0);
    }
  });
});

describe('每日限次与换日重置', () => {
  it('用满次数后拒绝，且不再产生任何变化', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    for (let i = 0; i < orchard.dailyUses; i += 1) {
      expect(w.facility.use(orchard).ok, `第 ${i + 1} 次应当成功`).toBe(true);
    }
    const before = JSON.stringify(w.inventory.toJSON());

    const over = w.facility.use(orchard);
    expect(over.ok).toBe(false);
    expect(over.reason).toBe('daily-limit');
    expect(JSON.stringify(w.inventory.toJSON()), '被拒绝时不该动背包').toBe(before);
    expect(w.facility.remaining(orchard)).toBe(0);
  });

  it('换日之后次数回满', () => {
    const w = makeWorld();
    const coop = f('coop');
    w.facility.use(coop);
    w.facility.use(coop);
    expect(w.facility.remaining(coop)).toBe(0);

    w.time.advanceDayManually();

    expect(w.facility.remaining(coop)).toBe(coop.dailyUses);
  });
});

describe('采集类：果园 / 鸡舍 / 林间 / 渡口', () => {
  it('果园采摘把山果放进背包', () => {
    const w = makeWorld();
    const r = w.facility.use(f('orchard'));
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.berry)).toBe(1);
  });

  it('林间按当日第几次轮换产出（不会四次都捡到同一样）', () => {
    const w = makeWorld();
    const woods = f('woods');
    const got: string[] = [];
    for (let i = 0; i < woods.dailyUses; i += 1) {
      const r = w.facility.use(woods);
      expect(r.ok).toBe(true);
      expect(r.gained).toBeDefined();
      got.push(r.gained!.itemId);
    }
    expect(new Set(got).size, '四次都产出同一种东西，轮换没生效').toBeGreaterThan(1);
  });

  it('渡口要鱼饵：没有时失败并给出可执行的提示，且不产出鱼', () => {
    const w = makeWorld();
    const dock = f('dock');
    const r = w.facility.use(dock);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('missing-item');
    // 提示里要写清「去哪儿弄」，不能只说「不能这样做」
    expect(r.message).toContain('小满');
    expect(w.inventory.countOf(FISH_ID)).toBe(0);
  });

  it('渡口有鱼饵时消耗 1 个换 1 条鱼', () => {
    const w = makeWorld();
    w.inventory.add(BAIT_ID, 2);
    const r = w.facility.use(f('dock'));
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(FISH_ID)).toBe(1);
    expect(w.inventory.countOf(BAIT_ID)).toBe(1);
  });

  it('背包满时失败，且不算用掉当日那一次机会', () => {
    // 用果园来测（它没有前置消耗）。注意渡口测不出这个分支：
    // 它会先扣掉鱼饵、腾出一格再放鱼，所以永远满不了。
    const w = makeWorld();
    const ids = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08'].map(produceId);
    for (const id of ids) w.inventory.add(id, 1);
    expect(w.inventory.usedSlots).toBe(w.inventory.capacity);

    const orchard = f('orchard');
    const r = w.facility.use(orchard);

    expect(r.ok).toBe(false);
    expect(r.reason).toBe('bag-full');
    expect(w.facility.remaining(orchard), '没成功就不该消耗次数').toBe(orchard.dailyUses);
  });
});

describe('晒场：把收成加工成酱菜', () => {
  it('消耗一份收成产出一份酱菜', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 2);
    const r = w.facility.use(f('workshop'));
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(1);
    expect(w.inventory.countOf(produceId('C03'))).toBe(1);
  });

  it('背包里没有收成时失败，并提示先去收菜', () => {
    const w = makeWorld();
    const r = w.facility.use(f('workshop'));
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
    expect(r.message).toContain('收');
  });

  it('不会拿酱菜去腌酱菜（自产自销的循环）', () => {
    const w = makeWorld();
    w.inventory.add(WILD_IDS.preserve, 3);
    const r = w.facility.use(f('workshop'));
    expect(r.ok).toBe(false);
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(3);
  });
});

describe('集市：把收成一次卖光', () => {
  it('卖出全部收成并把钱加到余额上', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 2); // 16 文/份
    w.inventory.add(WILD_IDS.egg, 1); // 14 文/份
    const before = w.economy.money;

    const r = w.facility.use(f('market'));

    expect(r.ok).toBe(true);
    expect(r.earned).toBe(16 * 2 + 14);
    expect(w.economy.money).toBe(before + 46);
    expect(w.inventory.produces()).toHaveLength(0);
  });

  it('背包里没有收成时失败，且不算用掉当日那一次机会', () => {
    const w = makeWorld();
    const market = f('market');
    const r = w.facility.use(market);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('nothing-to-sell');
    // 空跑一趟不该消耗次数 —— 否则玩家会因为「先看了一眼」白白损失一次出货
    expect(w.facility.remaining(market)).toBe(market.dailyUses);
  });
});

describe('按位置找设施', () => {
  it('站在设施判定半径内能找到它', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    expect(w.facility.at(orchard.x, orchard.y)?.id).toBe('orchard');
  });

  it('远离所有设施时找不到', () => {
    const w = makeWorld();
    // 自家屋内，离所有设施都很远
    expect(w.facility.at(16, 31)).toBeUndefined();
  });
});

describe('存档往返', () => {
  it('存下的当日次数读回来还在', () => {
    const w = makeWorld();
    w.facility.use(f('coop'));
    w.facility.use(f('coop'));
    const saved = JSON.parse(JSON.stringify(w.facility.toJSON()));

    w.facility.reset(w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(2);

    w.facility.load(saved, w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(0);
  });

  it('存档属于上一天时按「今天还没用过」处理', () => {
    const w = makeWorld();
    const saved = { day: 1, used: { coop: 2 } };
    w.facility.load(saved, 5);
    expect(w.facility.remaining(f('coop'))).toBe(2);
  });
});
