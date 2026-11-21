/**
 * 作物 AI 插画资源表（2026-11-20）。
 *
 * 农田五阶段植株、种子袋与成品图标均为豆包生成的手绘扁平插画（粗深褐描边、
 * 赛璐璐平涂、透明底），与院子里的树、农具、NPC 同一套语言。
 *
 * 接入方式沿用 propArt：?inline 打进 JS，开发版与单文件离线版共用；
 * preload 加载，create 里统一切 LINEAR 过滤。纹理缺失（单文件打包遗漏 /
 * 加载失败）时，crop.ts 的程序化方块像素纹理作为回退。
 *
 * 植株纹理与程序化纹理同为 32×32，精灵缩放与成熟呼吸脉动无需改动。
 *
 * 阶段分工：seed（刚播下的种子）与 wilted（枯萎株）跨品种形态几乎一致，
 * 各用一张通用图复用全部 15 个品种；sprout / growing / mature 按品种出专属图。
 *
 * 2026-11-21 重制：原素材是 32×32、线条糊成一团；这一版全部按 96×96 重出
 * （手绘扁平、三阶段专属造型、去背），游戏里按 48 世界像素显示（见 FarmScene
 * 的 CROP_ART_SIZE），正好抵掉相机 2 倍缩放，线条不再发虚。
 * 同时补上 C15 小麦的植株三阶段、种子袋与成品图标。
 */
import type { CropStage } from '../../types/game';

/** 植株插画的画布边长（像素）。显示尺寸由 FarmScene 决定，两者都不等于 TILE */
export const CROP_ART_PX = 96;

