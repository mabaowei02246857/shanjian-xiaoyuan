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
    ink: 0x140c06,
    /** 顶栏 / 底栏底 */
    barBg: 0x2e1e10,
    /** 面板底 */
    panel: 0x3a2716,
    /** 面板内的次级底（行、槽位空态） */
    panelSoft: 0x4a2f18,
    /** 槽位 / 木槽 */
    slot: 0x6b4426,
    slotEmpty: 0x4a2f18,
    /** 槽位选中底 */
    slotSelected: 0x7a5230,
    /** 常规描边（浅木） */
    stroke: 0xc99a63,
    /** 选中 / 强调描边（金） */
    strokeGold: 0xffd54f,
    /** 面板外圈深色描边 */
    strokeDark: 0x1a110a,
    /** 可执行 / 可用的绿 */
    good: 0x5f7a36,
    coin: 0xffd54f,
    progressBg: 0x000000,
    progress: 0xd9a63f,
    shadow: 0x000000,
  },
  font: {
    text: '#f0e2c8',
    dim: '#c9b08a',
    gold: '#ffd54f',
    green: '#a5d6a7',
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
  const shadow = scene.add.rectangle(x + 3, y + 4, w, h, UI.colors.shadow, 0.35).setOrigin(0, 0);
  const bg = scene.add
    .rectangle(x, y, w, h, opts.fill ?? UI.colors.panel, opts.alpha ?? 0.97)
    .setOrigin(0, 0);
  bg.setStrokeStyle(1, UI.colors.stroke, 0.9);
  const outer = scene.add.rectangle(x - 3, y - 3, w + 6, h + 6, 0x000000, 0).setOrigin(0, 0);
  outer.setStrokeStyle(2, UI.colors.ink, 1);
  panel.add([shadow, bg, outer]);

  if (opts.headerH) {
    const band = scene.add.rectangle(x, y, w, opts.headerH, UI.colors.barBg, 0.55).setOrigin(0, 0);
    const line = scene.add
      .rectangle(x + 8, y + opts.headerH, w - 16, 1, UI.colors.stroke, 0.45)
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
  r.setStrokeStyle(1, UI.colors.stroke, 0.9);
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