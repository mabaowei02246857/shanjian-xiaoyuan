import { BAIT_ID, FISH_ID, WILD_IDS } from './items';

/**
 * 东侧新地块上的六处设施 —— 它们是「多出来的地方有什么用」的答案。
 *
 * ## 为什么要有这张表
 *
 * 世界从 30 格加宽到 50 格、画了果园/鸡舍/林间/集市/晒场/渡口之后，
 * 如果它们只是一片画着树的草地，那这次加宽就只是「走得更久」而不是「有更多事可做」。
 * 这张表把每一处设施**能做什么、一天能做几次、给什么**写成数据，
 * 结算逻辑在 `systems/facilitySystem.ts`（纯逻辑、可单测）。
 *
 * ## 设计取向：不种地也能过活，但不如种地
 *
 * 六处设施的日收益都低于同面积的成规模种植。它们存在的意义是
 * **给「今天不想种地」一个可选项**，以及给几条不同的日常节奏：
 * 想动手就去林间拾菌，想攒钱就晒菜去集市出货，想换个手气就去渡口。
 * 若把设施收益做到高于种地，玩家会发现种地才是弯路 —— 那是设计事故。
 *
 * 本模块不依赖 Phaser，可被系统层、界面层与测试共用。
 */

export type FacilityKind = 'orchard' | 'coop' | 'workshop' | 'woods' | 'market' | 'dock';

/** 交互的种类，决定结算走哪条分支 */
export type FacilityAction = 'gather' | 'craft' | 'sell';

export interface Facility {
  id: string;
  kind: FacilityKind;
  /** 显示名 */
  name: string;
  /** 标记画在哪一格 */
  x: number;
  y: number;
  /** 判定半径（格）：玩家与此点的切比雪夫距离 ≤ radius 即可交互 */
  radius: number;
  /** 每日可用次数 */
  dailyUses: number;
  /** 结算分支 */
  action: FacilityAction;
  /** 交互键的动词，用于提示文案 */
  verb: string;
  /** 固定产出（gather 用；多个则按当日第几次轮换） */
  yields?: ReadonlyArray<{ itemId: string; qty: number }>;
  /** craft：消耗什么、产出什么 */
  craft?: { needsKind: 'produce'; outItemId: string; outQty: number };
  /** 交互需要的前置物品（如渡口要鱼饵），缺了就给一句可执行的提示 */
  requires?: { itemId: string; name: string };
}

export const FACILITIES: readonly Facility[] = [
  {
    id: 'orchard',
    kind: 'orchard',
    name: '果园',
    x: 35,
    y: 8,
    radius: 5,
    dailyUses: 3,
    action: 'gather',
    verb: '采摘',
    yields: [{ itemId: WILD_IDS.berry, qty: 1 }],
  },
  {
    id: 'coop',
    kind: 'coop',
    name: '鸡舍',
    x: 34,
    y: 17,
    radius: 3,
    dailyUses: 2,
    action: 'gather',
    verb: '收蛋',
    yields: [{ itemId: WILD_IDS.egg, qty: 1 }],
  },
  {
    id: 'workshop',
    kind: 'workshop',
    name: '晒场',
    x: 44,
    y: 17,
    radius: 3,
    dailyUses: 2,
    action: 'craft',
    verb: '腌制',
    // 一份收成 → 一份酱菜。赚的是差价，代价是一天两次的机会
    craft: { needsKind: 'produce', outItemId: WILD_IDS.preserve, outQty: 1 },
  },
  {
    id: 'woods',
    kind: 'woods',
    name: '林间',
    x: 34,
    y: 50,
    radius: 7,
    dailyUses: 4,
    action: 'gather',
    verb: '拾取',
    // 轮换：同一片林子每天捡到的东西不一样，避免变成点四下按钮
    yields: [
      { itemId: WILD_IDS.mushroom, qty: 1 },
      { itemId: WILD_IDS.berry, qty: 1 },
      { itemId: WILD_IDS.mushroom, qty: 2 },
      { itemId: WILD_IDS.berry, qty: 2 },
    ],
  },
  {
    id: 'market',
    kind: 'market',
    name: '集市',
    x: 33,
    y: 60,
    radius: 4,
    dailyUses: 1,
    action: 'sell',
    verb: '出货',
  },
  {
    id: 'dock',
    kind: 'dock',
    name: '渡口',
    x: 34,
    y: 68,
    radius: 3,
    dailyUses: 2,
    action: 'gather',
    verb: '下网',
    yields: [{ itemId: FISH_ID, qty: 1 }],
    // 要鱼饵：不是白给，但比河边抛竿省事 —— 走远路换手感，两条钓鱼路径各有取舍
    requires: { itemId: BAIT_ID, name: '鱼饵' },
  },
];

/** 按编号取设施 */
export function facilityById(id: string): Facility | undefined {
  return FACILITIES.find((f) => f.id === id);
}
