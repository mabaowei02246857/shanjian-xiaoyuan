/**
 * 物品配置表。
 *
 * 数据层 —— 调整价格与命名只改这里，不动代码。
 * 种子价与作物售价的来源：立项文档《经济系统》。
 * 注：具体的平衡性调参是流程表任务 4.6 的工作，此处先给出可用值，
 *     并把「单个节气稳定耕种 8 格的收益不足以跨过 500 文门槛」作为调参依据。
 */

/** 物品类别：种子（买入）与收成（卖出） */
export type ItemKind = 'seed' | 'produce';

export interface ItemConfig {
  /** 物品编号，形如 seed:C01 / produce:C01 */
  id: string;
  kind: ItemKind;
  /** 所属作物编号 */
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

function seed(cropId: string, name: string, price: number): ItemConfig {
  return { id: seedId(cropId), kind: 'seed', cropId, name: `${name}种子`, price };
}

function produce(cropId: string, name: string, price: number): ItemConfig {
  return { id: produceId(cropId), kind: 'produce', cropId, name, price };
}

/**
 * 全部物品。每条作物对应「种子」与「收成」两件物品。
 * 种子价定在售价的约 30%，使单茬净收益为正但不宽裕 —— 给 4.6 调参留出空间。
 */
export const ITEMS: readonly ItemConfig[] = [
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
