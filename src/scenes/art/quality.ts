/**
 * 作物品质（普通 / 优质 / 极品）的界面视觉辅助（A1 界面接入）。
 *
 * 系统层早已就绪：`cropSystem.gradeCrop` 纯函数判定，品质以物品编号后缀
 * `#silver / #gold` 携带，物品名派生「优质 / 极品」前缀。这里只负责把品质
 * 在界面上可视化：名称着色 + 图标右下角一枚银 / 金小角标。
 *
 * 口径：复用现有作物插画图标，不为优质 / 极品单独生成贴图；普通档不着色、
 * 不画角标。鱼、采集、加工品不派生品质，传入其编号一律按普通档处理。
 */
import type Phaser from 'phaser';

import { FONT_FAMILY } from '../../config';
import { qualityOf, type Quality } from '../../data/items';

/** 品质档在浅面板上的名称着色；普通档返回 null，沿用界面默认文字色 */
export const QUALITY_TEXT_COLOR: Record<Quality, string | null> = {
  normal: null,
  silver: '#5f707d',
  gold: '#98691f',
};

/** 角标外观：底色 / 字色 / 单字 */
const BADGE: Record<'silver' | 'gold', { bg: number; ink: string; glyph: string }> = {
  silver: { bg: 0x9aa7b1, ink: '#1b242c', glyph: '银' },
  gold: { bg: 0xe1b852, ink: '#2b210a', glyph: '金' },
};

/** 角标边长（设计像素） */
const BADGE_SIZE = 15;

/** 取物品品质对应的名称色；普通档返回 null（沿用默认文字色） */
export function qualityTextColor(itemId: string): string | null {
  return QUALITY_TEXT_COLOR[qualityOf(itemId)];
}

/**
 * 在图标右下角画一枚小品质角标（银 / 金）；普通档不画。
 *
 * @param scene 所属场景
 * @param parent 挂入的面板容器；不传则挂到场景默认层
 * @param cx 图标中心 x（设计像素）
 * @param cy 图标中心 y（设计像素）
 * @param size 图标边长（设计像素），用于把角标对齐到图标右下角
 * @param itemId 物品编号（含品质后缀）
 */
export function attachQualityBadge(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container | null,
  cx: number,
  cy: number,
  size: number,
  itemId: string,
): void {
  const q = qualityOf(itemId);
  if (q === 'normal') return;
  const spec = BADGE[q];

  const bx = cx + size / 2 - BADGE_SIZE + 2;
  const by = cy + size / 2 - BADGE_SIZE + 2;
  const bg = scene.add
    .rectangle(bx + BADGE_SIZE / 2, by + BADGE_SIZE / 2, BADGE_SIZE, BADGE_SIZE, spec.bg, 1)
    .setStrokeStyle(1, 0x172119, 0.9);
  const glyph = scene.add
    .text(bx + BADGE_SIZE / 2, by + BADGE_SIZE / 2, spec.glyph, {
      fontFamily: FONT_FAMILY,
      fontSize: '10px',
      color: spec.ink,
    })
    .setOrigin(0.5);

  if (parent) parent.add([bg, glyph]);
}
