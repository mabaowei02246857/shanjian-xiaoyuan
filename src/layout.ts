import { VIEW_HEIGHT, VIEW_WIDTH } from './config';

/**
 * 设计视口 —— 「窗口有多大」这件事在**设计坐标系**里的唯一答案。
 *
 * ## 为什么需要它
 *
 * 画布以前固定为 960×640 的设计尺寸乘渲染倍数，再用 `Scale.FIT` 缩放到容器里。
 * 后果是：窗口比例只要不是 3:2，上下或左右就会出现黑边 —— 在 16:9 的屏幕上
 * 左右各留一条黑带，游戏永远不占满屏幕。
 *
 * 现在画布直接铺满窗口，相机缩放到「**垂直方向恒定可见 640 设计像素**」。
 * 于是：
 *   - 纵向：所有界面的 y 坐标完全不用改（顶栏 0..46、工具栏 574..640 都在视野内）；
 *   - 横向：可视宽度 = 640 × 窗口宽高比，是个**变量**。
 *
 * 界面里凡是「贴右边」「水平居中」的元素都必须问这里要宽度，
 * 不能再写死 960 —— 否则在 16:9 的屏幕上它们会挤在屏幕左侧三分之二处。
 *
 * ## 为什么不干脆让相机改成等比缩放（ENVELOP）
 *
 * ENVELOP 能填满屏幕，但它是靠**裁掉**多出来的部分做到的 —— 960×640 的地图
 * 在 16:9 上要裁掉上下各 50 像素，顶栏和工具栏首当其冲。
 * 「填满」的代价不该是「少一块界面」。
 *
 * 本模块不依赖 Phaser，可被任何层引用。
 */

/** 当前可视区（设计坐标系，像素） */
let designWidth = 960;
let designHeight = VIEW_HEIGHT;

/**
 * 相机缩放：设计像素 → 画布像素。
 * 由「画布高度 / VIEW_HEIGHT」推出，保证垂直方向恒定可见 640 设计像素。
 */
let canvasZoom = 2;

/** 用户缩放因子，范围 [1, 2]：1 全景，2 最大放大。连续浮点，滚轮平滑步进。 */
const ZOOM_MIN = 1;
const ZOOM_MAX = 2;
// 初始即 2 倍（用户要求进入后默认放大到最大档）；滚轮仍可在 [1,2] 内调节
let userZoom = ZOOM_MAX;

const clampZoom = (v: number): number =>
  Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));

/** 视口变化的订阅者（界面在窗口缩放时重新摆位） */
const listeners = new Set<(w: number, h: number) => void>();

/** 当前可视宽度（设计像素）。**界面布局请一律用它** */
export function viewportWidth(): number {
  return designWidth;
}

/** 当前可视高度（设计像素）。正常恒为 640，保留成函数是为了不让人误以为它可变 */
export function viewportHeight(): number {
  return designHeight;
}

/** 当前相机缩放（基础 zoom × 用户缩放因子） */
export function currentZoom(): number {
  return canvasZoom * userZoom;
}

/**
 * 基础相机缩放（画布高 / VIEW_HEIGHT），**不含**用户缩放因子 userZoom。
 *
 * 世界场景（FarmScene）要用 currentZoom()，让玩家滚轮放大看地；
 * 固定界面（顶栏、工具栏、菜单等 UIScene）必须用本值 —— 界面贴在屏幕上，
 * 不该随用户的世界缩放一起放大，否则放大档下顶栏和底栏会被推出可视区。
 */
export function baseCanvasZoom(): number {
  return canvasZoom;
}

/** 当前用户缩放因子（1 全景 ~ 2 最大） */
export function getZoom(): number {
  return userZoom;
}

/** 设置用户缩放，自动夹到 [1, 2] */
export function setUserZoom(v: number): void {
  userZoom = clampZoom(v);
}

/**
 * 滚轮步进：上滚放大、下滚缩小，每步 step（默认 0.15），夹在 [1, 2]。
 * 返回步进后的缩放因子。
 */
export function stepZoom(direction: 1 | -1, step = 0.15): number {
  userZoom = clampZoom(userZoom + direction * step);
  return userZoom;
}

/** @deprecated 用 getZoom/setUserZoom。返回当前浮点缩放因子 */
export function getZoomLevel(): number {
  return userZoom;
}

/** @deprecated 用 setUserZoom。夹到 [1, 2] */
export function setZoomLevel(level: number): void {
  userZoom = clampZoom(level);
}

/** @deprecated 两档跳变已弃用，连续缩放下回到全景 1 */
export function toggleZoomLevel(): number {
  userZoom = ZOOM_MIN;
  return userZoom;
}

/** 可视区水平中心 —— 居中元素的锚点 */
export function viewportCenterX(): number {
  return designWidth / 2;
}

/**
 * 由画布尺寸推出视口。
 *
 * @param canvasWidth  画布像素宽（已含 RENDER_SCALE）
 * @param canvasHeight 画布像素高
 */
export function setCanvasSize(canvasWidth: number, canvasHeight: number): void {
  const zoom = canvasHeight / VIEW_HEIGHT;
  const width = canvasWidth / zoom;

  // 极小窗口（拖到很窄时）兜一个下限，免得界面元素缩成一团、
  // 也免得「视口比面板还窄」这类除零/负宽度的问题冒出来
  const nextWidth = Math.max(480, width);
  const nextHeight = Math.max(320, canvasHeight / zoom);

  const changed =
    Math.abs(nextWidth - designWidth) > 0.5 ||
    Math.abs(nextHeight - designHeight) > 0.5 ||
    Math.abs(zoom - canvasZoom) > 0.0001;

  designWidth = nextWidth;
  designHeight = nextHeight;
  canvasZoom = zoom;

  if (changed) {
    for (const fn of listeners) fn(designWidth, designHeight);
  }
}

/** 订阅视口变化，返回退订函数 */
export function onViewportChange(fn: (w: number, h: number) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * 居中摆放一个宽度为 `w` 的面板，返回它的左边界 x。
 *
 * 面板比视口还窄的时候会算出负数，这里夹一下 —— 宁可让面板贴着左边、
 * 右边溢出一点，也不要它跑到屏幕外面去（那样连拖都拖不回来）。
 */
export function centeredX(w: number, margin = 16): number {
  return Math.max(margin, (designWidth - w) / 2);
}

/**
 * 把「按 960 宽的版面居中」的内容，搬到真正居中的位置 —— 用相机偏移量表示。
 *
 * 弹窗类场景（货郎摊位、对话框、丰收宴、指标面板）的每一处坐标都是照
 * 960×640 的版面写的，面板本身居中在 x≈480。视口变宽后真正的中心是
 * `viewportWidth()/2`，两者差 Δ/2。
 *
 * 与其把几十个坐标逐个重算（漏一个就是「面板偏左」这种不好找的问题），
 * 不如把差值一次性加到相机的 scrollX 上：`setScrollX(-delta/2)` 之后，
 * 整块画布向右挪 delta/2，原本居中的内容自然居中，一行代码覆盖全部元素。
 *
 * 前提是这些场景**不滚动**（视口恰好铺满设计空间），弹窗场景都满足。
 * FarmScene 有相机跟随，不能用它。
 */
export function legacyOffsetX(): number {
  return -(designWidth - VIEW_WIDTH) / 2;
}
