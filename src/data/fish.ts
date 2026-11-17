/**
 * 鱼种表（v2 改造 N12 FishJournal 的数据层 + N16 钓鱼鱼种池）。
 *
 * 课程版目标 8 种鱼（方案 12.2「八种鱼与基础鱼类图鉴」）。鱼种由
 * **水域 / 天气 / 节气**共同筛选（方案 7.2），稀有度只影响权重，
 * 不影响「是否咬钩」——咬钩与否由第一段抛准决定（方案 7.1）。
 *
 * 注：具体鱼名与出现条件是内容项，若后续设计冻结调整，只改本表，
 * 系统层（fishJournalSystem / fishingSystem）无需改动。
 */

import type { SeasonId } from '../types/game';
import type { WeatherType } from './weather';

/** 稀有度：普通 / 少见 / 稀有 */
export type FishRarity = 'common' | 'uncommon' | 'rare';

/** 可钓水域（浅水 / 中段 / 深水） */
export type FishZone = 'shallow' | 'mid' | 'deep';

/** 一条鱼种定义 */
export interface FishDef {
  id: string;
  /** 鱼名（图鉴展示） */
  name: string;
  rarity: FishRarity;
  /** 出现水域；空数组表示不限 */
  zones: readonly FishZone[];
  /** 限定出现的天气；不填表示不限 */
  weathers?: readonly WeatherType[];
  /** 限定出现的节气；不填表示不限 */
  seasons?: readonly SeasonId[];
  /** 单位重量文案（图鉴展示用，不做数值结算） */
  sizeHint?: string;
}

/** 课程版八种鱼 */
export const FISHES: readonly FishDef[] = [
  { id: 'F01', name: '鲫鱼', rarity: 'common', zones: ['shallow', 'mid'], sizeHint: '巴掌大' },
  { id: 'F02', name: '白条', rarity: 'common', zones: ['shallow'], sizeHint: '细长一拃' },
  { id: 'F03', name: '鲤鱼', rarity: 'common', zones: ['mid', 'deep'], sizeHint: '两三斤' },
  { id: 'F04', name: '草鱼', rarity: 'common', zones: ['mid'], sizeHint: '沉甸甸' },
  { id: 'F05', name: '鳊鱼', rarity: 'uncommon', zones: ['mid', 'deep'], sizeHint: '宽身' },
  { id: 'F06', name: '鲈鱼', rarity: 'uncommon', zones: ['deep'], weathers: ['rain', 'cloudy'], sizeHint: '背鳍扎手' },
  { id: 'F07', name: '鳜鱼', rarity: 'rare', zones: ['deep'], seasons: ['bailu', 'qiufen'], sizeHint: '花纹好看' },
  { id: 'F08', name: '河虾', rarity: 'uncommon', zones: ['shallow'], seasons: ['xiazhi', 'xiaoshu'], sizeHint: '一捧' },
];

/** 按 id 查鱼种；查不到返回 undefined */
export function fishById(id: string): FishDef | undefined {
  return FISHES.find((f) => f.id === id);
}

/** 稀有度中文名（图鉴展示） */
export const RARITY_LABEL: Record<FishRarity, string> = {
  common: '普通',
  uncommon: '少见',
  rare: '稀有',
};

/** 稀有度展示色（图鉴里的鱼名） */
export const RARITY_COLOR: Record<FishRarity, number> = {
  common: 0xd8d8c8,
  uncommon: 0x8ecae6,
  rare: 0xd1a24b,
};

/** 水域中文名 */
export const ZONE_LABEL: Record<FishZone, string> = {
  shallow: '浅水',
  mid: '中段',
  deep: '深水',
};

/** 天气中文名（只用于图鉴的条件描述） */
const WEATHER_LABEL: Record<WeatherType, string> = {
  sunny: '晴',
  cloudy: '阴',
  rain: '雨',
};

/**
 * 一条鱼的出现条件文案：水域 ｜ 限定天气 ｜ 限定节气，最多三段。
 * 图鉴界面直接用它，避免界面层自己拼条件、拼错口径。
 */
export function fishConditionText(fish: FishDef, seasonName: (id: SeasonId) => string): string {
  const parts: string[] = [];
  parts.push(fish.zones.length > 0 ? fish.zones.map((z) => ZONE_LABEL[z]).join('·') : '不限水域');
  if (fish.weathers?.length) parts.push(fish.weathers.map((w) => WEATHER_LABEL[w]).join('/') + '天');
  if (fish.seasons?.length) parts.push(fish.seasons.map((s) => seasonName(s)).join('·'));
  return parts.join(' ｜ ');
}

/** 稀有度权重（只影响鱼种抽取，不影响咬钩） */
export const RARITY_WEIGHT: Record<FishRarity, number> = {
  common: 6,
  uncommon: 3,
  rare: 1,
};

/**
 * 按环境筛选当前水域可能出现的鱼。
 *
 * 规则（方案 7.2）：水域必须匹配；鱼种若限定天气/节气，则当前值必须在其中。
 */
export function fishCandidates(
  zone: FishZone,
  weather: WeatherType,
  season: SeasonId,
): readonly FishDef[] {
  return FISHES.filter((fish) => {
    if (fish.zones.length > 0 && !fish.zones.includes(zone)) return false;
    if (fish.weathers && fish.weathers.length > 0 && !fish.weathers.includes(weather)) return false;
    if (fish.seasons && fish.seasons.length > 0 && !fish.seasons.includes(season)) return false;
    return true;
  });
}
