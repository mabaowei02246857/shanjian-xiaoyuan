import { LIVESTOCK_IDS, MATERIAL_IDS, WILD_IDS } from './items';

/**
 * 畜牧档案（B3，阶段 1 系统层；阶段 3 补买动物 / 扩舍）。
 *
 * 本文件只放**确定性规则**：物种、产物、心情阈值、产出份数、买价与容量，
 * 以及不依赖 Phaser / 背包 / 时钟的纯函数。心情结算、投喂与跨日挂账在 systems/animalSystem.ts。
 *
 * 主人口径（2026-11-21 确认；2026-11-25 阶段 3 开启买动物与扩舍）：
 *  - 三种：鸡 / 猪 / 牛；猪出猪肉，牛出牛肉（不是牛奶）。
 *  - 喂养物分草料（基础）与精饲料（增益更高）两类。
 *  - 鸡每天先下一枚基础蛋（不喂也下，保证蛋窝每天刷新）；喂过且心情上佳
 *    次日再多一枚。猪 / 牛仍是喂了才产，心情高额外多产；不做随机。
 *  - 阶段 3：棚牌可花钱添购同类牲口；各棚有独立容量，可花钱扩舍到封顶。
 */

export type SpeciesId = 'chicken' | 'pig' | 'cow';

/** 一个物种的固定档案 */
export interface SpeciesDef {
  id: SpeciesId;
  /** 中文标签，播报与面板取用 */
  label: string;
  /** 产物物品编号（鸡复用既有鸡蛋） */
  productItemId: string;
  /** 喂过时次日的基础产出份数 */
  baseYield: number;
  /** true = 不喂也每天产基础份（鸡下蛋）；false = 必须昨日喂过 */
  dailyBase?: boolean;
  /** 心情达到该值时次日额外 +1 份 */
  bonusMood: number;
  /** 单只单日产出封顶份数 */
  cap: number;
  /** 开局只数（= 初始棚容量） */
  count: number;
  /** 整只卖掉时的售价（文）；高于单份产物，成年牲口才出栏 */
  sellPrice: number;
  /** 买入一只的价格（文）；阶段 3 棚牌购畜 */
  buyPrice: number;
  /** 初始棚容量（开局只数） */
  baseCapacity: number;
  /** 棚容量封顶（扩舍不可超过） */
  maxCapacity: number;
  /** 每次扩舍增加的容量 */
  expandStep: number;
  /** 一次扩舍的花费（文） */
  expandCost: number;
}

/** 心情区间 0~5 */
export const MOOD_MIN = 0;
export const MOOD_MAX = 5;

export const SPECIES: Readonly<Record<SpeciesId, SpeciesDef>> = {
  chicken: {
    id: 'chicken',
    label: '鸡',
    productItemId: WILD_IDS.egg,
    baseYield: 1,
    dailyBase: true,
    bonusMood: 4,
    cap: 2,
    count: 5,
    sellPrice: 30,
    buyPrice: 60,
    baseCapacity: 5,
    maxCapacity: 10,
    expandStep: 2,
    expandCost: 120,
  },
  pig: {
    id: 'pig',
    label: '猪',
    productItemId: LIVESTOCK_IDS.pork,
    baseYield: 1,
    bonusMood: 4,
    cap: 2,
    count: 1,
    sellPrice: 60,
    buyPrice: 150,
    baseCapacity: 1,
    maxCapacity: 4,
    expandStep: 1,
    expandCost: 180,
  },
  cow: {
    id: 'cow',
    label: '牛',
    productItemId: LIVESTOCK_IDS.beef,
    baseYield: 1,
    bonusMood: 4,
    cap: 2,
    count: 1,
    sellPrice: 90,
    buyPrice: 240,
    baseCapacity: 1,
    maxCapacity: 4,
    expandStep: 1,
    expandCost: 240,
  },
};

/** 全部物种（稳定顺序，遍历与测试用） */
export const SPECIES_IDS: readonly SpeciesId[] = ['chicken', 'pig', 'cow'];

