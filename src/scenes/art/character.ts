import Phaser from 'phaser';

import { PALETTE, offscreen } from './shared';

export const FARMER_W = 32;
export const FARMER_H = 44;

/** 角色朝向。side 用于左右，靠 flipX 复用同一张 */
export type Facing = 'down' | 'up' | 'side';

const KEY_FARMER = (f: Facing) => `sjy-farmer-${f}`;
export function makeFarmerTextures(scene: Phaser.Scene): Record<Facing, string> {
  const facings: Facing[] = ['down', 'up', 'side'];
  for (const f of facings) {
    const key = KEY_FARMER(f);
    if (scene.textures.exists(key)) continue;

    const g = offscreen(scene);
    if (f === 'down') drawFarmerFront(g);
    else if (f === 'up') drawFarmerBack(g);
    else drawFarmerSide(g);

    g.generateTexture(key, FARMER_W, FARMER_H);
    g.destroy();
  }
  return { down: KEY_FARMER('down'), up: KEY_FARMER('up'), side: KEY_FARMER('side') };
}

/** 腿脚：三个朝向共用（朝向差异只在上半身） */
function drawLegs(g: Phaser.GameObjects.Graphics): void {
  // 裤
  g.fillStyle(PALETTE.pants);
  g.fillRoundedRect(9, 30, 14, 9, 2);
  // 鞋
  g.fillStyle(PALETTE.boot);
  g.fillRoundedRect(8, 37, 7, 5, 2);
  g.fillRoundedRect(17, 37, 7, 5, 2);
}

/** 草帽：平檐 + 台阶式锥顶（方块化，不用椭圆/三角）。朝向只影响帽檐偏移 */
function drawHat(g: Phaser.GameObjects.Graphics, cx: number, tilt: number): void {
  // 帽檐：两层横条
  g.fillStyle(PALETTE.hatDark);
  g.fillRect(cx - 16 + tilt, 10, 32, 4);
  g.fillStyle(PALETTE.hat);
  g.fillRect(cx - 14 + tilt, 7, 28, 3);
  // 锥顶：两级台阶
  g.fillStyle(PALETTE.hat);
  g.fillRect(cx - 6 + tilt, 4, 12, 3);
  g.fillRect(cx - 3 + tilt, 1, 6, 3);
}

/** 面向镜头 */
function drawFarmerFront(g: Phaser.GameObjects.Graphics): void {
  drawLegs(g);

  // 手臂（在身体两侧，先画以免被身体盖住）
  g.fillStyle(PALETTE.shirtDark);
  g.fillRoundedRect(4, 22, 6, 11, 3);
  g.fillRoundedRect(22, 22, 6, 11, 3);
  g.fillStyle(PALETTE.skin);
  g.fillCircle(7, 33, 3);
  g.fillCircle(25, 33, 3);

  // 身体
  g.fillStyle(PALETTE.shirt);
  g.fillRoundedRect(8, 21, 16, 13, 3);
  // 衣襟
  g.fillStyle(PALETTE.shirtDark);
  g.fillRect(15, 23, 2, 10);

  // 头
  g.fillStyle(PALETTE.skin);
  g.fillCircle(16, 15, 8);

  // 眼睛
  g.fillStyle(PALETTE.outline);
  g.fillCircle(13, 15, 1.4);
  g.fillCircle(19, 15, 1.4);

  drawHat(g, 16, 0);
}

/** 背对镜头 */
function drawFarmerBack(g: Phaser.GameObjects.Graphics): void {
  drawLegs(g);

  g.fillStyle(PALETTE.shirtDark);
  g.fillRoundedRect(4, 22, 6, 11, 3);
  g.fillRoundedRect(22, 22, 6, 11, 3);
  g.fillStyle(PALETTE.skin);
  g.fillCircle(7, 33, 3);
  g.fillCircle(25, 33, 3);

  g.fillStyle(PALETTE.shirt);
  g.fillRoundedRect(8, 21, 16, 13, 3);

  // 后脑勺是头发，不画五官
  g.fillStyle(PALETTE.hair);
  g.fillCircle(16, 15, 8);

  drawHat(g, 16, 0);
}

/** 侧面（默认朝右，朝左用 flipX） */
function drawFarmerSide(g: Phaser.GameObjects.Graphics): void {
  drawLegs(g);

  // 身体略窄
  g.fillStyle(PALETTE.shirt);
  g.fillRoundedRect(10, 21, 13, 13, 3);

  // 前臂
  g.fillStyle(PALETTE.shirtDark);
  g.fillRoundedRect(19, 23, 6, 10, 3);
  g.fillStyle(PALETTE.skin);
  g.fillCircle(22, 33, 3);

  // 头（侧脸稍窄）
  g.fillStyle(PALETTE.skin);
  g.fillEllipse(17, 15, 14, 16);

  // 侧脸只露一只眼，且靠前
  g.fillStyle(PALETTE.outline);
  g.fillCircle(21, 15, 1.4);

  drawHat(g, 17, 1);
}
export interface FarmerPart {
  key: string;
  /** 旋转支点在贴图内的像素坐标 */
  pivotX: number;
  pivotY: number;
  /** 支点在角色整体坐标（32×44）里的位置，用于摆位 */
  atX: number;
  atY: number;
  /** 绘制顺序：小的先画，大的后画（头要盖住肩膀） */
  depth: number;
}

