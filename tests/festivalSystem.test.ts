import { describe, expect, it } from 'vitest';

import { makeWorld } from './helpers';
import {
  FESTIVAL_CABBAGE_REQUIRED,
  FESTIVAL_CROPS_REQUIRED,
  FESTIVAL_RELATION_REQUIRED,
  judgeFestival,
} from '../src/systems/festivalSystem';
import { NPCS } from '../src/data/npcs';
import { FISH_ID, produceId } from '../src/data/items';

/**
 * 终局判定 —— 秋分丰收宴的三项条件。
 *
 * 终局是对错的边界，必须确定性、可单测。这里逐项验证：
 * 每项条件的达成与未达成，以及「全过才算赢」的合取逻辑。
 * 条件三现在是「水车已修」（去陈伯家花 500 文）而不是「攒够 500 文」——
 * 钱要花出去变成实物。
 */

const NPC_IDS = NPCS.map((n) => n.id);

function judge(w: ReturnType<typeof makeWorld>, waterwheel = false) {
  return judgeFestival(w.inventory, w.relation, waterwheel, NPC_IDS);
}

describe('终局判定 —— 丰收宴', () => {
  it('开局时三项条件全部未达成，判负', () => {
    const w = makeWorld();
    const r = judge(w);
    expect(r.won).toBe(false);
    expect(r.requirements.every((x) => !x.met)).toBe(true);
  });

  it('作物条件：够 30 份且白菜达标才算过', () => {
    const w = makeWorld();
    // 只给 29 份非白菜作物 → 不够
    w.inventory.add(produceId('C01'), 29);
    expect(judge(w).requirements[0].met).toBe(false);

    // 补足 30 份但没有白菜 → 仍不过
    w.inventory.add(produceId('C02'), 1);
    expect(judge(w).requirements[0].met).toBe(false);

    // 加满白菜 → 过
    w.inventory.add(produceId('C12'), FESTIVAL_CABBAGE_REQUIRED);
    expect(judge(w).requirements[0].met).toBe(true);
  });

  it('钓上来的鱼不算「交付作物」—— 否则刷鱼就能绕过种田', () => {
    const w = makeWorld();
    // 30 条鱼 + 白菜足够，但鱼不是作物 → 条件一不过
    w.inventory.add(FISH_ID, 30);
    w.inventory.add(produceId('C12'), FESTIVAL_CABBAGE_REQUIRED);
    expect(judge(w).requirements[0].met).toBe(false);

    // 补上真正的作物 → 过（鱼仍然安静地躺在背包里，不参与判定也不被扣）
    w.inventory.add(produceId('C01'), FESTIVAL_CROPS_REQUIRED);
    expect(judge(w).requirements[0].met).toBe(true);
  });

  it('好感条件：三人全部达 3 级才过，缺一不可', () => {
    const w = makeWorld();
    // 两人升到 3 级（阈值 75），第三人不动
    w.relation.gain(NPC_IDS[0], 200);
    w.relation.gain(NPC_IDS[1], 200);
    expect(judge(w).requirements[1].met).toBe(false);

    w.relation.gain(NPC_IDS[2], 200);
    expect(judge(w).requirements[1].met).toBe(true);
  });

  it('水车条件：只认「已修」的标志位，钱多未修也不算过', () => {
    const w = makeWorld();
    w.economy.load({ money: 9999 });
    expect(judge(w).requirements[2].met).toBe(false);

    expect(judge(w, true).requirements[2].met).toBe(true);
  });

  it('三项全过才判赢', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C01'), FESTIVAL_CROPS_REQUIRED);
    w.inventory.add(produceId('C12'), FESTIVAL_CABBAGE_REQUIRED);
    for (const id of NPC_IDS) w.relation.gain(id, 200);

    expect(judge(w).won).toBe(false); // 水车没修
    expect(judge(w, true).won).toBe(true);
  });

  it('常量自洽：门槛都是正数且目标可达到', () => {
    expect(FESTIVAL_CROPS_REQUIRED).toBeGreaterThan(0);
    expect(FESTIVAL_CABBAGE_REQUIRED).toBeGreaterThan(0);
    expect(FESTIVAL_RELATION_REQUIRED).toBeGreaterThan(0);
    expect(FESTIVAL_CABBAGE_REQUIRED).toBeLessThanOrEqual(FESTIVAL_CROPS_REQUIRED);
  });
});