import crop_C01_growingUrl from '../../assets/crops/crop-C01-growing.png?inline';
import crop_C01_matureUrl from '../../assets/crops/crop-C01-mature.png?inline';
import crop_C01_sproutUrl from '../../assets/crops/crop-C01-sprout.png?inline';
import crop_C02_growingUrl from '../../assets/crops/crop-C02-growing.png?inline';
import crop_C02_matureUrl from '../../assets/crops/crop-C02-mature.png?inline';
import crop_C02_sproutUrl from '../../assets/crops/crop-C02-sprout.png?inline';
import crop_C03_growingUrl from '../../assets/crops/crop-C03-growing.png?inline';
import crop_C03_matureUrl from '../../assets/crops/crop-C03-mature.png?inline';
import crop_C03_sproutUrl from '../../assets/crops/crop-C03-sprout.png?inline';
import crop_C04_growingUrl from '../../assets/crops/crop-C04-growing.png?inline';
import crop_C04_matureUrl from '../../assets/crops/crop-C04-mature.png?inline';
import crop_C04_sproutUrl from '../../assets/crops/crop-C04-sprout.png?inline';
import crop_C05_growingUrl from '../../assets/crops/crop-C05-growing.png?inline';
import crop_C05_matureUrl from '../../assets/crops/crop-C05-mature.png?inline';
import crop_C05_sproutUrl from '../../assets/crops/crop-C05-sprout.png?inline';
import crop_C06_growingUrl from '../../assets/crops/crop-C06-growing.png?inline';
import crop_C06_matureUrl from '../../assets/crops/crop-C06-mature.png?inline';
import crop_C06_sproutUrl from '../../assets/crops/crop-C06-sprout.png?inline';
import crop_C07_growingUrl from '../../assets/crops/crop-C07-growing.png?inline';
import crop_C07_matureUrl from '../../assets/crops/crop-C07-mature.png?inline';
import crop_C07_sproutUrl from '../../assets/crops/crop-C07-sprout.png?inline';
import crop_C08_growingUrl from '../../assets/crops/crop-C08-growing.png?inline';
import crop_C08_matureUrl from '../../assets/crops/crop-C08-mature.png?inline';
import crop_C08_sproutUrl from '../../assets/crops/crop-C08-sprout.png?inline';
import crop_C09_growingUrl from '../../assets/crops/crop-C09-growing.png?inline';
import crop_C09_matureUrl from '../../assets/crops/crop-C09-mature.png?inline';
import crop_C09_sproutUrl from '../../assets/crops/crop-C09-sprout.png?inline';
import crop_C10_growingUrl from '../../assets/crops/crop-C10-growing.png?inline';
import crop_C10_matureUrl from '../../assets/crops/crop-C10-mature.png?inline';
import crop_C10_sproutUrl from '../../assets/crops/crop-C10-sprout.png?inline';
import crop_C11_growingUrl from '../../assets/crops/crop-C11-growing.png?inline';
import crop_C11_matureUrl from '../../assets/crops/crop-C11-mature.png?inline';
import crop_C11_sproutUrl from '../../assets/crops/crop-C11-sprout.png?inline';
import crop_C12_growingUrl from '../../assets/crops/crop-C12-growing.png?inline';
import crop_C12_matureUrl from '../../assets/crops/crop-C12-mature.png?inline';
import crop_C12_sproutUrl from '../../assets/crops/crop-C12-sprout.png?inline';
import crop_C13_growingUrl from '../../assets/crops/crop-C13-growing.png?inline';
import crop_C13_matureUrl from '../../assets/crops/crop-C13-mature.png?inline';
import crop_C13_sproutUrl from '../../assets/crops/crop-C13-sprout.png?inline';
import crop_C14_growingUrl from '../../assets/crops/crop-C14-growing.png?inline';
import crop_C14_matureUrl from '../../assets/crops/crop-C14-mature.png?inline';
import crop_C14_sproutUrl from '../../assets/crops/crop-C14-sprout.png?inline';
import crop_C15_growingUrl from '../../assets/crops/crop-C15-growing.png?inline';
import crop_C15_matureUrl from '../../assets/crops/crop-C15-mature.png?inline';
import crop_C15_sproutUrl from '../../assets/crops/crop-C15-sprout.png?inline';
import crop_seed_commonUrl from '../../assets/crops/crop-seed-common.png?inline';
import crop_wilted_commonUrl from '../../assets/crops/crop-wilted-common.png?inline';
import produce_C01Url from '../../assets/crops/produce-C01.png?inline';
import produce_C02Url from '../../assets/crops/produce-C02.png?inline';
import produce_C03Url from '../../assets/crops/produce-C03.png?inline';
import produce_C04Url from '../../assets/crops/produce-C04.png?inline';
import produce_C05Url from '../../assets/crops/produce-C05.png?inline';
import produce_C06Url from '../../assets/crops/produce-C06.png?inline';
import produce_C07Url from '../../assets/crops/produce-C07.png?inline';
import produce_C08Url from '../../assets/crops/produce-C08.png?inline';
import produce_C09Url from '../../assets/crops/produce-C09.png?inline';
import produce_C10Url from '../../assets/crops/produce-C10.png?inline';
import produce_C11Url from '../../assets/crops/produce-C11.png?inline';
import produce_C12Url from '../../assets/crops/produce-C12.png?inline';
import produce_C13Url from '../../assets/crops/produce-C13.png?inline';
import produce_C14Url from '../../assets/crops/produce-C14.png?inline';
import produce_C15Url from '../../assets/crops/produce-C15.png?inline';
import seed_C01Url from '../../assets/crops/seed-C01.png?inline';
import seed_C02Url from '../../assets/crops/seed-C02.png?inline';
import seed_C03Url from '../../assets/crops/seed-C03.png?inline';
import seed_C04Url from '../../assets/crops/seed-C04.png?inline';
import seed_C05Url from '../../assets/crops/seed-C05.png?inline';
import seed_C06Url from '../../assets/crops/seed-C06.png?inline';
import seed_C07Url from '../../assets/crops/seed-C07.png?inline';
import seed_C08Url from '../../assets/crops/seed-C08.png?inline';
import seed_C09Url from '../../assets/crops/seed-C09.png?inline';
import seed_C10Url from '../../assets/crops/seed-C10.png?inline';
import seed_C11Url from '../../assets/crops/seed-C11.png?inline';
import seed_C12Url from '../../assets/crops/seed-C12.png?inline';
import seed_C13Url from '../../assets/crops/seed-C13.png?inline';
import seed_C14Url from '../../assets/crops/seed-C14.png?inline';
import seed_C15Url from '../../assets/crops/seed-C15.png?inline';

export interface CropArtAsset {
  key: string;
  url: string;
}

