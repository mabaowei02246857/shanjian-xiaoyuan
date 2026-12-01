import Phaser from 'phaser';

import './style.css';
import { RENDER_SCALE } from './config';
import { setCanvasSize } from './layout';
import { DialogueScene } from './scenes/DialogueScene';
import { FarmScene } from './scenes/FarmScene';
import { FestivalScene } from './scenes/FestivalScene';
import { SfxScene } from './scenes/SfxScene';
import { ShopScene } from './scenes/ShopScene';
import { SplashScene } from './scenes/SplashScene';
import { TitleScene } from './scenes/TitleScene';
import { UIScene } from './scenes/UIScene';
import { buildProbes } from './debug/probes';
import { mountGameShell } from './dom/gameShell';

/**
 * 入口：装配 Phaser 游戏实例。
 *
 * 场景注册顺序即渲染顺序 —— UIScene 在 FarmScene 之后注册，
 * 因此始终绘制在主场景之上；两者并行运行，互不切换。
 * ShopScene 与 DialogueScene 最后注册，按需由 UIScene 启停，盖在 HUD 之上。
 *
 * 画布尺寸 = 设计尺寸 × RENDER_SCALE。世界坐标仍是 960×640 那一套，
 * 各场景用相机 setZoom(RENDER_SCALE) 把世界铺满更大的后备缓冲，
 * 从而在大屏上不再被拉伸糊掉。详见 config.ts 中 RENDER_SCALE 的注释。
 */

/**
 * 画布尺寸策略：**铺满整个窗口，不留黑边**。
 *
 * 以前用的是 `Scale.FIT` + 固定 960×640 —— 只要窗口不是 3:2，
 * 画面就被等比缩到窗口中间，两侧（16:9 时是左右）留下黑带。
 * 改用 `Scale.NONE` 由我们自己管尺寸：
 *
 *   画布后备缓冲 = 窗口尺寸 × RENDER_SCALE     ← 2 倍缓冲，放大后仍然清晰
 *   画布 CSS 尺寸 = 窗口尺寸                   ← 铺满，且与物理像素 1:1（DPR=1 时）
 *   相机缩放     = 画布高 / 640               ← 垂直恒定可见 640 设计像素
 *
 * 于是纵向的界面坐标（顶栏 0..46、工具栏 574..640）全部原样有效，
 * 只有横向要跟着可视宽度走（见 layout.ts）。
 */
function readWindowSize(): { w: number; h: number } {
  // 下限兜底：窗口拖到极窄时（或某些嵌入式 webview）不要让宽高变成 0
  return {
    w: Math.max(480, window.innerWidth || 960),
    h: Math.max(320, window.innerHeight || 640),
  };
}

const initialSize = readWindowSize();

// 必须在建 Game 之前把视口算好 —— 各个场景是在 boot 期间 create() 的，
// 那时它们就会读 viewportWidth() 来摆界面，晚了第一帧就会摆错位置
setCanvasSize(initialSize.w * RENDER_SCALE, initialSize.h * RENDER_SCALE);

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  // 像素风（路线 A 第 1 步）：关抗锯齿让形状边缘成硬台阶，坐标取整避免半像素抖动。
  // Phaser 的 pixelArt 只等价于 antialias:false + roundPixels:true，**不改纹理过滤**，
  // 因此文字不会因此毛边；美术贴图的 NEAREST 硬边在美术块状改造时逐张贴图设置。
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  width: Math.round(initialSize.w * RENDER_SCALE),
  height: Math.round(initialSize.h * RENDER_SCALE),
  backgroundColor: '#6f8956',
  scale: {
    mode: Phaser.Scale.NONE,
    autoCenter: Phaser.Scale.NO_CENTER,
    // 画布由上面那套逻辑手动尺寸，这里关掉 Phaser 的自适应
    expandParent: false,
  },
  // 数组里只有第一个会自动启动（SplashScene 开屏动画），它结束后 start
  // TitleScene（标题 / 存档选择），选好时空再 start FarmScene；其余场景按需
  // 由 FarmScene / UIScene launch。
  // 注：原 MetricsScene（指标面板）已迁到 DOM 覆盖层（src/dom/metricsPanel.ts），
  // 不再注册为 Phaser 场景；F10 由 UIScene 直接开关 DOM 面板。
  scene: [SplashScene, TitleScene, FarmScene, UIScene, SfxScene, ShopScene, DialogueScene, FestivalScene],
};

// 右键是「切地图」的操作键（需求 10/17）：在页面级也拦掉浏览器右键菜单。
// Phaser 的 disableContextMenu 只覆盖画布，这里再兜一层 —— 菜单一旦弹出来，
// 玩家会以为「右键没反应」，这类困惑排查起来很费时间
document.addEventListener('contextmenu', (e) => e.preventDefault());

const game = new Phaser.Game(config);
mountGameShell();

/**
 * 把画布重新铺满窗口。
 *
 * `Scale.NONE` 模式下 Phaser 只在内部 zoom 变化时才改写 canvas 的 CSS 尺寸
 * （见 `ScaleManager.updateScale`），所以这里自己写一次：
 * 后备缓冲是窗口尺寸的 RENDER_SCALE 倍，CSS 尺寸等于窗口尺寸。
 * 两者之比就是「1 个画布像素 = 1/RENDER_SCALE 个 CSS 像素」，Phaser 的
 * 指针换算会自动认这个比例，不必再手工折算输入坐标。
 */
function applyViewport(): void {
  const { w, h } = readWindowSize();
  const canvasW = Math.round(w * RENDER_SCALE);
  const canvasH = Math.round(h * RENDER_SCALE);

  game.scale.resize(canvasW, canvasH);
  game.canvas.style.width = `${w}px`;
  game.canvas.style.height = `${h}px`;

  /**
   * 这一句不能省。
   *
   * Phaser 把「CSS 像素 → 画布像素」的比例缓存在 `displayScale` 里，
   * 而它只在 `refresh()` 里按 `后备缓冲尺寸 / canvas.getBoundingClientRect()` 重算。
   * `scale.resize()` 只更新了缓冲与 bounds，**不会**重算它们之间的比值 ——
   * 于是上面刚把 CSS 尺寸改成窗口大小，Phaser 却仍按「CSS 尺寸 == 缓冲尺寸」换算。
   *
   * 后果非常隐蔽：画面完全正常，只是所有点击的落点都差一个 RENDER_SCALE 的倍数
   * （2026-10-01 实测：点击一律落在目标左侧/上方约一半处，地块却看起来点得中）。
   * 表现是「按钮点了没反应」，而按钮本身其实是好的。
   */
  game.scale.refresh();

  // 放在 resize 之后：先让渲染器改好后备缓冲，再通知各场景重新摆位，
  // 否则场景会按旧缓冲算一次布局、下一帧又要再来一遍（闪一下）
  setCanvasSize(canvasW, canvasH);
}

game.events.once(Phaser.Core.Events.READY, () => {
  applyViewport();

  let pending = 0;
  window.addEventListener('resize', () => {
    // 去抖：拖动窗口边框时 resize 会连发几十次，每次都让五六个场景重排
    // 界面是无谓的开销，也容易在两次之间露出中间态的排版
    window.clearTimeout(pending);
    pending = window.setTimeout(applyViewport, 80);
  });
});

/**
 * 调试 / 端到端测试探针集中在 src/debug/probes.ts（只读状态钩子 + 等价玩家操作的调试动作），
 * 装配完 Phaser 实例后注册到 globalThis.__SJY__；探针不参与玩法规则。
 */
(globalThis as unknown as Record<string, unknown>).__SJY__ = buildProbes(game);
