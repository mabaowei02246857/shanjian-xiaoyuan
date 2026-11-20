import Phaser from 'phaser';

import { PALETTE, offscreen } from './shared';
import { BODY_ART, BODY_ART_ANCHOR } from './charArt';

/**
 * 四肢配色：从生成好的躯干插画里直接取样的同一套颜色。
 *
 * 四肢保持程序化（见 charArt.ts 顶部说明），但如果继续用旧的方块化
 * 调色板，插画躯干配一排纯色方块会显得像两个不同游戏的角色。
 */
const LIMB = {
  outline: 0x14100c,
  shirt: 0x5088b0,
  pants: 0x284868,
  boot: 0xc89050,
  skin: 0xf0c890,
} as const;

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
  /**
   * 贴图自身尺寸。悬挂时算 origin 要用它 —— 程序化部件是 32×44 整画布，
   * 插画躯干是裁切后的实际边长，混用同一常量会让 origin 直接算错位。
   */
  w: number;
  h: number;
}

/** 部件贴图名 → 各部件。down = 正面、up = 背面、side = 侧面 */
export type FarmerParts = Record<'down' | 'up' | 'side', Record<string, FarmerPart>>;

const KEY_PART = (facing: string, part: string): string => `sjy-part-${facing}-${part}`;

/**
 * 画一条腿：裤腿 + 圆头靴。
 *
 * 从「两个纯色方块」改成「描边 + 圆角 + 圆头鞋」，是为了跟插画躯干对上：
 * 插画是粗描边扁平色块，四肢如果还是硬边方块，走路时一眼就能看出是两套画风。
 *
 * 位置压在躯干左右两侧（左 8 / 右 17）：躯干插画只有 19px 宽（6.5~25.5），
 * 腿并排 7~26 正好落在里面，中间那道 2px 缝被躯干的深蓝背带裤盖住，
 * 看上去是「一人两条腿」而不是「一条宽裤腿」。
 */
function drawPartLeg(
  g: Phaser.GameObjects.Graphics,
  side: 'left' | 'right',
  shiftX = 0,
): void {
  const x = (side === 'left' ? 9 : 17) + shiftX;
  g.fillStyle(LIMB.outline);
  g.fillRoundedRect(x - 1, 29, 8, 13, 3);
  g.fillStyle(LIMB.pants);
  g.fillRoundedRect(x, 30, 6, 10, 2);
  // 靴：鞋头比裤腿宽 1px，摆到脚底正好落在 44
  g.fillStyle(LIMB.outline);
  g.fillRoundedRect(x - 1, 37, 9, 7, 2);
  g.fillStyle(LIMB.boot);
  g.fillRoundedRect(x, 38, 7, 5, 1.5);
}

/**
 * 画一条手臂：短袖 + 圆团手掌（不画手指，和插画里那只手一致）。
 *
 * x 的取法保证「手掌中心 = 贴图枢轴 x」—— 手持农具的位置是从这个枢轴反算的，
 * 偏 1px 工具就悬在手外面。
 */
function drawPartArm(
  g: Phaser.GameObjects.Graphics,
  side: 'left' | 'right',
  shiftX = 0,
): void {
  const x = (side === 'left' ? 4 : 22) + shiftX;
  g.fillStyle(LIMB.outline);
  g.fillRoundedRect(x - 1, 20, 8, 14, 3);
  g.fillStyle(LIMB.shirt);
  g.fillRoundedRect(x, 21, 6, 11, 2);
  // 手团画到 34：躯干下摆压在 33，手掌再多露 4px，走路时看得出在摆
  g.fillStyle(LIMB.outline);
  g.fillCircle(x + 3, 34.4, 3.9);
  g.fillStyle(LIMB.skin);
  g.fillCircle(x + 3, 34.0, 2.9);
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
        // 部件是矢量圆角形，跟着插画走平滑过滤；原来 NEAREST 会让描边出现锯齿
        scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
        g.destroy();
      }
      return { key, pivotX, pivotY, atX, atY, depth, w: FARMER_W, h: FARMER_H };
    };

    /**
     * 躯干优先取插画；纹理没加载成功就退回程序化躯干，
     * 保证任何情况下角色都不会变成隐形人。
     */
    const artUpper = (bank: (g: Phaser.GameObjects.Graphics) => void): FarmerPart => {
      const art = BODY_ART[facing];
      const tex = scene.textures.exists(art.key) ? scene.textures.get(art.key) : null;
      if (tex) {
        const src = tex.getSourceImage() as { width: number; height: number };
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
        return {
          key: art.key,
          // 锚点取贴图底边中点：插画主体就在腰部收口
          pivotX: src.width / 2,
          pivotY: src.height,
          atX: BODY_ART_ANCHOR.x,
          atY: BODY_ART_ANCHOR.y,
          depth: 3,
          w: src.width,
          h: src.height,
        };
      }
      return mk('upper', 16, 34, 16, 34, 3, bank);
    };

    if (facing === 'down' || facing === 'up') {
      // 背面与正面布局相同，区别只在头（后脑勺是头发、无五官）与衣襟
      const back = facing === 'up';
      return {
        upper: artUpper((g) => {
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
        // 近侧手也压在躯干之下（2.9 < 3）：插画自带泡泡袖，程序化直筒袖叠上去
        // 会变成「两层袖子」。压到下面后只露出手掌，袖子交给插画。
        armR: mk('armR', 25, 23, 25, 23, 2.9, (g) => drawPartArm(g, 'right')),
      };
    }

    return {
      upper: artUpper((g) => {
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
        // 侧身时近侧手臂藏在躯干后面，只从肩头露一点袖口（手中心对齐枢轴 12）
        drawPartArm(g, 'left', 5);
      }),
      legL: mk('legL', 14, 32, 14, 32, 1, (g) => drawPartLeg(g, 'left', 2)),
      legR: mk('legR', 18, 32, 18, 32, 2, (g) => drawPartLeg(g, 'right', -2)),
      armR: mk('armR', 22, 23, 22, 23, 2.9, (g) => {
        // 侧身只留一条前臂，位置压在躯干轮廓内（22px 宽，5~27）——
        // 插画的肩是斜肩+泡泡袖，程序化直筒袖放在外面会像挂在身上的零件
        drawPartArm(g, 'right', -3);
      }),
    };
  };

  return { down: build('down'), up: build('up'), side: build('side') };
}