/** 播种阶段通用图（松土 + 一粒种子）：14 个品种共用 */
const SEED_COMMON: CropArtAsset = { key: 'sjy-cropimg-seed-common', url: crop_seed_commonUrl };
/** 枯萎阶段通用图（枯黄萎蔫株）：14 个品种共用 */
const WILTED_COMMON: CropArtAsset = { key: 'sjy-cropimg-wilted-common', url: crop_wilted_commonUrl };

/** 植株插画：cropId → 阶段 → 素材 */
export const CROP_ART: Record<string, Record<CropStage, CropArtAsset>> = {
  C01: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C01-sprout', url: crop_C01_sproutUrl },
    growing: { key: 'sjy-cropimg-C01-growing', url: crop_C01_growingUrl },
    mature: { key: 'sjy-cropimg-C01-mature', url: crop_C01_matureUrl },
    wilted: WILTED_COMMON,
  },
  C02: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C02-sprout', url: crop_C02_sproutUrl },
    growing: { key: 'sjy-cropimg-C02-growing', url: crop_C02_growingUrl },
    mature: { key: 'sjy-cropimg-C02-mature', url: crop_C02_matureUrl },
    wilted: WILTED_COMMON,
  },
  C03: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C03-sprout', url: crop_C03_sproutUrl },
    growing: { key: 'sjy-cropimg-C03-growing', url: crop_C03_growingUrl },
    mature: { key: 'sjy-cropimg-C03-mature', url: crop_C03_matureUrl },
    wilted: WILTED_COMMON,
  },
  C04: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C04-sprout', url: crop_C04_sproutUrl },
    growing: { key: 'sjy-cropimg-C04-growing', url: crop_C04_growingUrl },
    mature: { key: 'sjy-cropimg-C04-mature', url: crop_C04_matureUrl },
    wilted: WILTED_COMMON,
  },
  C05: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C05-sprout', url: crop_C05_sproutUrl },
    growing: { key: 'sjy-cropimg-C05-growing', url: crop_C05_growingUrl },
    mature: { key: 'sjy-cropimg-C05-mature', url: crop_C05_matureUrl },
    wilted: WILTED_COMMON,
  },
  C06: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C06-sprout', url: crop_C06_sproutUrl },
    growing: { key: 'sjy-cropimg-C06-growing', url: crop_C06_growingUrl },
    mature: { key: 'sjy-cropimg-C06-mature', url: crop_C06_matureUrl },
    wilted: WILTED_COMMON,
  },
  C07: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C07-sprout', url: crop_C07_sproutUrl },
    growing: { key: 'sjy-cropimg-C07-growing', url: crop_C07_growingUrl },
    mature: { key: 'sjy-cropimg-C07-mature', url: crop_C07_matureUrl },
    wilted: WILTED_COMMON,
  },
  C08: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C08-sprout', url: crop_C08_sproutUrl },
    growing: { key: 'sjy-cropimg-C08-growing', url: crop_C08_growingUrl },
    mature: { key: 'sjy-cropimg-C08-mature', url: crop_C08_matureUrl },
    wilted: WILTED_COMMON,
  },
  C09: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C09-sprout', url: crop_C09_sproutUrl },
    growing: { key: 'sjy-cropimg-C09-growing', url: crop_C09_growingUrl },
    mature: { key: 'sjy-cropimg-C09-mature', url: crop_C09_matureUrl },
    wilted: WILTED_COMMON,
  },
  C10: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C10-sprout', url: crop_C10_sproutUrl },
    growing: { key: 'sjy-cropimg-C10-growing', url: crop_C10_growingUrl },
    mature: { key: 'sjy-cropimg-C10-mature', url: crop_C10_matureUrl },
    wilted: WILTED_COMMON,
  },
  C11: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C11-sprout', url: crop_C11_sproutUrl },
    growing: { key: 'sjy-cropimg-C11-growing', url: crop_C11_growingUrl },
    mature: { key: 'sjy-cropimg-C11-mature', url: crop_C11_matureUrl },
    wilted: WILTED_COMMON,
  },
  C12: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C12-sprout', url: crop_C12_sproutUrl },
    growing: { key: 'sjy-cropimg-C12-growing', url: crop_C12_growingUrl },
    mature: { key: 'sjy-cropimg-C12-mature', url: crop_C12_matureUrl },
    wilted: WILTED_COMMON,
  },
  C13: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C13-sprout', url: crop_C13_sproutUrl },
    growing: { key: 'sjy-cropimg-C13-growing', url: crop_C13_growingUrl },
    mature: { key: 'sjy-cropimg-C13-mature', url: crop_C13_matureUrl },
    wilted: WILTED_COMMON,
  },
  C14: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C14-sprout', url: crop_C14_sproutUrl },
    growing: { key: 'sjy-cropimg-C14-growing', url: crop_C14_growingUrl },
    mature: { key: 'sjy-cropimg-C14-mature', url: crop_C14_matureUrl },
    wilted: WILTED_COMMON,
  },
  C15: {
    seed: SEED_COMMON,
    sprout: { key: 'sjy-cropimg-C15-sprout', url: crop_C15_sproutUrl },
    growing: { key: 'sjy-cropimg-C15-growing', url: crop_C15_growingUrl },
    mature: { key: 'sjy-cropimg-C15-mature', url: crop_C15_matureUrl },
    wilted: WILTED_COMMON,
  },
};

