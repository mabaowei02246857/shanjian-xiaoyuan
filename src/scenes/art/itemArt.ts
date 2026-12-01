/**
 * 畜牧物品插画资源表（2026-11-21，B3 阶段 1）。
 *
 * 本轮新增的喂养物与畜牧产物：草料 / 精饲料 / 猪肉 / 牛肉。
 * 与作物成品图标同一套语言（手绘扁平、粗深褐描边、赛璐璐平涂、透明底、96×96），
 * 接入方式沿用 cropArt：?inline 打进 JS，preload 加载，create 统一切 LINEAR 过滤；
 * 纹理缺失时背包格 / 商店行 / 竹篮清单回退原有色块字标。
 *
 * 表按物品编号（itemId）索引，与作物表按 cropId 索引分开：野生产物与物资
 * 不参与 Cxx 作物编号规则，不能塞进 PRODUCE_ART / SEED_ART。
 */
import hayUrl from '../../assets/items/material-hay.png?inline';
import feedUrl from '../../assets/items/material-feed.png?inline';
import porkUrl from '../../assets/items/produce-pork.png?inline';
import beefUrl from '../../assets/items/produce-beef.png?inline';
import hamUrl from '../../assets/items/produce-ham.png?inline';
import oreUrl from '../../assets/items/material-ore.png?inline';

export interface ItemArtAsset {
  key: string;
  url: string;
}

/** 物品编号 → 插画素材 */
export const ITEM_ART: Record<string, ItemArtAsset> = {
  'material:hay': { key: 'sjy-itemimg-material-hay', url: hayUrl },
  'material:feed': { key: 'sjy-itemimg-material-feed', url: feedUrl },
  'produce:pork': { key: 'sjy-itemimg-produce-pork', url: porkUrl },
  'produce:beef': { key: 'sjy-itemimg-produce-beef', url: beefUrl },
  'produce:ham': { key: 'sjy-itemimg-produce-ham', url: hamUrl },
  'material:ore': { key: 'sjy-itemimg-material-ore', url: oreUrl },
};

/** preload 逐一 load.image；create 统一切线性过滤 */
export const ITEM_ART_LIST: ItemArtAsset[] = Object.values(ITEM_ART);