/** 部件贴图名 → 各部件。down = 正面、up = 背面、side = 侧面 */
export type FarmerParts = Record<'down' | 'up' | 'side', Record<string, FarmerPart>>;

const KEY_PART = (facing: string, part: string): string => `sjy-part-${facing}-${part}`;

/** 画一条腿（裤 + 鞋），方块化硬边 */
function drawPartLeg(g: Phaser.GameObjects.Graphics, side: 'left' | 'right'): void {
  const x = side === 'left' ? 9 : 17;
  g.fillStyle(PALETTE.pants);
  g.fillRect(x, 31, 7, 10);
  g.fillStyle(PALETTE.boot);
  g.fillRect(x - 1, 41, 7, 3);
}

/** 画一条手臂（袖 + 方块手） */
function drawPartArm(g: Phaser.GameObjects.Graphics, side: 'left' | 'right'): void {
  const x = side === 'left' ? 4 : 22;
  g.fillStyle(PALETTE.shirtDark);
  g.fillRect(x, 21, 6, 12);
  g.fillStyle(PALETTE.skin);
  g.fillRect(x + 2, 33, 4, 4);
}

/**
 * 生成两套人物部件（正面 / 侧面），共 5×2 = 10 张小贴图。
 *
 * 尺寸仍是 32×44 —— 与原来的整图一致，**摆位完全不用改**，
 * 这样 depth、碰撞、跟随相机的逻辑一行都不用动。
 */
export function makeFarmerParts(scene: Phaser.Scene): FarmerParts {
  const build = (facing: 'down' | 'up' | 'side'): Record<string, FarmerPart> => {
    const mk = (
      part: string,
      pivotX: number,
      pivotY: number,
      atX: number,
      atY: number,
      depth: number,
      draw: (g: Phaser.GameObjects.Graphics) => void,
    ): FarmerPart => {
      const key = KEY_PART(facing, part);
      if (!scene.textures.exists(key)) {
        const g = offscreen(scene);
        draw(g);
        g.generateTexture(key, FARMER_W, FARMER_H);
        // 像素风：最近邻硬边，禁止平滑
        scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        g.destroy();
      }
      return { key, pivotX, pivotY, atX, atY, depth };
    };

    if (facing === 'down' || facing === 'up') {
      // 背面与正面布局相同，区别只在头（后脑勺是头发、无五官）与衣襟
      const back = facing === 'up';
      return {
        upper: mk('upper', 16, 34, 16, 34, 3, (g) => {
          drawHat(g, 16, 0);
          if (back) {
            // 后脑勺：方块头发（略收窄，避免头身同宽）
            g.fillStyle(PALETTE.hair);
            g.fillRect(9, 8, 14, 13);
          } else {
            // 方脸 + 两个方块眼睛（头略收窄、上移，躯干拉长，改善头身比）
            g.fillStyle(PALETTE.skin);
            g.fillRect(9, 8, 14, 13);
            g.fillStyle(PALETTE.outline);
            g.fillRect(12, 13, 2, 2);
            g.fillRect(18, 13, 2, 2);
          }
          g.fillStyle(PALETTE.shirt);
          g.fillRect(8, 20, 16, 15);
          if (!back) {
            g.fillStyle(PALETTE.shirtDark);
            g.fillRect(15, 22, 2, 11);
          }
        }),
        // 远侧手臂先画（会被躯干压住），后侧腿同理
        armL: mk('armL', 7, 23, 7, 23, 1, (g) => drawPartArm(g, 'left')),
        legL: mk('legL', 12, 32, 12, 32, 0, (g) => drawPartLeg(g, 'left')),
        legR: mk('legR', 20, 32, 20, 32, 2, (g) => drawPartLeg(g, 'right')),
        armR: mk('armR', 25, 23, 25, 23, 4, (g) => drawPartArm(g, 'right')),
      };
    }

    return {
      upper: mk('upper', 16, 34, 16, 34, 3, (g) => {
        drawHat(g, 17, 1);
        // 方侧脸 + 一只方块眼（头略收短，躯干拉长）
        g.fillStyle(PALETTE.skin);
        g.fillRect(10, 8, 14, 13);
        g.fillStyle(PALETTE.outline);
        g.fillRect(20, 13, 2, 2);
        g.fillStyle(PALETTE.shirt);
        g.fillRect(10, 20, 13, 15);
      }),
      armL: mk('armL', 12, 23, 12, 23, 0, (g) => {
        // 侧身时只有一条手臂明显，另一条藏在身体里
        g.fillStyle(PALETTE.shirtDark);
        g.fillRect(8, 21, 5, 12);
      }),
      legL: mk('legL', 14, 32, 14, 32, 1, (g) => drawPartLeg(g, 'left')),
      legR: mk('legR', 18, 32, 18, 32, 2, (g) => drawPartLeg(g, 'right')),
      armR: mk('armR', 20, 23, 20, 23, 4, (g) => {
        // 前臂：略微前伸，是侧面视角的手臂 + 方块手
        g.fillStyle(PALETTE.shirtDark);
        g.fillRect(19, 22, 6, 12);
        g.fillStyle(PALETTE.skin);
        g.fillRect(21, 33, 4, 4);
      }),
    };
  };

  return { down: build('down'), up: build('up'), side: build('side') };
}
