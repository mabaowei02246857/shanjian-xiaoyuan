import { TILE } from '../config';
import { BAIT_ID, FISH_ID, MATERIAL_IDS, WILD_IDS } from './items';
import type { ToolId } from './tools';

/**
 * 六处设施 —— 它们是「多出来的地方有什么用」的答案。
 *
 * ## 为什么要有这张表
 *
 * 世界从 30 格加宽到 50 格、画了果园/鸡舍/林间/集市/晒场/渡口之后，
 * 如果它们只是一片画着树的草地，那这次加宽就只是「走得更久」而不是「有更多事可做」。
 * 这张表把每一处设施**能做什么、一天能做几次、给什么、要拿什么工具**写成数据，
 * 结算逻辑在 `systems/facilitySystem.ts`（纯逻辑、可单测）。
 *
 * ## 设计取向一：不种地也能过活，但不如种地
 *
 * 设施的日收益都低于同面积的成规模种植。它们存在的意义是
 * **给「今天不想种地」一个可选项**，以及给几条不同的日常节奏：
 * 想动手就去林间拾菌，想攒钱就晒菜，想换个手气就去渡口。
 * 若把设施收益做到高于种地，玩家会发现种地才是弯路 —— 那是设计事故。
 *
 * 2026-10-01 起：**「集市」设施已删除**。它原来的「一键清仓卖收成」与货郎摊
 * （按 E）的「全卖」重复 —— 卖出途径只该有一个，否则玩家要记三处入口。
 * 买卖统一走货郎（既买种子又卖收成/物资）；阿云的角色也从「代卖」改成
 * 「高价收购当日紧俏作物」（见 services.ts）。
 *
 * ## 设计取向二：产出物要**看得见**，而不是只有一块牌子
 *
 * 每处设施除了木牌，还会把自己能拿的东西**画在场景里**：果子挂在树上、
 * 蛋在鸡舍门口的草地上、蘑菇散在林间。牌子上写的是「今天还能做几次」，
 * 而产出物本身回答的是「这里有什么」——前者是信息，后者是动机。
 *
 * 采摘的交互因此改成**直接点那个果子**：不需要先读懂牌子、再走到某个抽象的点。
 * 摘掉之后果子变暗而不是消失 —— 玩家据此知道「这儿明天还会有」，
 * 而不是以为这块地废了。
 *
 * ## 设计取向三：设施与工具挂钩
 *
 * 每处设施声明的 `tool` 就是它需要的工具。工具不对时不结算、只提示
 * 「按 4 换成篮子」，与地块操作「工具不对活就干不了」是同一套模型 ——
 * 设施不该是这套规则之外的例外，否则玩家会以为工具栏只对农田有效。
 *
 * 本模块不依赖 Phaser，可被系统层、界面层与测试共用。
 */

export type FacilityKind = 'orchard' | 'coop' | 'workshop' | 'woods' | 'grove' | 'dock';

/** 交互的种类，决定结算走哪条分支 */
export type FacilityAction = 'gather' | 'craft' | 'sell';

/** 产出物的样子（对应 art.ts 里 makePickupTextures 生成的那套图标） */
export type PickupIcon = 'berry' | 'mushroom' | 'egg' | 'preserve' | 'fish';

/** 产出物在世界里的一个摆放点（世界像素坐标） */
export interface PickupSpot {
  x: number;
  y: number;
}

/** 格中心的世界像素坐标 —— 写摆放点时用它，比手算 32 的倍数可读 */
const at = (col: number, row: number): PickupSpot => ({
  x: (col + 0.5) * TILE,
  y: (row + 0.5) * TILE,
});

