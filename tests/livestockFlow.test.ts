import { describe, expect, it } from 'vitest';

import { SPECIES, allAnimals } from '../src/data/animals';
import { LIVESTOCK_IDS, MATERIAL_IDS, WILD_IDS } from '../src/data/items';
import {
  addFeedToTrough,
  collectAnimalProduct,
  feedAnimalsFromTrough,
  sellAnimal,
} from '../src/session';
import { collect, makeWorld } from './helpers';

describe('B3 阶段 2 售卖（系统层 + 编排层）', () => {
  it('sell 标记售出：list / byId 不再返回，重复售卖被拒绝', () => {
    const { animal, bus } = makeWorld();
    const sold = collect(bus, 'animal:sold');

    const before = animal.list();
    expect(before).toHaveLength(allAnimals().length);

    const r = animal.sell('chicken-1');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.sellPrice).toBe(SPECIES.chicken.sellPrice);

    expect(animal.byId('chicken-1')).toBeNull();
    expect(animal.list()).toHaveLength(allAnimals().length - 1);
    expect(sold).toHaveLength(1);
    expect(sold[0]).toMatchObject({ animalId: 'chicken-1', species: 'chicken', sellPrice: SPECIES.chicken.sellPrice });

    const again = animal.sell('chicken-1');
    expect(again.ok).toBe(false);
  });

  it('售出后未收产物一并清零，且不参与跨日挂账', () => {
    const { animal, time } = makeWorld();
    animal.feed('pig-1', MATERIAL_IDS.hay);
    time.advanceDayManually();
    expect(animal.byId('pig-1')!.yield).toBe(1);

    animal.sell('pig-1');
    expect(animal.byId('pig-1')).toBeNull();

    time.advanceDayManually();
    // 售出条目不挂账：list 里也不会再出现猪
    expect(animal.list().some((a) => a.id === 'pig-1')).toBe(false);
  });

  it('sell 编排：售出后经济入账，金额等于物种售价', () => {
    const { world, economy, animal } = makeWorld();
    const start = economy.money;

    const r = sellAnimal(world, 'cow-1');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.sellPrice).toBe(SPECIES.cow.sellPrice);
      expect(economy.money).toBe(start + SPECIES.cow.sellPrice);
    }
    expect(animal.byId('cow-1')).toBeNull();
  });

  it('售出标记随存档往返：读档后该牲口仍不在栏里', () => {
    const first = makeWorld();
    sellAnimal(first.world, 'pig-1');
    const snap = first.world.animal.toJSON();

    const second = makeWorld();
    second.world.animal.load(snap, 1);
    expect(second.world.animal.byId('pig-1')).toBeNull();
    expect(second.world.animal.list().some((a) => a.id === 'pig-1')).toBe(false);
  });
});

describe('B3 阶段 2 食槽编排流程', () => {
  it('放料：背包扣一份入槽，优先草料；背包无料时拒绝且不动槽', () => {
    const { world, inventory, feeder } = makeWorld();
    inventory.add(MATERIAL_IDS.hay, 1);
    inventory.add(MATERIAL_IDS.feed, 1);

    const first = addFeedToTrough(world);
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.feedItemId).toBe(MATERIAL_IDS.hay);
      expect(feeder.countOf(MATERIAL_IDS.hay)).toBe(1);
    }
    expect(inventory.countOf(MATERIAL_IDS.hay)).toBe(0);
    expect(inventory.countOf(MATERIAL_IDS.feed)).toBe(1);

    // 草料已空，第二份取精饲料
    const second = addFeedToTrough(world);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.feedItemId).toBe(MATERIAL_IDS.feed);
    expect(feeder.countOf(MATERIAL_IDS.feed)).toBe(1);

    // 背包清空后再放：拒绝，槽料不变
    const third = addFeedToTrough(world);
    expect(third.ok).toBe(false);
    expect(feeder.total).toBe(2);
  });

  it('槽料喂牲口：未喂的依次来吃，每份喂一只；已喂跳过，槽空即停', () => {
    const { world, inventory, feeder, bus } = makeWorld();
    const fed = collect(bus, 'animal:fed');
    inventory.add(MATERIAL_IDS.hay, 2);
    addFeedToTrough(world);
    addFeedToTrough(world);

    const { fed: fedCount } = feedAnimalsFromTrough(world);
    expect(fedCount).toBe(2);
    expect(fed).toHaveLength(2);
    expect(feeder.total).toBe(0);

    // 今日已喂的不会被重复喂
    const again = feedAnimalsFromTrough(world);
    expect(again.fed).toBe(0);
  });

  it('收产物编排：先入包成功才清配额；无配额拒绝', () => {
    const { world, inventory, animal, time } = makeWorld();
    animal.feed('chicken-1', MATERIAL_IDS.hay);
    time.advanceDayManually();
    expect(animal.byId('chicken-1')!.yield).toBe(1);

    const before = inventory.countOf(WILD_IDS.egg);
    const r = collectAnimalProduct(world, 'chicken-1');
    expect(r.ok).toBe(true);
    expect(inventory.countOf(WILD_IDS.egg)).toBe(before + 1);
    expect(animal.byId('chicken-1')!.yield).toBe(0);

    const again = collectAnimalProduct(world, 'chicken-1');
    expect(again.ok).toBe(false);
  });

  it('猪 / 牛产物经面板收走并入包（猪肉 / 牛肉）', () => {
    const { world, animal, time } = makeWorld();
    animal.feed('pig-1', MATERIAL_IDS.hay);
    animal.feed('cow-1', MATERIAL_IDS.feed);
    time.advanceDayManually();

    const pork = collectAnimalProduct(world, 'pig-1');
    expect(pork.ok).toBe(true);
    if (pork.ok) expect(pork.itemId).toBe(LIVESTOCK_IDS.pork);

    const beef = collectAnimalProduct(world, 'cow-1');
    expect(beef.ok).toBe(true);
    if (beef.ok) expect(beef.itemId).toBe(LIVESTOCK_IDS.beef);
  });

  it('食槽存量随快照往返，跨时空读档料还在', () => {
    const first = makeWorld();
    first.inventory.add(MATERIAL_IDS.hay, 3);
    addFeedToTrough(first.world);
    addFeedToTrough(first.world);
    expect(first.feeder.total).toBe(2);
    const snap = first.feeder.toJSON();

    const second = makeWorld();
    second.feeder.load(snap);
    expect(second.feeder.total).toBe(2);
  });
});
