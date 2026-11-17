import Phaser from 'phaser';

import { FONT_FAMILY, RENDER_SCALE } from '../config';
import { PALETTE } from '../data/palette';
import { addText } from './renderScale';
import { UI } from './ui/theme';

/**
 * 开屏（Splash）：进入游戏前的短暂品牌动画。
 *
 * 定位：产品化的第一印象，不是标题菜单（本游戏没有独立存档选择菜单，
 * 开局直接进 FarmScene）。这里只做一段「暖色山间晨景 + 木牌标题」的
 * 轻动画，约 2.6 秒后自动淡出进入农场；点击任意处 / 空格 / 回车可立即跳过。
 *
 * 全部程序化绘制，不依赖外部图片；配色沿用星露谷式饱和暖调。
 *
 * 坐标策略：开屏是全屏背景，**不套用 FarmScene 的设计视口自适应缩放**
 * （那套按 960×640 设计空间 + centerOn，宽屏 / headless 下可见范围会变，
 * 背景按 960×640 铺会右下出界）。这里直接 zoom=1、按画布实际尺寸铺满。
 * URL 带 ?skipSplash=1 时直接进游戏，供自动化冒烟测试跳过等待。
 */

// 天空三段暖带（上浅蓝 → 暖白绿 → 地平线暖黄）
const SKY_TOP = 0xa9d3ee;
const SKY_MID = 0xe9ecc4;
const SKY_HORIZON = 0xf6d98a;
const HILL_FAR = 0x7aa066;
const HILL_NEAR = 0x5c9650;
const SUN = 0xffd86b;
const SUN_RIM = 0xfff0b0;
const CLOUD = 0xffffff;

export class SplashScene extends Phaser.Scene {
  private leaving = false;
  private W = 0;
  private H = 0;

  constructor() {
    super('SplashScene');
  }

  create(): void {
    // 开屏全屏：取消设计视口缩放，按画布实际尺寸铺满
    const cam = this.cameras.main;
    cam.setZoom(1);
    this.W = this.scale.width;
    this.H = this.scale.height;
    cam.centerOn(this.W / 2, this.H / 2);
    cam.setBackgroundColor(SKY_TOP);

    // 自动化 / 调试：跳过开屏直接进农场
    if (new URLSearchParams(window.location.search).has('skipSplash')) {
      this.scene.start('FarmScene');
      return;
    }

    const cx = this.W / 2;

    this.drawSky();
    this.drawHills();
    this.animateSun(cx);
    this.animateClouds();
    this.drawGround();
    this.animateTitle(cx);
    this.drawHint(cx);

    // 点击 / 空格 / 回车立即进入（once：进 enter 后不会二次触发）
    this.input.once('pointerdown', () => this.enter());
    this.input.keyboard?.once('keydown-SPACE', () => this.enter());
    this.input.keyboard?.once('keydown-ENTER', () => this.enter());

    // 自动进入
    this.time.delayedCall(2600, () => this.enter());
  }

  /** 三段横带天空，铺满整个画布。 */
  private drawSky(): void {
    const g = this.add.graphics().setDepth(0);
    g.fillStyle(SKY_TOP, 1);
    g.fillRect(0, 0, this.W, this.H * 0.42);
    g.fillStyle(SKY_MID, 1);
    g.fillRect(0, this.H * 0.42, this.W, this.H * 0.2);
    g.fillStyle(SKY_HORIZON, 1);
    g.fillRect(0, this.H * 0.62, this.W, this.H * 0.16);
  }

  /** 两层台阶式山脊（像素风锯齿，不用平滑曲线）。 */
  private drawHills(): void {
    const g = this.add.graphics().setDepth(10);
    // 远山（更远、基线更高、颜色更浅偏灰绿）
    g.fillStyle(HILL_FAR, 1);
    g.beginPath();
    g.moveTo(0, this.H * 0.74);
    for (let x = 0; x <= this.W; x += 56) {
      const step = Math.floor(x / 56);
      g.lineTo(x, this.H * 0.74 - 18 - (step % 3) * 13);
    }
    g.lineTo(this.W, this.H * 0.74);
    g.lineTo(this.W, this.H);
    g.lineTo(0, this.H);
    g.closePath();
    g.fillPath();

    // 近山（更低、更靠前、颜色更饱和）
    g.fillStyle(HILL_NEAR, 1);
    g.beginPath();
    g.moveTo(0, this.H * 0.86);
    for (let x = 0; x <= this.W; x += 64) {
      const step = Math.floor(x / 64);
      g.lineTo(x, this.H * 0.86 - 16 - ((step + 1) % 3) * 11);
    }
    g.lineTo(this.W, this.H * 0.86);
    g.lineTo(this.W, this.H);
    g.lineTo(0, this.H);
    g.closePath();
    g.fillPath();
  }

