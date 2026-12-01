import type Phaser from 'phaser';

/**
 * 界面设计令牌（Design Tokens）—— “3A 级 UI”的地基。
 *
 * 3A 作品的界面之所以显得「精良」，靠的不是某一张漂亮面板，而是
 * **所有表面共用同一套规则**：同一组颜色、同一档间距、同一种描边层级、
 * 同一类投影。任何面板单看都不惊艳，放在一起就「是一个世界的东西」。
 *
 * 本文件就是那个「同一套规则」的唯一出处：
 *   - 颜色 / 文本色集中在 `UI`；
 *   - 「面板长什么样」集中在 `addPanelFrame`（投影 + 双层描边 + 可选标题带）；
 *   - 「胶囊状信息块」集中在 `addPill`（顶栏三段、状态徽章都用它）。
 *
 * 改风格只改这里，不要再到各场景里抄十六进制。
 */
export const UI = {
  colors: {
    /** 最深的描边与投影（近乎黑的暖棕） */
    ink: 0x172119,
    /** 顶栏 / 底栏底 */
    barBg: 0x1f2a21,
    /** 次级 HUD 底板 */
    barSoft: 0x283c2e,
    /** 面板底 */
    panel: 0xefe3c2,
    /** 面板内的次级底（行、槽位空态） */
    panelSoft: 0xf8efd8,
    /** 纸面板中的低对比区域 */
    panelMuted: 0xdfd0a8,
    /** 槽位 / 木槽 */
    slot: 0x354a3b,
    slotEmpty: 0x293a30,
    /** 未选中但已有工具/物品的槽位底：比 slot 略提亮一档，仍明显暗于 slotSelected */
    slotIdle: 0x405643,
    /** 槽位选中底 */
    slotSelected: 0x5b724c,
    /** 常规描边（浅木） */
    stroke: 0xb9a879,
    /** 选中 / 强调描边（金） */
    strokeGold: 0xe1b852,
    /** 面板外圈深色描边 */
    strokeDark: 0x172119,
    /** 可执行 / 可用的绿 */
    good: 0x6f8b55,
    terracotta: 0xb96340,
    terracottaDark: 0x82462f,
    coin: 0xd6a53d,
    progressBg: 0x263029,
    progress: 0xd1a24b,
    water: 0x6d9baa,
    paperLine: 0xc5b78e,
    shadow: 0x0d150f,
  },
  font: {
    text: '#2b3127',
    dim: '#5f5843',
    /** 已完成 / 已过期 / 不可执行：统一灰色，不再与可操作项争视线 */
    disabled: '#77776f',
    onDark: '#f5ead0',
    onDarkDim: '#a9b6a1',
    gold: '#e1b852',
    goldInk: '#98691f',
    green: '#dbe7c7',
    greenInk: '#5e784a',
    warn: '#ffcc80',
    bad: '#e0a3a3',
  },
} as const;

export interface PanelFrameOptions {
  fill?: number;
  alpha?: number;
  /** 顶部标题带高度；不传则不画标题带 */
  headerH?: number;
}

/**
 * 统一面板框架：右下投影 + 面板底 + 内圈浅木描边 + 外圈深色描边（+ 可选标题带）。
 *
 * 「双层描边 + 偏移投影」是暖木 UI 立体感的关键：单层描边在草地上会糊成一片，
 * 外圈深色把面板从世界里「切」出来，内圈浅木给出材质，投影让它浮起来。
 *
 * 返回面板底矩形（调用方一般不需要再动它；返回只为兼容旧写法）。
 */
