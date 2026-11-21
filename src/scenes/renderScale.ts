import type Phaser from 'phaser';

import { RENDER_SCALE } from '../config';
import { currentZoom, baseCanvasZoom, legacyOffsetX, viewportCenterX, viewportHeight } from '../layout';

/**
 * 渲染分辨率与视口相关的场景侧辅助。
 *
 * ## 这一版改了什么
 *
 * 以前画布是固定尺寸（设计尺寸 × RENDER_SCALE），相机 setZoom(RENDER_SCALE)
 * 把它铺满，再由 Scale.FIT 缩进容器 —— 窗口比例一变就留黑边（16:9 的屏幕上
 * 左右各一条黑带，游戏永远占不满屏幕）。
 *
 * 现在画布直接铺满窗口，缩放由 `layout.ts` 按「垂直恒定可见 640 设计像素」
 * 推出，本文件只负责把它应用到相机上。所有场景都必须调用 `applyRenderScale(this)`，
 * 而且**窗口尺寸变化时还要再调一次**（订阅 viewport 变化）。
 *
 * 之所以不能让每个场景自己去算缩放：一旦某个场景漏算或算错，
 * 它的画面就会与其它场景错位 —— 这类问题在运行时极难定位。
 */

/**
 * 把相机对齐到当前设计视口。
 *
 * 相机缩放后，可视世界区域正好是 `0..viewportWidth × 0..viewportHeight`，
 * 因此 `centerOn(视口中心)` 即可把设计坐标的左上角对齐到画布左上角。
 *
 * ⚠️ FarmScene 之后会 `setBounds` 并跟随角色，那时相机会被钳制到世界内，
 * 这个居中会被覆盖 —— 那是预期行为。
 */
export function applyRenderScale(scene: Phaser.Scene): void {
  const camera = scene.cameras.main;
  camera.setZoom(currentZoom());
  camera.centerOn(viewportCenterX(), viewportHeight() / 2);
}

/**
 * 弹窗场景专用：把「按 960 宽版面居中」的内容搬到真正的居中位置。
 *
 * 与 `applyRenderScale` 的唯一区别是额外加了 `legacyOffsetX()` 的相机偏移
 * （推导见 layout.ts）。货郎摊位、对话框、丰收宴、指标面板的坐标全部照
 * 960 宽写就，用这个函数就不必逐个改 —— 也不会漏。
 */
export function applyModalScale(scene: Phaser.Scene): void {
  // 弹窗（商店/对话框/丰收宴/指标）属于固定 UI，必须用 baseCanvasZoom()，
  // 不能用 currentZoom()（含用户滚轮缩放因子）——否则玩家滚轮放大世界时，
  // 弹出的面板也跟着一起放大缩小，和 UIScene 顶栏/底栏的固定尺寸不一致。
  const camera = scene.cameras.main;
  camera.setZoom(baseCanvasZoom());
  camera.centerOn(viewportCenterX(), viewportHeight() / 2);

  /**
   * ⚠️ 只能在 centerOn **之后**累加，不能直接 setScroll(legacyOffsetX(), 0)。
   *
   * Phaser 相机的 scrollX 并不是「可视区左上角的世界坐标」：渲染时的换算是
   *   screen = x + originX·(1 − zoom) + zoom·(world − scrollX)
   * 其中 originX = 相机像素宽 / 2。也就是说，只有 `scrollX = 视口宽/2 − 相机像素宽/2`
   * 时世界原点才落在画布左上角 —— 那个值大约是 −950，**不是 0**。
   *
   * `centerOn(视口宽/2, 视口高/2)` 算出来的正是这个值，所以先调它得到正确对齐；
   * 直接 `setScroll(0, 0)` 会让内容整体跑到屏幕外（2026-10-01 实测：
   * 摊位面板整个不见的「空白弹窗」就是这么来的 —— 场景明明激活了，却什么都不显示）。
   * 偏移量本身是加性的，所以在正确值上再加 delta/2 即可。
   */
  const cam = scene.cameras.main;
  cam.setScroll(cam.scrollX + legacyOffsetX(), cam.scrollY);
}

/**
 * 当前文字纹理密度（每世界像素的纹理像素）。
 *
 * Phaser 的 Text 先渲成一张纹理再贴回世界，相机放大后纹理被拉伸就会发虚。
 * 纹理密度必须不低于当前相机缩放（backing 像素 / 世界像素），否则等于把一张
 * 低分辨率小图放大贴上去。旧实现写死 RENDER_SCALE=2，但相机缩放随窗口高度
 * 变化（1080p 下约 3.375），固定 2 就不够用了 —— 这正是大窗口里菜单/面板
 * 文字发虚的直接成因。下限仍取 RENDER_SCALE，保证小窗口不浪费纹理内存。
 */
function currentTextResolution(scene: Phaser.Scene): number {
  const zoom = scene.cameras.main?.zoom ?? 1;
  return Math.max(RENDER_SCALE, Math.ceil(zoom));
}

/**
 * 创建文本，并按当前相机缩放提高文字纹理密度。
 *
 * 为什么必须走这个函数：Phaser 的 Text 是**先渲染到一张纹理再绘制**的，
 * 相机放大后这张纹理被拉伸 → 文字发虚。setResolution 让纹理按更高密度生成，
 * 放大后依然锐利。纹理密度跟着相机缩放一起走，窗口放大后也不会糊。
 */
export function addText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  style: Phaser.Types.GameObjects.Text.TextStyle,
): Phaser.GameObjects.Text {
  return scene.add.text(x, y, text, style).setResolution(currentTextResolution(scene));
}

/**
 * 视口变化后，把场景里已有文本的纹理密度按新相机缩放重渲一遍。
 *
 * 文本对象是在创建那一刻按当时 zoom 渲好纹理的；窗口拉大后相机 zoom 变了，
 * 旧纹理不会自动重渲，必须显式 setResolution 触发 updateText()，否则老文字
 * 仍是低密度位图。递归进容器，面板里的按钮文字也一起刷新。
 */
export function refreshTextResolution(scene: Phaser.Scene): void {
  const res = currentTextResolution(scene);
  const walk = (obj: Phaser.GameObjects.GameObject | null): void => {
    if (!obj) return;
    const asText = obj as Phaser.GameObjects.Text;
    if (asText.type === 'Text' && asText.style.resolution !== res) {
      asText.setResolution(res);
    }
    const asContainer = obj as Phaser.GameObjects.Container;
    if (asContainer.list) asContainer.list.forEach(walk);
  };
  scene.children.list.forEach(walk);
}

/** 把设计空间的像素值换算成画布像素值，供极少数需要直接读写画布的场合使用 */
export function toCanvasPx(designPx: number): number {
  return designPx * RENDER_SCALE;
}