  /** 太阳从右侧山后缓缓升起（避开中央木牌），带一圈暖色光晕。 */
  private animateSun(cx: number): void {
    const sunX = cx + this.W * 0.22;
    const yStart = this.H * 0.74;
    const yEnd = this.H * 0.56;
    const g = this.add.graphics().setDepth(8).setAlpha(0);
    g.fillStyle(SUN_RIM, 0.55);
    g.fillEllipse(sunX, yStart, 110, 110);
    g.fillStyle(SUN, 1);
    g.fillEllipse(sunX, yStart, 76, 76);
    this.tweens.add({
      targets: g,
      alpha: 1,
      y: yEnd - yStart,
      duration: 1400,
      ease: 'Sine.Out',
    });
  }

  /** 两朵方块云从左向右缓慢漂移，循环。 */
  private animateClouds(): void {
    const makeCloud = (x: number, y: number, s: number) => {
      const c = this.add.container(x, y).setDepth(12);
      const g = this.add.graphics();
      g.fillStyle(CLOUD, 0.92);
      g.fillRoundedRect(0, 10 * s, 130 * s, 24 * s, 10);
      g.fillRoundedRect(26 * s, 0, 70 * s, 30 * s, 12);
      c.add(g);
      this.tweens.add({
        targets: c,
        x: this.W + 180,
        duration: s > 1 ? 20000 : 15000,
        repeat: -1,
        ease: 'Linear',
      });
    };
    makeCloud(this.W * 0.16, this.H * 0.2, 1);
    makeCloud(this.W * 0.55, this.H * 0.28, 0.7);
  }

  /** 前景一条鲜绿草地，压住画面底部。 */
  private drawGround(): void {
    const g = this.add.graphics().setDepth(14);
    g.fillStyle(PALETTE.grass, 1);
    g.fillRect(0, this.H * 0.9, this.W, this.H * 0.1);
    g.fillStyle(PALETTE.grassLight, 1);
    g.fillRect(0, this.H * 0.9, this.W, 7);
  }

  /** 中央木牌标题：淡入并轻轻上浮。 */
  private animateTitle(cx: number): void {
    const boardW = Math.min(560, this.W * 0.72);
    const boardH = 148;
    const boardY = this.H * 0.46;

    const board = this.add.container(cx, boardY).setDepth(20).setAlpha(0);
    const g = this.add.graphics();
    // 外深棕框 + 内木底 + 板缝
    g.fillStyle(UI.colors.ink, 1);
    g.fillRoundedRect(-boardW / 2 - 11, -boardH / 2 - 11, boardW + 22, boardH + 22, 14);
    g.fillStyle(UI.colors.panel, 1);
    g.fillRoundedRect(-boardW / 2, -boardH / 2, boardW, boardH, 12);
    g.fillStyle(UI.colors.paperLine, 1);
    g.fillRect(-boardW / 2, -boardH / 5, boardW, 3);
    g.fillRect(-boardW / 2, boardH / 5, boardW, 3);
    board.add(g);

    const title = addText(this, 0, 0, '山间小院', {
      fontFamily: FONT_FAMILY,
      fontSize: '68px',
      fontStyle: 'bold',
      color: UI.font.text,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5).setPosition(0, -26);
    const sub = addText(this, 0, 0, '一方田舍 · 四季耕作', {
      fontFamily: FONT_FAMILY,
      fontSize: '24px',
      color: UI.font.dim,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5).setPosition(0, 36);
    board.add([title, sub]);

    this.tweens.add({
      targets: board,
      alpha: 1,
      y: boardY - 14,
      duration: 900,
      delay: 200,
      ease: 'Sine.Out',
    });
  }

  /** 底部「点击任意处开始」呼吸闪烁，落在前景草地上、米白字配深描边可读。 */
  private drawHint(cx: number): void {
    const hint = addText(this, cx, this.H * 0.955, '点击任意处开始', {
      fontFamily: FONT_FAMILY,
      fontSize: '22px',
      color: UI.font.onDark,
      stroke: '#172119',
      strokeThickness: 5,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5).setDepth(22).setAlpha(0.8);
    this.tweens.add({
      targets: hint,
      alpha: 0.25,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
  }

  /** 淡入深棕后进入农场；防重入。 */
  private enter(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.input.removeAllListeners();
    // 与 FarmScene 的 260ms 淡入拼成一次穿黑转场（ui/theme.ts 的 MOTION 刻度）
    this.cameras.main.fadeOut(380, 0x000000, 1);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('FarmScene');
    });
  }
}
