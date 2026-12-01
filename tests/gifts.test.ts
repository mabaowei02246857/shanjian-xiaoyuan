import { describe, expect, it } from 'vitest';

import {
  BAIT_ID,
  MATERIAL_IDS,
  PROCESSED_IDS,
  WILD_IDS,
  produceId,
  qualityProduceId,
  seedId,
} from '../src/data/items';
import { GIFT_GAIN, giftTaste } from '../src/data/gifts';
import { giftToNpc } from '../src/session';
import { collect, makeWorld } from './helpers';

describe('A4 送礼喜好表（giftTaste 纯函数）', () => {
  it('最爱 / 喜欢 / 普通三档按基础作物编号匹配', () => {
    expect(giftTaste('N01', produceId('C04'))).toBe('loved'); // 陈伯爱玉米
    expect(giftTaste('N01', produceId('C03'))).toBe('liked'); // 陈伯喜欢黄豆
    expect(giftTaste('N01', produceId('C02'))).toBe('neutral'); // 其余收成普通

    expect(giftTaste('N02', PROCESSED_IDS.tofu)).toBe('loved'); // 阿云爱加工品
    expect(giftTaste('N03', WILD_IDS.berry)).toBe('loved'); // 小满爱野果
  });

  it('品质派生条目归一化后匹配同一基础作物', () => {
    expect(giftTaste('N01', qualityProduceId('C04', 'gold'))).toBe('loved');
    expect(giftTaste('N01', qualityProduceId('C03', 'silver'))).toBe('liked');
  });

  it('种子 / 鱼饵 / 物资不可赠送；鲜鱼记普通', () => {
    expect(giftTaste('N01', seedId('C04'))).toBe('rejected');
    expect(giftTaste('N01', BAIT_ID)).toBe('rejected');
    expect(giftTaste('N01', MATERIAL_IDS.wood)).toBe('rejected');
    expect(giftTaste('N01', 'produce:fish')).toBe('neutral');
  });
});

describe('A4 送礼编排（giftToNpc）', () => {
  it('送最爱：扣一份背包、按最爱增益入账并广播事件', () => {
    const { world, inventory, bus } = makeWorld();
    const events = collect(bus, 'npc:gifted');
    inventory.add(produceId('C04'), 2);

    const r = giftToNpc(world, 'N01', produceId('C04'));

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.taste).toBe('loved');
    expect(r.gain).toBe(GIFT_GAIN.loved);
    expect(inventory.countOf(produceId('C04'))).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ npcId: 'N01', itemId: produceId('C04'), taste: 'loved', gain: GIFT_GAIN.loved });
  });

  it('送喜欢 / 普通分别对应各自增益', () => {
    const { world, inventory } = makeWorld();
    inventory.add(produceId('C03'), 1);
    inventory.add(produceId('C02'), 1);

    const liked = giftToNpc(world, 'N01', produceId('C03'));
    expect(liked.ok && liked.taste === 'liked' && liked.gain === GIFT_GAIN.liked).toBe(true);

    const neutral = giftToNpc(world, 'N01', produceId('C02'));
    expect(neutral.ok && neutral.taste === 'neutral' && neutral.gain === GIFT_GAIN.neutral).toBe(true);
  });

  it('社交等级 2 级起送礼好感按系数小幅放大，基础好感原样记录', () => {
    const { world, inventory } = makeWorld();
    world.skill.load({ social: 30 }); // 2 级：阈值 25，系数 1.1
    expect(world.skill.levelOf('social')).toBe(2);
    inventory.add(produceId('C04'), 1);

    const r = giftToNpc(world, 'N01', produceId('C04'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.baseGain).toBe(GIFT_GAIN.loved);
    expect(r.gain).toBe(Math.max(1, Math.round(GIFT_GAIN.loved * 1.1)));
  });

  it('拒绝赠送种子 / 物资 / 鱼饵，背包不扣', () => {
    const { world, inventory } = makeWorld();
    inventory.add(seedId('C04'), 1);
    inventory.add(MATERIAL_IDS.wood, 1);
    inventory.add(BAIT_ID, 1);

    expect(giftToNpc(world, 'N01', seedId('C04')).ok).toBe(false);
    expect(giftToNpc(world, 'N01', MATERIAL_IDS.wood).ok).toBe(false);
    expect(giftToNpc(world, 'N01', BAIT_ID).ok).toBe(false);

    expect(inventory.countOf(seedId('C04'))).toBe(1);
    expect(inventory.countOf(MATERIAL_IDS.wood)).toBe(1);
    expect(inventory.countOf(BAIT_ID)).toBe(1);
  });

  it('背包不足时拒绝，不扣物品', () => {
    const { world, inventory } = makeWorld();
    const r = giftToNpc(world, 'N01', produceId('C04'));
    expect(r.ok).toBe(false);
    expect(inventory.countOf(produceId('C04'))).toBe(0);
  });

  it('连续送最爱累积跨过一级阈值时报告升阶', () => {
    const { world, inventory } = makeWorld();
    inventory.add(produceId('C04'), 3);

    giftToNpc(world, 'N01', produceId('C04'));
    giftToNpc(world, 'N01', produceId('C04'));
    const third = giftToNpc(world, 'N01', produceId('C04'));

    expect(third.ok && third.leveledUp).toBe(true);
  });

  it('未知角色编号抛错，与关系系统口径一致', () => {
    const { world, inventory } = makeWorld();
    inventory.add(produceId('C04'), 1);
    expect(() => giftToNpc(world, 'N99', produceId('C04'))).toThrow(/未找到角色配置/);
  });
});
