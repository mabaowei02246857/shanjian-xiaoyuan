import Phaser from 'phaser';

import {
  SHEET_OUTLINE,
  TINY_FARM_DEBRIS,
  TINY_FARM_SHEET,
  WEED_OUTLINE_TINT,
} from '../../data/assets';
import { BRANCH_ART, ROCK_ART, WEED_ART } from './debrisArt';

/**
 * 杂物纹理解析结果。
 *
 * - 插画已加载（正常情况）：`key` 为插画纹理，`base` 为 1 ——
 *   插画是从生成图裁切后按目标世界像素出图，尺寸已对齐各调用处的缩放系数。
 * - 素材图集已加载：`key` 为图集 key，`frame` 为帧号；素材单格 16px，
 *   程序化占位是 32px，`base` 给 2 把素材放大到同一占位尺寸。
 * - 两者都缺失（file:// 单文件版 / 加载失败）：回退到程序化纹理 key，
 *   `frame` 为空、`base` 为 1，缩放行为与接入前完全一致。
 */
export interface DebrisTex {
  key: string;
  frame?: number;
  /** 基准缩放：素材帧放大到占位尺寸的倍率；插画与程序化纹理为 1 */
  base: number;
}

/** 插画纹理是否可用 */
function artReady(scene: Phaser.Scene, key: string): boolean {
  return scene.textures.exists(key);
}

/** 图集是否已成功加载到纹理缓存 */
function sheetReady(scene: Phaser.Scene): boolean {
  return scene.textures.exists(TINY_FARM_SHEET.key);
}

/**
 * 图集后处理：把草帧的深褐紫描边重映射为深绿同色系。
 *
 * 描边是素材位图固有的 1px 轮廓，2× 放大后显粗、发紫黑，在亮绿草地上对比过强；
 * 整套包描边同一纯色，换帧无法消除，故离屏改像素色相（不改形状、不减细）。
 * 石头 / 枯枝描边保留原色。图集未加载时返回 false，解析层回退程序化纹理。
 */
export function prepareSheetTexture(scene: Phaser.Scene): boolean {
  if (!scene.textures.exists(TINY_FARM_SHEET.key)) return false;

  const source = scene.textures.get(TINY_FARM_SHEET.key).getSourceImage();
  if (!(source instanceof HTMLImageElement) && !(source instanceof HTMLCanvasElement)) {
    return false;
  }

  const fw = TINY_FARM_SHEET.frameWidth;
  const fh = TINY_FARM_SHEET.frameHeight;
  const cols = TINY_FARM_SHEET.columns;

  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(source, 0, 0);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const or = (SHEET_OUTLINE >> 16) & 255;
  const og = (SHEET_OUTLINE >> 8) & 255;
  const ob = SHEET_OUTLINE & 255;
  const nr = (WEED_OUTLINE_TINT >> 16) & 255;
  const ng = (WEED_OUTLINE_TINT >> 8) & 255;
  const nb = WEED_OUTLINE_TINT & 255;

  for (const frame of TINY_FARM_DEBRIS.weed) {
    const row = Math.floor(frame / cols);
    const col = frame % cols;
    for (let y = 0; y < fh; y += 1) {
      for (let x = 0; x < fw; x += 1) {
        const i = ((row * fh + y) * canvas.width + (col * fw + x)) * 4;
        if (d[i + 3] !== 0 && d[i] === or && d[i + 1] === og && d[i + 2] === ob) {
          d[i] = nr;
          d[i + 1] = ng;
          d[i + 2] = nb;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  scene.textures.remove(TINY_FARM_SHEET.key);
  scene.textures.addSpriteSheet(
    TINY_FARM_SHEET.key,
    canvas as unknown as HTMLImageElement,
    { frameWidth: fw, frameHeight: fh, margin: 0, spacing: 0 },
  );
  return true;
}

/** 草簇变体：按变体索引取插画，其次素材帧，最后回退程序化杂草纹理 */
export function resolveWeedTex(
  scene: Phaser.Scene,
  fallbackKeys: readonly string[],
  index: number,
): DebrisTex {
  const art = WEED_ART[index % WEED_ART.length];
  if (artReady(scene, art.key)) {
    return { key: art.key, base: 1 };
  }
  if (sheetReady(scene)) {
    const frames = TINY_FARM_DEBRIS.weed;
    return {
      key: TINY_FARM_SHEET.key,
      frame: frames[index % frames.length],
      base: 2,
    };
  }
  return { key: fallbackKeys[index % fallbackKeys.length], base: 1 };
}

/** 石头：按变体索引取插画，其次素材灰石，最后回退程序化石块 */
export function resolveRockTex(
  scene: Phaser.Scene,
  fallbackKey: string,
  index = 0,
): DebrisTex {
  const art = ROCK_ART[index % ROCK_ART.length];
  if (artReady(scene, art.key)) {
    return { key: art.key, base: 1 };
  }
  if (sheetReady(scene)) {
    return { key: TINY_FARM_SHEET.key, frame: TINY_FARM_DEBRIS.rock[0], base: 2 };
  }
  return { key: fallbackKey, base: 1 };
}

/** 枯枝：按变体索引取插画，其次素材交叉木棍，最后回退程序化枯枝 */
export function resolveBranchTex(
  scene: Phaser.Scene,
  fallbackKey: string,
  index = 0,
): DebrisTex {
  const art = BRANCH_ART[index % BRANCH_ART.length];
  if (artReady(scene, art.key)) {
    return { key: art.key, base: 1 };
  }
  if (sheetReady(scene)) {
    return { key: TINY_FARM_SHEET.key, frame: TINY_FARM_DEBRIS.branch[0], base: 2 };
  }
  return { key: fallbackKey, base: 1 };
}
