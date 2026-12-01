import { describe, expect, it } from 'vitest';

import { allAnimals, SPECIES, SPECIES_IDS } from '../src/data/animals';
import { LIVESTOCK_IDS, MATERIAL_IDS, WILD_IDS } from '../src/data/items';
import { collect, makeWorld } from './helpers';

describe('B3 畜牧档案（确定性）', () => {
  it('开局固定 5 鸡 + 1 猪 + 1 牛，产物分别为鸡蛋 / 猪肉 / 牛肉', () => {
    const { world } = makeWorld();
    const list = world.animal.list();

    expect(list).toHaveLength(allAnimals().length);
    const bySpecies = (s: string) => list.filter((a) => a.species === s);
    expect(bySpecies('chicken')).toHaveLength(SPECIES.chicken.count);
    expect(bySpecies('pig')).toHaveLength(SPECIES.pig.count);
    expect(bySpecies('cow')).toHaveLength(SPECIES.cow.count);

    expect(bySpecies('chicken')[0].productItemId).toBe(WILD_IDS.egg);
    expect(bySpecies('pig')[0].productItemId).toBe(LIVESTOCK_IDS.pork);
    expect(bySpecies('cow')[0].productItemId).toBe(LIVESTOCK_IDS.beef);
  });

  it('新动物初始心情为 2，鸡先下一枚基础蛋、猪牛未喂过配额为 0', () => {
    const { world } = makeWorld();
    for (const a of world.animal.list()) {
      expect(a.mood).toBe(2);
      expect(a.fedToday).toBe(false);
      expect(a.yield).toBe(a.species === 'chicken' ? 1 : 0);
    }
  });
});

describe('B3 投喂', () => {
  it('草料 +1 心情，精饲料 +2 心情', () => {
    const { world } = makeWorld();
    const hay = world.animal.feed('chicken-1', MATERIAL_IDS.hay);
    expect(hay.ok).toBe(true);
    if (hay.ok) expect(hay.mood).toBe(3);

    const feed = world.animal.feed('chicken-2', MATERIAL_IDS.feed);
    expect(feed.ok).toBe(true);
    if (feed.ok) expect(feed.mood).toBe(4);
  });

  it('当日重复投喂被拒绝，心情与投喂日不变', () => {
    const { world } = makeWorld();
    world.animal.feed('chicken-1', MATERIAL_IDS.hay);
    const again = world.animal.feed('chicken-1', MATERIAL_IDS.feed);

    expect(again.ok).toBe(false);
    expect(world.animal.byId('chicken-1')!.mood).toBe(3);
  });

  it('不是喂养物的物品被拒绝', () => {
    const { world } = makeWorld();
    const r = world.animal.feed('chicken-1', WILD_IDS.berry);
    expect(r.ok).toBe(false);
    expect(world.animal.byId('chicken-1')!.mood).toBe(2);
  });

  it('投喂成功广播 animal:fed，载荷带物种 / 喂养物 / 心情', () => {
    const { world, bus } = makeWorld();
    const fed = collect(bus, 'animal:fed');
    world.animal.feed('pig-1', MATERIAL_IDS.hay);
    expect(fed).toHaveLength(1);
    expect(fed[0]).toMatchObject({ animalId: 'pig-1', species: 'pig', feedItemId: MATERIAL_IDS.hay, mood: 3 });
  });
});

describe('B3 跨日产出与心情', () => {
  it('昨日喂过次日正常产出 1 份；心情 ≥4 额外 +1（封顶 2）', () => {
    const { world, time } = makeWorld();
    world.animal.feed('chicken-1', MATERIAL_IDS.hay); // 心情 3
    world.animal.feed('chicken-2', MATERIAL_IDS.feed); // 心情 4

    time.advanceDayManually();

    expect(world.animal.byId('chicken-1')!.yield).toBe(1);
    expect(world.animal.byId('chicken-2')!.yield).toBe(2);
  });

  it('鸡漏喂也每天下一枚基础蛋，心情 -1；连续漏喂保底 0、蛋仍 1', () => {
    const { world, time } = makeWorld();

    time.advanceDayManually(); // 第 2 天：chicken-3 漏喂，心情 2→1，仍下 1 枚基础蛋
    const day2 = world.animal.byId('chicken-3')!;
    expect(day2.yield).toBe(1);
    expect(day2.mood).toBe(1);

    time.advanceDayManually(); // 第 3 天：再漏喂，心情 1→0，基础蛋仍 1
    const day3 = world.animal.byId('chicken-3')!;
    expect(day3.yield).toBe(1);
    expect(day3.mood).toBe(0);
  });

  it('猪 / 牛喂过次日产出猪肉 / 牛肉', () => {
    const { world, time } = makeWorld();
    world.animal.feed('pig-1', MATERIAL_IDS.hay);
    world.animal.feed('cow-1', MATERIAL_IDS.feed);

    time.advanceDayManually();

    expect(world.animal.byId('pig-1')!.yield).toBe(1);
    expect(world.animal.byId('cow-1')!.yield).toBe(2);
  });
});

