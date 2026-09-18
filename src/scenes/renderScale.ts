import type Phaser from 'phaser';

import { RENDER_SCALE, VIEW_HEIGHT, VIEW_WIDTH } from '../config';

/**
 * 渲染分辨率相关的场景侧辅助。
 *
 * 背景：画布后备缓冲被放大成 设计尺寸 × RENDER_SCALE（见 config.ts），
 * 但世界坐标仍按设计尺寸（960×640）书写。中间这一步换算集中在本文件，
 * 避免三个场景各写一遍、也避免以后漏改其中一个。
 */

/**
 * 把相机缩放回设计空间，使世界铺满放大后的画布。
 *
 * 每个场景在 create() 开头必须调用一次 —— 漏了的话，世界只会占据画布
 * 左上角的 1/RENDER_SCALE 一块，其余是背景色。
 */
export function applyRenderScale(scene: Phaser.Scene): void {
  const camera = scene.cameras.main;
  camera.setZoom(RENDER_SCALE);
  // 可视世界区域此时正好是 0..VIEW_WIDTH × 0..VIEW_HEIGHT，居中即对齐左上角
  camera.centerOn(VIEW_WIDTH / 2, VIEW_HEIGHT / 2);
}

/**
 * 创建文本，并按 RENDER_SCALE 提高文字纹理密度。
 *
 * 为什么必须走这个函数：WebGL 会把矩形这类矢量图形按后备缓冲分辨率光栅化，
 * 所以形状放大后天然是清晰的；但 Phaser 的 Text 是**先渲染到一张纹理再绘制**的，
 * 相机放大后这张纹理被拉伸 → 文字发虚。setResolution 让纹理按更高密度生成，
 * 放大后依然锐利。
 */
export function addText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  style: Phaser.Types.GameObjects.Text.TextStyle,
): Phaser.GameObjects.Text {
  return scene.add.text(x, y, text, style).setResolution(RENDER_SCALE);
}

/** 把设计空间的像素值换算成画布像素值，供极少数需要直接读写画布的场合使用 */
export function toCanvasPx(designPx: number): number {
  return designPx * RENDER_SCALE;
}
