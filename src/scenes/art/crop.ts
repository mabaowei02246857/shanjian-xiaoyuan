import Phaser from 'phaser';

import { TILE } from '../../config';
import { CROPS } from '../../data/crops';
import type { CropStage } from '../../types/game';
import { CROP_ART } from './cropArt';
import { PALETTE, offscreen } from './shared';

export function makeCropTextures(scene: Phaser.Scene): Record<string, Record<CropStage, string>> {
  const table: Record<string, Record<CropStage, string>> = {};
  for (const crop of CROPS) {
    const stages: CropStage[] = ['seed', 'sprout', 'growing', 'mature', 'wilted'];
    const perStage = {} as Record<CropStage, string>;
    for (const stage of stages) {
      // 优先用 AI 插画纹理（preload 已加载）；纹理缺失（打包遗漏 / 加载失败）
      // 才回退到下面的程序化方块像素图。两类纹理同为 32×32，精灵缩放一致。
      const ai = CROP_ART[crop.id]?.[stage];
      if (ai && scene.textures.exists(ai.key)) {
        perStage[stage] = ai.key;
        continue;
      }
      const key = `sjy-crop-${crop.id}-${stage}`;
      if (!scene.textures.exists(key)) {
        const g = offscreen(scene);
        drawCrop(g, stage, crop.shape, crop.fruitColor);
        g.generateTexture(key, TILE, TILE);
        scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        g.destroy();
      }
      perStage[stage] = key;
    }
    table[crop.id] = perStage;
  }
  return table;
}

/** 作物纹理内的地面基线 y（纹理是 TILE×TILE，作物从这条线往上长） */
const GROUND_Y = TILE - 6;

/** 幼芽与种子阶段：各作物共用形状（刚发芽的苗都长得差不多，符合真实） */
function drawSeedling(g: Phaser.GameObjects.Graphics, stage: CropStage): void {
  const cx = TILE / 2;
  if (stage === 'seed') {
    g.fillStyle(PALETTE.wiltDark, 0.55);
    g.fillRect(cx - 8, GROUND_Y - 3, 16, 6);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 1, GROUND_Y - 6, 3, 6);
    return;
  }
  // sprout
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 1, GROUND_Y - 8, 2, 8);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 9, GROUND_Y - 11, 8, 5);
  g.fillRect(cx + 5, GROUND_Y - 11, 8, 5);
}

function drawWilted(g: Phaser.GameObjects.Graphics): void {
  const cx = TILE / 2;
  g.fillStyle(PALETTE.wiltDark);
  g.fillRect(cx - 1.5, GROUND_Y - 14, 3, 14);
  g.fillStyle(PALETTE.wilt);
  g.fillRect(cx - 13, GROUND_Y - 14, 11, 5);
  g.fillRect(cx + 3, GROUND_Y - 12, 11, 5);
  g.fillRect(cx - 8.5, GROUND_Y - 17, 9, 5);
}

/** 藤蔓类（黄瓜/丝瓜）：细藤爬架，成熟时垂挂细长果 */
function drawVine(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.lineStyle(2.5, PALETTE.leafDark, 1);
    g.beginPath();
    g.moveTo(cx, GROUND_Y);
    g.lineTo(cx + 3, GROUND_Y - 14);
    g.lineTo(cx - 3, GROUND_Y - 24);
    g.strokePath();
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 13, GROUND_Y - 15, 10, 6);
    g.fillRect(cx + 3, GROUND_Y - 21, 10, 6);
    return;
  }
  // mature：藤更高 + 两个垂挂长果（方块果）
  g.lineStyle(3, PALETTE.leafDark, 1);
  g.beginPath();
  g.moveTo(cx, GROUND_Y);
  g.lineTo(cx + 4, GROUND_Y - 18);
  g.lineTo(cx - 4, GROUND_Y - 30);
  g.strokePath();
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 14, GROUND_Y - 19, 11, 6);
  g.fillRect(cx + 3, GROUND_Y - 25, 11, 6);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 9, GROUND_Y - 26, 6, 14);
  g.fillRect(cx + 4, GROUND_Y - 32, 6, 14);
  g.fillStyle(fruit);
  g.fillRect(cx - 8, GROUND_Y - 25, 4, 11);
  g.fillRect(cx + 5, GROUND_Y - 31, 4, 11);
}

