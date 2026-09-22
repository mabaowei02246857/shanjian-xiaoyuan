/**
 * 物品配置表。
 *
 * 数据层 —— 调整价格与命名只改这里，不动代码。
 * 种子价与作物售价的来源：立项文档《经济系统》。
 * 注：具体的平衡性调参是流程表任务 4.6 的工作，此处先给出可用值，
 *     并把「单个节气稳定耕种 8 格的收益不足以跨过 500 文门槛」作为调参依据。
 */

/** 物品类别：种子（买入）、收成（卖出）、鱼饵（钓鱼消耗品）、物资（制造原料） */
export type ItemKind = 'seed' | 'produce' | 'bait' | 'material';

export interface ItemConfig {
  /** 物品编号，形如 seed:C01 / produce:C01 / bait:bait */
  id: string;
  kind: ItemKind;
  /** 所属作物编号；非作物物品（鱼饵、鱼）用自定名 */
  cropId: string;
  /** 显示名 */
  name: string;
  /** 种子为买入价，收成为卖出价（单位：文） */
  price: number;
}

/** 由作物编号构造种子物品编号 */
export const seedId = (cropId: string): string => `seed:${cropId}`;

/** 由作物编号构造收成物品编号 */
export const produceId = (cropId: string): string => `produce:${cropId}`;

/** 鱼饵物品编号（钓鱼的消耗品，向小满购买） */
export const BAIT_ID = 'bait:bait';

/** 鱼的物品编号（钓鱼的产出，可卖给货郎） */
export const FISH_ID = 'produce:fish';

/** 制造物资（需求 13）：清理院子里的杂物即得，是「捡到的回报」的一部分 */
export const MATERIAL_IDS = {
  /** 纤维：割杂草得到 */
  fiber: 'material:fiber',
  /** 石料：搬石块得到 */
  stone: 'material:stone',
  /** 木料：拾枯枝得到 */
  wood: 'material:wood',
} as const;

function seed(cropId: string, name: string, price: number): ItemConfig {
  return { id: seedId(cropId), kind: 'seed', cropId, name: `${name}种子`, price };
}

function produce(cropId: string, name: string, price: number): ItemConfig {
  return { id: produceId(cropId), kind: 'produce', cropId, name, price };
}

/**
 * 作物物品。每条作物对应「种子」与「收成」两件物品。
 * 种子价定在售价的约 30%，使单茬净收益为正但不宽裕 —— 给 4.6 调参留出空间。
 */
const ITEM_LIST: readonly ItemConfig[] = [
  seed('C01', '黄瓜', 4),
  seed('C02', '番茄', 6),
  seed('C03', '黄豆', 5),
  seed('C04', '玉米', 8),
  seed('C05', '茄子', 7),
  seed('C06', '辣椒', 7),
  seed('C07', '南瓜', 11),
  seed('C08', '丝瓜', 6),
  seed('C09', '花生', 9),
  seed('C10', '甘薯', 12),
  seed('C11', '萝卜', 5),
  seed('C12', '白菜', 7),

  produce('C01', '黄瓜', 12),
  produce('C02', '番茄', 20),
  produce('C03', '黄豆', 16),
  produce('C04', '玉米', 28),
  produce('C05', '茄子', 24),
  produce('C06', '辣椒', 22),
  produce('C07', '南瓜', 36),
  produce('C08', '丝瓜', 20),
  produce('C09', '花生', 30),
  produce('C10', '甘薯', 40),
  produce('C11', '萝卜', 18),
  produce('C12', '白菜', 22),
];

/** 非作物物品（鱼饵 / 鱼）。与 ITEMS 分开列，避免和「每作物一对」的惯例混淆 */
const MISC_ITEMS: readonly ItemConfig[] = [
  // 鱼饵：钓鱼的消耗品，向小满买（5 文）。不可卖出（收成才卖）
  { id: BAIT_ID, kind: 'bait', cropId: 'bait', name: '鱼饵', price: 5 },
  // 鲜鱼：钓鱼的产出，货郎按牌价收 —— 种田之外的第二条收入线
  { id: FISH_ID, kind: 'produce', cropId: 'fish', name: '鲜鱼', price: 12 },

  // 三种制造物资（需求 13）。price 只用于文案展示与保险卖出，
  // 它们的主用途是「留着造东西」——制造系统按它们结算配方
  { id: MATERIAL_IDS.fiber, kind: 'material', cropId: 'material', name: '纤维', price: 3 },
  { id: MATERIAL_IDS.stone, kind: 'material', cropId: 'material', name: '石料', price: 4 },
  { id: MATERIAL_IDS.wood, kind: 'material', cropId: 'material', name: '木料', price: 5 },
];

/** 全部物品（作物对 + 鱼饵/鱼）。 */
export const ITEMS: readonly ItemConfig[] = [...ITEM_LIST, ...MISC_ITEMS];

/** 按编号索引 */
export const ITEM_BY_ID: ReadonlyMap<string, ItemConfig> = new Map(ITEMS.map((i) => [i.id, i]));

/** 物品取配置，取不到时抛错而不是返回 undefined —— 让拼错编号尽早暴露 */
export function requireItem(id: string): ItemConfig {
  const found = ITEM_BY_ID.get(id);
  if (!found) throw new Error(`未找到物品配置：${id}`);
  return found;
}

/** 某作物的种子物品 */
export function seedItemOf(cropId: string): ItemConfig {
  return requireItem(seedId(cropId));
}

/** 某作物的收成物品 */
export function produceItemOf(cropId: string): ItemConfig {
  return requireItem(produceId(cropId));
}