/** 种子袋图标：cropId → 素材 */
export const SEED_ART: Record<string, CropArtAsset> = {
  C01: { key: 'sjy-seedimg-C01', url: seed_C01Url },
  C02: { key: 'sjy-seedimg-C02', url: seed_C02Url },
  C03: { key: 'sjy-seedimg-C03', url: seed_C03Url },
  C04: { key: 'sjy-seedimg-C04', url: seed_C04Url },
  C05: { key: 'sjy-seedimg-C05', url: seed_C05Url },
  C06: { key: 'sjy-seedimg-C06', url: seed_C06Url },
  C07: { key: 'sjy-seedimg-C07', url: seed_C07Url },
  C08: { key: 'sjy-seedimg-C08', url: seed_C08Url },
  C09: { key: 'sjy-seedimg-C09', url: seed_C09Url },
  C10: { key: 'sjy-seedimg-C10', url: seed_C10Url },
  C11: { key: 'sjy-seedimg-C11', url: seed_C11Url },
  C12: { key: 'sjy-seedimg-C12', url: seed_C12Url },
  C13: { key: 'sjy-seedimg-C13', url: seed_C13Url },
  C14: { key: 'sjy-seedimg-C14', url: seed_C14Url },
  C15: { key: 'sjy-seedimg-C15', url: seed_C15Url },
};

/** 成品图标：cropId → 素材 */
export const PRODUCE_ART: Record<string, CropArtAsset> = {
  C01: { key: 'sjy-produceimg-C01', url: produce_C01Url },
  C02: { key: 'sjy-produceimg-C02', url: produce_C02Url },
  C03: { key: 'sjy-produceimg-C03', url: produce_C03Url },
  C04: { key: 'sjy-produceimg-C04', url: produce_C04Url },
  C05: { key: 'sjy-produceimg-C05', url: produce_C05Url },
  C06: { key: 'sjy-produceimg-C06', url: produce_C06Url },
  C07: { key: 'sjy-produceimg-C07', url: produce_C07Url },
  C08: { key: 'sjy-produceimg-C08', url: produce_C08Url },
  C09: { key: 'sjy-produceimg-C09', url: produce_C09Url },
  C10: { key: 'sjy-produceimg-C10', url: produce_C10Url },
  C11: { key: 'sjy-produceimg-C11', url: produce_C11Url },
  C12: { key: 'sjy-produceimg-C12', url: produce_C12Url },
  C13: { key: 'sjy-produceimg-C13', url: produce_C13Url },
  C14: { key: 'sjy-produceimg-C14', url: produce_C14Url },
  C15: { key: 'sjy-produceimg-C15', url: produce_C15Url },
};

/** preload 逐一加载的植株素材（通用两张 + 品种专属） */
export const CROP_ART_LIST: CropArtAsset[] = [
  SEED_COMMON,
  WILTED_COMMON,
  ...Object.values(CROP_ART).flatMap((per) => [per.sprout, per.growing, per.mature]),
];

export const SEED_ART_LIST: CropArtAsset[] = Object.values(SEED_ART);
export const PRODUCE_ART_LIST: CropArtAsset[] = Object.values(PRODUCE_ART);
