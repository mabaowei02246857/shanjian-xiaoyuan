import {
  ITEM_BY_ID,
  PROCESSED_IDS,
  WILD_IDS,
  baseProduceId,
  produceId,
} from './items';

/**
 * 送礼喜好（A4）。借鉴星露谷的「最爱 / 喜欢 / 普通」三档口味。
 *
 * 与交谈（TALK_GAIN=5）的相对关系：送对最爱(8)高于闲聊，普通礼物(2)低于闲聊，
 * 让「挑对礼物」成为比反复串门更高效、也更有针对性的好感来源。
 *
 * 喜好按**基础物品编号**登记；品质派生条目（`#silver/#gold`）归一化后匹配同一基础作物，
 * 送优质/极品收成与送普通收成记同一口味，不在喜好表里重复列品质编号。
 */

/** 送礼口味：最爱 / 喜欢 / 普通 / 不宜赠送 */
export type GiftTaste = 'loved' | 'liked' | 'neutral' | 'rejected';

/** 各口味对应的内部好感点数（阶段制，对外仍只展示阶段） */
export const GIFT_GAIN: Record<Exclude<GiftTaste, 'rejected'>, number> = {
  loved: 8,
  liked: 4,
  neutral: 2,
};

/** 每位 NPC 的最爱物品（基础编号） */
const LOVED: Readonly<Record<string, readonly string[]>> = {
  // 陈伯：农事老把式，偏爱高产大田作物（玉米 / 南瓜 / 甘薯）
  N01: [produceId('C04'), produceId('C07'), produceId('C10')],
  // 阿云：行商，偏爱能转手的加工品
  N02: [
    PROCESSED_IDS.tofu,
    PROCESSED_IDS.chiliDried,
    PROCESSED_IDS.jam,
    WILD_IDS.preserve,
    PROCESSED_IDS.fishDried,
  ],
  // 小满：邻家小孩，偏爱甜软的野果与鸡蛋
  N03: [WILD_IDS.berry, WILD_IDS.egg],
};

/** 每位 NPC 的喜欢物品（基础编号） */
const LIKED: Readonly<Record<string, readonly string[]>> = {
  N01: [produceId('C03'), produceId('C09'), produceId('C13')],
  N02: [WILD_IDS.berry, produceId('C10')],
  N03: [WILD_IDS.mushroom, produceId('C02')],
};

/**
 * 判定某物品送给某 NPC 的口味。
 * 种子 / 鱼饵 / 物资不属于收成，不可赠送；未知物品同样拒绝。
 * 鲜鱼可送但不在任何喜好表内，记普通。
 */
export function giftTaste(npcId: string, itemId: string): GiftTaste {
  const item = ITEM_BY_ID.get(itemId);
  if (!item) return 'rejected';
  if (item.kind !== 'produce') return 'rejected';

  const base = baseProduceId(itemId);
  if (LOVED[npcId]?.includes(base)) return 'loved';
  if (LIKED[npcId]?.includes(base)) return 'liked';
  return 'neutral';
}
