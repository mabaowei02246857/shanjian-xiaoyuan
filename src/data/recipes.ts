import { BAIT_ID, MATERIAL_IDS } from './items';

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
  | { kind: 'toolUpgrade'; upgrade: 'watering' };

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
    id: 'bait',
    name: '鱼饵 ×3',
    desc: '不想跑村里找小满时，自己搓几团饵',
    cost: [{ itemId: MATERIAL_IDS.fiber, qty: 2 }],
    outcome: { kind: 'item', itemId: BAIT_ID, qty: 3 },
  },
];

/** 按编号取配方 */
export function recipeById(id: string): Recipe | undefined {
  return RECIPES.find((r) => r.id === id);
}