describe('B3 收集产物', () => {
  it('收走当日配额并清零，广播 animal:collected；收完不可重复收', () => {
    const { world, time, bus } = makeWorld();
    const collected = collect(bus, 'animal:collected');
    world.animal.feed('chicken-1', MATERIAL_IDS.hay);
    time.advanceDayManually();

    const r = world.animal.collect('chicken-1');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.itemId).toBe(WILD_IDS.egg);
      expect(r.qty).toBe(1);
    }
    expect(world.animal.byId('chicken-1')!.yield).toBe(0);
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({ animalId: 'chicken-1', itemId: WILD_IDS.egg, qty: 1 });

    const again = world.animal.collect('chicken-1');
    expect(again.ok).toBe(false);
  });

  it('当日没有配额时收集被拒绝', () => {
    const { world } = makeWorld();
    expect(world.animal.collect('cow-1').ok).toBe(false);
  });
});

describe('B3 存档往返', () => {
  it('同天读档保留心情与投喂状态', () => {
    const first = makeWorld();
    first.world.animal.feed('chicken-1', MATERIAL_IDS.feed); // 心情 4
    const snap = first.world.animal.toJSON();

    const second = makeWorld();
    second.world.animal.load(snap, 1);

    const a = second.world.animal.byId('chicken-1')!;
    expect(a.mood).toBe(4);
    expect(a.fedToday).toBe(true);
  });

  it('同一天读档不把已收的蛋补回来；缺字段的旧档补一次基础蛋', () => {
    const first = makeWorld();
    first.world.animal.collect('chicken-1');
    const snap = first.world.animal.toJSON();

    const second = makeWorld();
    second.world.animal.load(snap, 1);
    expect(second.world.animal.byId('chicken-1')!.yield).toBe(0);

    const old = makeWorld();
    old.world.animal.load(
      { day: 1, animals: { 'chicken-1': { species: 'chicken', mood: 2, fedDay: 0, yield: 0, yieldDay: 1 } } },
      1,
    );
    expect(old.world.animal.byId('chicken-1')!.yield).toBe(1);
  });

  it('存档日期与当天不一致时按当天重算，昨日投喂不带进今天，鸡仍下基础蛋', () => {
    const second = makeWorld();
    second.world.animal.load({ day: 99, animals: { 'chicken-1': { species: 'chicken', mood: 5, fedDay: 99, yield: 2, yieldDay: 99 } } }, 1);

    const a = second.world.animal.byId('chicken-1')!;
    expect(a.fedToday).toBe(false);
    expect(a.yield).toBe(1);
  });

  it('非法物种 / 数值条目被过滤或钳制，不污染初始档案', () => {
    const second = makeWorld();
    second.world.animal.load(
      {
        day: 1,
        animals: {
          'chicken-1': { species: 'dragon', mood: 9, fedDay: 1, yield: 3, yieldDay: 1 },
          'pig-1': { species: 'pig', mood: -3, fedDay: -2, yield: -1, yieldDay: 1 },
        },
      },
      1,
    );

    // 物种不合法：整条回落初始心情 2
    expect(second.world.animal.byId('chicken-1')!.mood).toBe(2);
    // 物种合法但心情越界：钳制到下限 0
    expect(second.world.animal.byId('pig-1')!.mood).toBe(0);
  });

  it('重开一局恢复初始心情，鸡重置为基础蛋、猪牛空配额', () => {
    const { world } = makeWorld();
    world.animal.feed('cow-1', MATERIAL_IDS.feed);
    world.animal.reset();

    for (const a of world.animal.list()) {
      expect(a.mood).toBe(2);
      expect(a.yield).toBe(a.species === 'chicken' ? 1 : 0);
    }
  });
});

describe('B3 档案表一致性', () => {
  it('每个物种产物编号都在物品表内，数量与额外产出门槛合法', () => {
    for (const sid of SPECIES_IDS) {
      const def = SPECIES[sid];
      expect(def.count).toBeGreaterThan(0);
      expect(def.baseYield).toBeGreaterThan(0);
      expect(def.cap).toBeGreaterThanOrEqual(def.baseYield);
      expect(def.bonusMood).toBeGreaterThan(0);
      expect(def.productItemId).toBeTruthy();
    }
  });
});

