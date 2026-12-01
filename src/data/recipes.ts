import { BAIT_ID, FISH_ID, LIVESTOCK_IDS, MATERIAL_IDS, PROCESSED_IDS, WILD_IDS, produceId } from './items';

/**
 * 制造配方（需求 13）—— 数据层，只描述「用什么换什么」。
 *
 * 结算逻辑在 systems/craftSystem.ts：先校验全部材料，再一次性扣减，
 * 与买卖一样做成原子操作（不会出现「材料扣了东西没到手」）。
 *
 * 配方设计的取向：**原料全部来自本来就有的动作**（清杂草/搬石头/拾枯枝），
 * 于是制造系统不需要新增一整套采集玩法，而是给日常劳作加了一层「攒着有用」
 * 的长线目标 —— 这也是「收集循环」在原型阶段的落点。
 */

/** 产物的两种形态：给物品，或升级某项能力 */
export type CraftOutcome =
  | { kind: 'item'; itemId: string; qty: number }
  | { kind: 'capacity'; slots: number }
  | { kind: 'toolUpgrade'; upgrade: 'watering' | 'hoe' | 'sickle' | 'axe' };

export interface Recipe {
  id: string;
  /** 显示名 */
  name: string;
  /** 一句话说明「造出来能做什么」 */
  desc: string;
  /** 材料清单 */
  cost: ReadonlyArray<{ itemId: string; qty: number }>;
  /** 产物 */
  outcome: CraftOutcome;
}

export const RECIPES: readonly Recipe[] = [
  {
    id: 'crate',
    name: '木箱',
    desc: '背包 +8 格（可以重复造，越攒越宽裕）',
    cost: [
      { itemId: MATERIAL_IDS.wood, qty: 3 },
      { itemId: MATERIAL_IDS.stone, qty: 2 },
    ],
    outcome: { kind: 'capacity', slots: 8 },
  },
  {
    id: 'big-can',
    name: '大号水壶',
    desc: '浇水一次浇满周围 3×3 的地（省下大量来回走动）',
    cost: [
      { itemId: MATERIAL_IDS.wood, qty: 2 },
      { itemId: MATERIAL_IDS.stone, qty: 2 },
    ],
    outcome: { kind: 'toolUpgrade', upgrade: 'watering' },
  },
  {
    id: 'wide-hoe',
    name: '宽刃锄头',
    desc: '翻地一次翻满周围 3×3 的地',
    cost: [
      { itemId: MATERIAL_IDS.wood, qty: 2 },
      { itemId: MATERIAL_IDS.stone, qty: 2 },
    ],
    outcome: { kind: 'toolUpgrade', upgrade: 'hoe' },
  },
  {
    id: 'wide-sickle',
    name: '宽刃镰刀',
    desc: '除草 / 清枯苗一次扫满周围 3×3',
    cost: [
      { itemId: MATERIAL_IDS.fiber, qty: 3 },
      { itemId: MATERIAL_IDS.wood, qty: 1 },
    ],
    outcome: { kind: 'toolUpgrade', upgrade: 'sickle' },
  },
  {
    id: 'sharp-axe',
    name: '锋利斧头',
    desc: '砍树更省力：树木敲 3 下即倒（原 5 下）',
    cost: [
      { itemId: MATERIAL_IDS.wood, qty: 3 },
      { itemId: MATERIAL_IDS.stone, qty: 1 },
    ],
    outcome: { kind: 'toolUpgrade', upgrade: 'axe' },
  },
  {
    id: 'bait',
    name: '鱼饵 ×3',
    desc: '不想跑村里找小满时，自己搓几团饵',
    cost: [{ itemId: MATERIAL_IDS.fiber, qty: 2 }],
    outcome: { kind: 'item', itemId: BAIT_ID, qty: 3 },
  },
  {
    id: 'tofu',
    name: '豆腐',
    desc: '1 份黄豆磨制，比原豆值钱',
    cost: [{ itemId: produceId('C03'), qty: 1 }],
    outcome: { kind: 'item', itemId: PROCESSED_IDS.tofu, qty: 1 },
  },
  {
    id: 'chili-dried',
    name: '干辣椒',
    desc: '1 份辣椒晒制，耐存价高',
    cost: [{ itemId: produceId('C06'), qty: 1 }],
    outcome: { kind: 'item', itemId: PROCESSED_IDS.chiliDried, qty: 1 },
  },
  {
    id: 'jam',
    name: '果酱',
    desc: '1 份山果熬煮，酸甜耐存',
    cost: [{ itemId: WILD_IDS.berry, qty: 1 }],
    outcome: { kind: 'item', itemId: PROCESSED_IDS.jam, qty: 1 },
  },
  {
    id: 'fish-dried',
    name: '鱼干',
    desc: '1 份鲜鱼风干，便于存放',
    cost: [{ itemId: FISH_ID, qty: 1 }],
    outcome: { kind: 'item', itemId: PROCESSED_IDS.fishDried, qty: 1 },
  },
  {
    id: 'ham',
    name: '火腿',
    desc: '1 份猪肉腌熏深加工，耐存价高（阶段 3）',
    cost: [{ itemId: LIVESTOCK_IDS.pork, qty: 1 }],
    outcome: { kind: 'item', itemId: PROCESSED_IDS.ham, qty: 1 },
  },
  {
    id: 'livestock-hay',
    name: '草料',
    desc: '喂牲口的基础口粮，2 份纤维搓 1 份',
    cost: [{ itemId: MATERIAL_IDS.fiber, qty: 2 }],
    outcome: { kind: 'item', itemId: MATERIAL_IDS.hay, qty: 1 },
  },
  {
    id: 'livestock-feed',
    name: '精饲料',
    desc: '1 份玉米磨成精料，比草料更合牲口胃口',
    cost: [{ itemId: produceId('C04'), qty: 1 }],
    outcome: { kind: 'item', itemId: MATERIAL_IDS.feed, qty: 1 },
  },
];

/** 按编号取配方 */
export function recipeById(id: string): Recipe | undefined {
  return RECIPES.find((r) => r.id === id);
}
