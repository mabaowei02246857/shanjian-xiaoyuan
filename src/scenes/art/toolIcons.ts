/**
 * 工具栏插画图标资源表。
 *
 * 原来是 `makeToolTextures` 用 Graphics 现画的 22×22 像素小图，在 40px 的
 * 底栏格子里读不出「锄/浇/袋/篮/镰/斧/竿」的区别，只剩几个色块。
 * 这里改成豆包生成的卡通插画（160px、透明底、粗描边），与院子里的
 * 手绘素材同一套观感。
 *
 * 接入方式沿用 `YARD_TEXTURE`：`?inline` 让开发版与单文件离线版共用同一份
 * 数据，不依赖 public 目录。加载在 `FarmScene.preload` 完成（它早于 UIScene
 * 创建），因此 UIScene 里 `textures.exists` 为假时可直接回退程序化图标。
 */
import type { ToolId } from '../../data/tools';
import axeUrl from '../../assets/tools/axe.png?inline';
import basketUrl from '../../assets/tools/basket.png?inline';
import canUrl from '../../assets/tools/can.png?inline';
import hoeUrl from '../../assets/tools/hoe.png?inline';
import pouchUrl from '../../assets/tools/pouch.png?inline';
import rodUrl from '../../assets/tools/rod.png?inline';
import sickleUrl from '../../assets/tools/sickle.png?inline';

export interface ToolIconAsset {
  key: string;
  url: string;
}

/** 源图边长，画到格子里时按比例缩，避免 setDisplaySize 拉扁非方形素材。 */
export const TOOL_ICON_SOURCE_SIZE = 160;

export const TOOL_ICON: Record<ToolId, ToolIconAsset> = {
  hoe: { key: 'sjy-toolimg-hoe', url: hoeUrl },
  can: { key: 'sjy-toolimg-can', url: canUrl },
  pouch: { key: 'sjy-toolimg-pouch', url: pouchUrl },
  basket: { key: 'sjy-toolimg-basket', url: basketUrl },
  sickle: { key: 'sjy-toolimg-sickle', url: sickleUrl },
  axe: { key: 'sjy-toolimg-axe', url: axeUrl },
  rod: { key: 'sjy-toolimg-rod', url: rodUrl },
};

export const TOOL_ICON_LIST: ToolIconAsset[] = Object.values(TOOL_ICON);