describe('阶段 3 买动物与扩舍（系统层）', () => {
  it('初始容量等于开局只数：鸡 5、猪 1、牛 1；在栏数与档案一致', () => {
    const { world } = makeWorld();
    expect(world.animal.capacityOf('chicken')).toBe(SPECIES.chicken.baseCapacity);
    expect(world.animal.capacityOf('pig')).toBe(SPECIES.pig.baseCapacity);
    expect(world.animal.capacityOf('cow')).toBe(SPECIES.cow.baseCapacity);
    expect(world.animal.countOf('chicken')).toBe(SPECIES.chicken.count);
    expect(world.animal.countOf('pig')).toBe(SPECIES.pig.count);
    expect(world.animal.countOf('cow')).toBe(SPECIES.cow.count);
  });

  it('满员时添购被拒；先扩舍一档再添购入栏，新 id 序号顺延并广播 animal:bought', () => {
    const { world, bus } = makeWorld();
    const bought = collect(bus, 'animal:bought');

    // 猪开局 1/1 已满，直接添购应被拒
    const full = world.animal.buyAnimal('pig');
    expect(full.ok).toBe(false);

    const ex = world.animal.expandBarn('pig');
    expect(ex.ok).toBe(true);
    if (ex.ok) {
      expect(ex.capacity).toBe(SPECIES.pig.baseCapacity + SPECIES.pig.expandStep);
    }
    expect(world.animal.capacityOf('pig')).toBe(2);

    const b = world.animal.buyAnimal('pig');
    expect(b.ok).toBe(true);
    if (b.ok) {
      expect(b.animalId).toBe('pig-2');
      expect(b.count).toBe(2);
      expect(b.capacity).toBe(2);
    }
    expect(world.animal.byId('pig-2')).toBeTruthy();
    expect(bought).toHaveLength(1);
    expect(bought[0]).toMatchObject({ animalId: 'pig-2', species: 'pig' });
  });

  it('售出一只后再添购，序号仍顺延，不与已售条目撞号', () => {
    const { world } = makeWorld();
    world.animal.sell('pig-1');
    world.animal.expandBarn('pig');
    const b = world.animal.buyAnimal('pig');
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.animalId).toBe('pig-2');
    // 已售条目仍留在 states 里，新条目不覆盖它
    expect(world.animal.list().some((a) => a.id === 'pig-2')).toBe(true);
  });

  it('扩舍按 step 加到封顶；封顶后 canExpand 为 false，再扩被拒', () => {
    const { world, bus } = makeWorld();
    const expanded = collect(bus, 'animal:expanded');

    // 猪 base1、max4、step1：可扩 3 次到 4
    for (let i = 0; i < SPECIES.pig.maxCapacity - SPECIES.pig.baseCapacity; i += 1) {
      expect(world.animal.canExpand('pig')).toBe(true);
      expect(world.animal.expandBarn('pig').ok).toBe(true);
    }
    expect(world.animal.capacityOf('pig')).toBe(SPECIES.pig.maxCapacity);
    expect(world.animal.canExpand('pig')).toBe(false);
    expect(world.animal.expandBarn('pig').ok).toBe(false);
    expect(expanded).toHaveLength(SPECIES.pig.maxCapacity - SPECIES.pig.baseCapacity);
  });

  it('存档往返保留容量与购买所得新动物；旧档缺容量回落到初始容量', () => {
    const first = makeWorld();
    first.world.animal.expandBarn('pig');
    const bought = first.world.animal.buyAnimal('pig');
    expect(bought.ok).toBe(true);
    const snap = first.world.animal.toJSON();

    const second = makeWorld();
    second.world.animal.load(snap, 1);
    expect(second.world.animal.capacityOf('pig')).toBe(2);
    expect(second.world.animal.byId('pig-2')).toBeTruthy();

    // 旧档没有 capacity 字段：回落到各物种初始容量，不沿用存档
    const old = makeWorld();
    old.world.animal.load({ day: 1, animals: {} }, 1);
    expect(old.world.animal.capacityOf('chicken')).toBe(SPECIES.chicken.baseCapacity);
    expect(old.world.animal.capacityOf('pig')).toBe(SPECIES.pig.baseCapacity);
  });

  it('重开一局容量复位到初始，购买条目清空', () => {
    const { world } = makeWorld();
    world.animal.expandBarn('pig');
    world.animal.expandBarn('chicken');
    world.animal.reset();

    expect(world.animal.capacityOf('pig')).toBe(SPECIES.pig.baseCapacity);
    expect(world.animal.capacityOf('chicken')).toBe(SPECIES.chicken.baseCapacity);
    expect(world.animal.countOf('pig')).toBe(SPECIES.pig.count);
  });
});