/** 灌木类（番茄/黄豆/茄子/辣椒）：丛生矮株，成熟时挂圆果 */
function drawBush(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 1.5, GROUND_Y - 16, 3, 16);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 13.5, GROUND_Y - 13, 11, 6);
    g.fillRect(cx + 3, GROUND_Y - 13, 11, 6);
    g.fillRect(cx - 4.5, GROUND_Y - 21.5, 9, 7);
    return;
  }
  // mature：三丛方块叶 + 三颗方块果
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 2, GROUND_Y - 20, 4, 20);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 15, GROUND_Y - 15.5, 12, 7);
  g.fillRect(cx + 3, GROUND_Y - 15.5, 12, 7);
  g.fillRect(cx - 5.5, GROUND_Y - 26, 11, 8);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 12, GROUND_Y - 23, 10, 10);
  g.fillRect(cx + 2, GROUND_Y - 23, 10, 10);
  g.fillRect(cx - 5.5, GROUND_Y - 32.5, 11, 11);
  g.fillStyle(fruit);
  g.fillRect(cx - 10, GROUND_Y - 21, 6, 6);
  g.fillRect(cx + 4, GROUND_Y - 21, 6, 6);
  g.fillRect(cx - 3.5, GROUND_Y - 30, 7, 7);
}

/** 高杆类（玉米）：一根立杆直上，成熟时顶穗 */
function drawTall(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 2, GROUND_Y - 22, 4, 22);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 15.5, GROUND_Y - 16.5, 13, 5);
    g.fillRect(cx + 2.5, GROUND_Y - 20.5, 13, 5);
    g.fillRect(cx - 12.5, GROUND_Y - 8.5, 11, 5);
    return;
  }
  // mature：杆到顶 + 长叶披垂 + 方块顶穗
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 2.5, GROUND_Y - 30, 5, 30);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 18.5, GROUND_Y - 22.5, 15, 5);
  g.fillRect(cx + 3.5, GROUND_Y - 26.5, 15, 5);
  g.fillRect(cx - 15.5, GROUND_Y - 10.5, 13, 5);
  g.fillRect(cx + 6.5, GROUND_Y - 12.5, 13, 5);
  // 穗
  g.fillStyle(fruitDark);
  g.fillRect(cx - 4.5, GROUND_Y - 40, 9, 12);
  g.fillStyle(fruit);
  g.fillRect(cx - 3, GROUND_Y - 37.5, 6, 9);
}

/** 根茎类（南瓜/花生/甘薯/萝卜/白菜）：贴地大叶，成熟时叶心冒出果实 */
function drawRoot(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 14.5, GROUND_Y - 10, 13, 8);
    g.fillRect(cx + 1.5, GROUND_Y - 10, 13, 8);
    g.fillRect(cx - 6, GROUND_Y - 14, 12, 8);
    return;
  }
  // mature：叶更大 + 叶心冒出的方块大果实（贴地）
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 20, GROUND_Y - 11.5, 16, 9);
  g.fillRect(cx + 4, GROUND_Y - 11.5, 16, 9);
  g.fillRect(cx - 7, GROUND_Y - 18.5, 14, 9);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 9, GROUND_Y - 18, 18, 18);
  g.fillStyle(fruit);
  g.fillRect(cx - 8.5, GROUND_Y - 17, 15, 15);
}

/**
 * 分发到各形状模板。
 * seed/sprout/wilted 三态各作物共用（发芽的苗都差不多，枯了也都一样），
 * growing/mature 才按骨架区分 —— 这正是「越长大越看得出来是什么」的真实感。
 */
function drawCrop(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  shape: 'vine' | 'bush' | 'tall' | 'root',
  fruitColor: number,
): void {
  if (stage === 'seed' || stage === 'sprout') {
    drawSeedling(g, stage);
    return;
  }
  if (stage === 'wilted') {
    drawWilted(g);
    return;
  }

  // 果实暗部 = 主色压暗（直接在绘制时做，不给调色板添 12×2 个字段）
  const dark = ((fruitColor >> 1) & 0x7f7f7f) | 0x202020;
  if (shape === 'vine') drawVine(g, stage, fruitColor, dark);
  else if (shape === 'bush') drawBush(g, stage, fruitColor, dark);
  else if (shape === 'tall') drawTall(g, stage, fruitColor, dark);
  else drawRoot(g, stage, fruitColor, dark);
}