/** 各喂养物给出的心情增益；登记在这里，后续加新饲料只改这张表 */
export const FEED_MOOD_GAIN: Readonly<Record<string, number>> = {
  [MATERIAL_IDS.hay]: 1,
  [MATERIAL_IDS.feed]: 2,
};

/** 心情钳制到 [MOOD_MIN, MOOD_MAX]；非法值回落到下限 */
export function clampMood(n: number): number {
  if (!Number.isFinite(n)) return MOOD_MIN;
  return Math.max(MOOD_MIN, Math.min(MOOD_MAX, Math.round(n)));
}

/** 心情档位（面板「生长情况」取用）：分欠佳 / 平常 / 上佳三档 */
export interface MoodTier {
  label: string;
  desc: string;
}

/** 按 0~5 心情取档位文案；非法心情按下限处理 */
export function moodTier(mood: number): MoodTier {
  const m = clampMood(mood);
  if (m <= 1) return { label: '欠佳', desc: '蔫蔫的，该加点料了' };
  if (m <= 3) return { label: '平常', desc: '状态一般，按时喂着就好' };
  return { label: '上佳', desc: '毛色光亮，长得壮实' };
}

/**
 * 牲口立绘的心情外观（2026-11-24）。
 *
 * 只做轻微色温、体态与呼吸节奏差异，让「欠佳 / 平常 / 上佳」在场景里一眼可辨；
 * 不改变站位、碰撞与右键距离判定。`tint = null` 表示恢复原画色。
 */
export interface MoodVisual {
  tint: number | null;
  alpha: number;
  scale: number;
  breathMs: number;
  breathAmp: number;
}

/** 按心情取立绘外观；阈值与 `moodTier` 保持一致 */
export function moodVisual(mood: number): MoodVisual {
  const m = clampMood(mood);
  if (m <= 1) {
    return { tint: 0x9fa9ad, alpha: 0.92, scale: 0.94, breathMs: 2200, breathAmp: 1.5 };
  }
  if (m <= 3) {
    return { tint: null, alpha: 1, scale: 1, breathMs: 1550, breathAmp: 3 };
  }
  return { tint: 0xffedc2, alpha: 1, scale: 1.04, breathMs: 1200, breathAmp: 4.5 };
}

/** 某喂养物的心情增益；不是喂养物返回 0 */
export function moodGainForFeed(itemId: string): number {
  return FEED_MOOD_GAIN[itemId] ?? 0;
}

/** 是不是可用来喂牲口的物品 */
export function isFeedItem(itemId: string): boolean {
  return moodGainForFeed(itemId) > 0;
}

/**
 * 次日产出份数（纯函数）。
 *
 * - 鸡（dailyBase）：每天先给基础份；昨日喂过且心情达标，再加 1 份；
 * - 猪 / 牛：昨日没喂 → 歇一天，0 份；喂过 → 基础份 + 心情达标额外 1 份；
 * - 统一按物种 cap 封顶。
 */
export function yieldFor(def: SpeciesDef, mood: number, fedYesterday: boolean): number {
  const base = def.dailyBase || fedYesterday ? def.baseYield : 0;
  if (base <= 0) return 0;
  const bonus = fedYesterday && mood >= def.bonusMood ? 1 : 0;
  return Math.min(def.cap, base + bonus);
}

/** 动物实例编号：`chicken-1` / `pig-1` / `cow-1` … */
export function animalId(species: SpeciesId, index: number): string {
  return `${species}-${index + 1}`;
}

/** 一只动物的静态引用（不含运行时状态） */
export interface AnimalRef {
  id: string;
  species: SpeciesId;
  /** 同物种内的序号（0 起） */
  index: number;
}

/** 开局全部动物实例（按物种表顺序展开） */
export function allAnimals(): AnimalRef[] {
  const out: AnimalRef[] = [];
  for (const sid of SPECIES_IDS) {
    const def = SPECIES[sid];
    for (let i = 0; i < def.count; i += 1) {
      out.push({ id: animalId(sid, i), species: sid, index: i });
    }
  }
  return out;
}

/** 取物种档案；找不到时抛错，让拼错编号尽早暴露 */
export function speciesDef(id: SpeciesId): SpeciesDef {
  return SPECIES[id];
}