export function addPanelFrame(
  scene: Phaser.Scene,
  panel: Phaser.GameObjects.Container,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: PanelFrameOptions = {},
): Phaser.GameObjects.Rectangle {
  const shadow = scene.add.rectangle(x + 4, y + 5, w, h, UI.colors.shadow, 0.38).setOrigin(0, 0);
  const bg = scene.add
    .rectangle(x, y, w, h, opts.fill ?? UI.colors.panel, opts.alpha ?? 0.97)
    .setOrigin(0, 0);
  bg.setStrokeStyle(1, UI.colors.stroke, 1);
  const outer = scene.add.rectangle(x - 3, y - 3, w + 6, h + 6, 0x000000, 0).setOrigin(0, 0);
  outer.setStrokeStyle(2, UI.colors.ink, 1);
  const inner = scene.add.rectangle(x + 4, y + 4, w - 8, h - 8, 0xffffff, 0).setOrigin(0, 0);
  inner.setStrokeStyle(1, UI.colors.panelSoft, 0.45);
  panel.add([shadow, bg, outer, inner]);

  if (opts.headerH) {
    const band = scene.add
      .rectangle(x + 2, y + 2, w - 4, opts.headerH - 2, UI.colors.barSoft, 0.16)
      .setOrigin(0, 0);
    const line = scene.add
      .rectangle(x + 10, y + opts.headerH, w - 20, 1, UI.colors.paperLine, 0.8)
      .setOrigin(0, 0);
    panel.add([band, line]);
  }
  return bg;
}

/**
 * 胶囊信息块：顶栏「节气 / 当日进度 / 金钱」、状态徽章的统一外形。
 * 圆角在像素风里用「小高度 + 描边」表达，比真的圆角矩形更贴合风格。
 */
export function addPill(
  scene: Phaser.Scene,
  opts: { x: number; y: number; w: number; h: number; fill?: number; alpha?: number },
): Phaser.GameObjects.Rectangle {
  const r = scene.add
    .rectangle(opts.x, opts.y, opts.w, opts.h, opts.fill ?? UI.colors.barBg, opts.alpha ?? 0.92)
    .setOrigin(0, 0);
  r.setStrokeStyle(1, UI.colors.stroke, 0.82);
  return r;
}
/**
 * 界面动效刻度（界面转换方式的统一出处）。
 *
 * 规则：**打开有仪式感，关闭零延迟**。
 *   - 打开：淡入 + 轻微上浮（Sine.easeOut）—— 告诉玩家「新面板来了」；
 *   - 关闭：立即隐藏。关闭动画再短也是在拦住「我看完了」这个意图，不如没有。
 * 场景级转场：开屏淡出 → 农场淡入，两段拼成一次穿黑转场。
 */
export const MOTION = {
  /** 面板浮现时长（ms） */
  panelInMs: 170,
  /** 面板浮现时的上浮位移（px） */
  risePx: 6,
  /** 遮罩淡入时长（ms） */
  maskInMs: 140,
  /** 农场抵达淡入（ms） */
  arriveMs: 260,
  /** 开屏淡出（ms） */
  splashOutMs: 380,
} as const;

/** 面板浮现：淡入 + 上浮。重复开合先杀掉旧补间，避免连点把面板弹没 */
export function panelIn(scene: Phaser.Scene, panel: Phaser.GameObjects.Container): void {
  scene.tweens.killTweensOf(panel);
  panel.setVisible(true);
  panel.setAlpha(0);
  panel.y += MOTION.risePx;
  scene.tweens.add({
    targets: panel,
    alpha: 1,
    y: panel.y - MOTION.risePx,
    duration: MOTION.panelInMs,
    ease: 'Sine.easeOut',
  });
}

/** 遮罩淡入到目标透明度（关闭不做动画，直接隐藏） */
export function maskIn(scene: Phaser.Scene, mask: Phaser.GameObjects.Rectangle, targetAlpha: number): void {
  scene.tweens.killTweensOf(mask);
  mask.setVisible(true);
  mask.setAlpha(0);
  scene.tweens.add({
    targets: mask,
    alpha: targetAlpha,
    duration: MOTION.maskInMs,
    ease: 'Sine.easeOut',
  });
}
