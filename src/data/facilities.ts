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
  /**
   * visual.spots 里**哪几个是树**（点位序号，2026-10-04 合并林间与树林后新增）。
   *
   * 合并成一片林子后，「哪些东西要砍、哪些是捡的」不能再靠「站在哪个地块」表达，
   * 改成**看手上拿的是什么工具**：
   *   - 拿斧头 → 只有树可操作，敲 3 下才倒，给木料
   *   - 拿镰刀/篮子 → 菌丛与果子可摘，敲 1 下
   *   - 空手 → 给一句可执行提示
   *
   * 写出来是为了让系统层与画面层对「哪几个是树」有**同一份数据**，
   * 而不是各写一个硬编码的下标（那种必然会对不上）。
   */
  woodSpots?: readonly number[];
  /**
   * 操作「必须站多近」（格，2026-04 新增）。
   *
   * 玩家要求「必须站在操作对象旁边才能操作」—— 这是对的，走位是核心玩法。
   * 但**不是所有对象都贴在脚边**：果子的可交互点挂在树冠上（离地约 136 px），
   * 用统一的一格去量会误判成「太远了」，而那棵树明明就在玩家面前。
   *
   * 所以这个值由数据自己声明：林子里的东西贴地（1 格），
   * 树上的果子挂高处（5 格 ≈ 树冠到地面的距离）。
   * **判定的对象是「树在哪」而不是「画面上那个点在哪」** ——
   * 玩家站在树下就该能摘到树上的果子。
   * 不写 = 1。
   */
  reach?: number;
  /**
   * 拿什么工具能采这处设施（2026-10-04 合并后新增）。
   * 多个工具都可采时，产出由 use() 里的分流决定（斧头 → 木料，其余 → 林间产出）。
   */
  tools?: readonly ToolId[];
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
    // 果子的可交互点在树冠上，离地约 136 px（4.25 格），所以半径给到 5 格。
    // 不然玩家站在树下正中央反而会被判「太远」——
    // 判定要按**树在哪**而不是按「画面上那个点在哪」
    reach: 5,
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
    /**
     * 树林（2026-10-04 合并）：捡菌 + 伐木，同一片林子。
     *
     * 原来这里是两处设施 ——「林间」（镰刀拾菌，4 次/天）与「树林」（斧头伐木，3 次/天），
     * 地块也分成相邻的两块、中间还刻意用深色地面分界。试玩的反馈是**分不清**：
     * 两处的操作一模一样（走过去、点、拿走），玩家却要理解「这里捡、那里砍」，
     * 而屏幕上也看不出来有区别。
     *
     * 合成一处之后，「林子里能捡菌、也能伐木」是自明的，
     * 区别体现在**手上的工具**上 —— 拿镰刀点是捡，拿斧头点是砍。
     * 这比用地面颜色/区域来表达「这片干什么」更贴近真实操作：
     * 玩家手上拿的东西决定他能干什么，而不是他站在哪块地上。
     */
    id: 'woods',
    kind: 'woods',
    name: '树林',
    x: 40,
    y: 49,
    // 半径覆盖整片林子：站进林子里随便一处都能点到手边的对象
    radius: 8,
    dailyUses: 5,
    action: 'gather',
    verb: '采集',
    // 轮换产出：捡菌、采果交替，避免连点五下拿到一样的
    yields: [
      { itemId: WILD_IDS.mushroom, qty: 1 },
      { itemId: MATERIAL_IDS.wood, qty: 4 },
      { itemId: WILD_IDS.berry, qty: 1 },
      { itemId: MATERIAL_IDS.wood, qty: 4 },
      { itemId: WILD_IDS.mushroom, qty: 2 },
    ],
    // 工具不再是「整处设施的门槛」，而是「决定采什么」：
    // 拿斧头进林子砍树、拿镰刀或篮子捡菌，空手进来给一句可执行的提示。
    // 这么设计是因为合并成一片之后，用「站在哪块地」来表达区别已经不可行了。
    tools: ['sickle', 'basket', 'axe'],
    // 第 4、5 个点位是树：拿斧头点它们要砍 3 下才倒
    woodSpots: [3, 4],
    visual: {
      icon: 'mushroom',
      // 5 个可采点：3 处菌丛 + 2 棵可砍的树。玩家点哪个就采哪个，
      // 树要砍 3 下才倒（下面的 woodSpots 标出哪几个是树）
      //
      // 🔴 沿主走道铺开，**相邻间距 3.6 格**（2026-10-04）。
      // 原来 5 个点散在 13×8 的范围里、最远隔 14.8 格，而林子有 20×17 格 ——
      // 玩家进林子随便走一步，按空格得到的回复就是「附近没有」，
      // 而牌子明明写着还剩 4 次。反馈像「次数判断错了」，其实是点位太稀疏。
      // 现在最远的两点也只隔 4.5 格，走三四步必能碰到下一件。
      spots: [at(33, 44), at(36, 46), at(39, 48), at(42, 50), at(45, 52)],
    },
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