export interface Facility {
  id: string;
  kind: FacilityKind;
  /** 显示名 */
  name: string;
  /** 木牌画在哪一格 */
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
  /**
   * 交互需要手持的工具。缺了同样只提示不结算。
   * 不写 = 空手就能做（集市出货、晒场腌制都是「把东西交给地方」，不需要农具）。
   */
  tool?: ToolId;
  /**
   * 看得见的产出物：按当日剩余次数逐个点亮。
   * spots 的长度应当等于 dailyUses —— 有测试守着这条，
   * 否则会出现「牌子说还能采 3 次，树上只挂着 2 颗果子」这种自相矛盾。
   */
  visual?: { icon: PickupIcon; spots: ReadonlyArray<PickupSpot> };
  /**
   * 每个产出物要**敲几下**才拿到（2026-10-04）。
   *
   * 原来的交互是「站到设施范围内按空格，次数 −1」—— 那不是采果子和割草的区别，
   * 只是「点一下按钮」。玩家看不到自己在对哪个东西下手，也不需要瞄。
   *
   * 现在改成：**左键点那个具体的对象**，敲 hits 下它才消失。
   * 采果子/收蛋/拾菌是 1（伸手就摘，点了就没）；砍树是 3（要抡几下才倒）。
   *
   * 不写 = 1 下。
   */
  hits?: number;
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
    tool: 'basket',
    // 果子挂在果园最北那排三棵树的树冠上（树底在 y=192，树冠中心约在往上 56 px）
    visual: {
      icon: 'berry',
      spots: [
        { x: (32 + 0.5) * TILE, y: 192 - 56 },
        { x: (35 + 0.5) * TILE, y: 192 - 56 },
        { x: (38 + 0.5) * TILE, y: 192 - 56 },
      ],
    },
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
    tool: 'basket',
    // 蛋落在鸡舍两侧的草地上
    visual: { icon: 'egg', spots: [at(30, 17), at(36, 18)] },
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
    // 空手可做：腌菜要的是原料，不是农具
    visual: { icon: 'preserve', spots: [at(42, 16), at(45, 18)] },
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
    // 林子里要开路、要割，用镰刀而不是篮子
    tool: 'sickle',
    visual: {
      icon: 'mushroom',
      spots: [at(32, 43), at(36, 45), at(40, 47), at(34, 51)],
    },
  },
  {
    /**
     * 树林（2026-10-04）：砍树得木料。
     *
     * 加它的直接原因：木料连续两轮被报「没有获取方式」。清院子里的枯枝
     * 理论上能得木料，但枯枝只占农田 10%、一格一根、清完就没了 ——
     * **玩家遇不到，就等于不存在**。而「砍树」是人人都有的直觉，
     * 把木料放在一个明确的地方、给一件明确的工具，比指望玩家认出
     * 满地杂物里哪一种能用可靠得多。
     *
     * 平衡：每天 3 棵 × 4 份 = 12 份木料。修水车要 20 份，攒两天即可，
     * 不会变成「为了凑木头天天去砍树」的苦活。
     */
    id: 'grove',
    kind: 'grove',
    name: '树林',
    x: 47,
    y: 50,
    radius: 4,
    dailyUses: 3,
    action: 'gather',
    verb: '砍伐',
    yields: [{ itemId: MATERIAL_IDS.wood, qty: 4 }],
    // 砍树要斧头 —— 这是斧头唯一存在的理由
    tool: 'axe',
    visual: {
      icon: 'preserve',
      // 五棵树：走到哪棵点哪棵，每棵要砍 3 下才倒
      spots: [at(46, 44), at(48, 46), at(46, 50), at(48, 53), at(46, 55)],
    },
    // 砍树要抡几下才倒 —— 这一条就是「点一下按钮」与「砍树」的区别
    hits: 3,
  },
  {
    id: 'dock',
    kind: 'dock',
    name: '渡口',
    x: 34,
    y: 66,
    radius: 3,
    dailyUses: 2,
    action: 'gather',
    verb: '下网',
    yields: [{ itemId: FISH_ID, qty: 1 }],
    // 要鱼饵：不是白给，但比河边抛竿省事 —— 走远路换手感，两条钓鱼路径各有取舍
    requires: { itemId: BAIT_ID, name: '鱼饵' },
    tool: 'rod',
    visual: { icon: 'fish', spots: [at(32, 66), at(37, 68)] },
  },
];

/** 按编号取设施 */
export function facilityById(id: string): Facility | undefined {
  return FACILITIES.find((f) => f.id === id);
}
