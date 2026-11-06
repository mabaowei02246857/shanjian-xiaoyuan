import Phaser from 'phaser';

import { TILE } from '../config';
import { CROPS } from '../data/crops';
// 环境结构色板（木/树冠/石/剪影），别名 ENV 以避开本文件内的角色 PALETTE
import { PALETTE as ENV } from '../data/palette';
import type { ToolId } from '../data/tools';
import type { CropStage } from '../types/game';

/**
 * 程序化美术 —— 把角色、作物、土壤质感在运行时画成纹理。
 *
 * 为什么用代码画，而不是引入图片素材：
 *   1. **零授权负担** —— 任务 1.4「素材选型与授权登记」可以直接写
 *      「全部程序化生成，未引入外部图片素材」，不必逐个登记来源；
 *   2. **风格天然统一** —— 所有元素出自同一套调色板与同一套绘制规则，
 *      不会出现「几个素材拼在一起」的拼贴感；
 *   3. **能与节气色彩系统联动** —— 颜色是参数而不是画死的像素，
 *      季节换了调一下色就行，不用重新出图；
 *   4. **体积零增加** —— 纹理在运行时生成，不进构建产物（15 MB 预算不受影响）。
 *
 * 代价是细节不如手绘素材。对一个课程原型的「视觉签名」来说，
 * 风格一致比单点细节更重要 —— 这也是《游戏设定》形象设计章的主张。
 *
 * 本文件属于场景层（依赖 Phaser），符合 layering.test.ts 的分层约束。
 */

// ---------------------------------------------------------------------------
// 调色板：集中定义，便于整体调整风格
// ---------------------------------------------------------------------------

export const PALETTE = {
  /** 草帽（斗笠） */
  hat: 0xd8b871,
  hatDark: 0xb5964f,
  /** 皮肤 */
  skin: 0xf0c9a4,
  /** 头发 */
  hair: 0x4a3524,
  /** 上衣：靛蓝布衣，与土地色形成冷暖对比 */
  shirt: 0x5a86bd,
  shirtDark: 0x466a99,
  /** 裤 */
  pants: 0x6d5c40,
  /** 鞋 */
  boot: 0x3a2f21,
  /** 作物茎叶（生长中的绿） */
  leaf: 0x5f9e3a,
  leafDark: 0x477a2a,
  /** 成熟果实：金黄 —— 与状态冗余编码一致（成熟恒为金黄，不随节气变） */
  fruit: 0xf2a93b,
  fruitDark: 0xd1892a,
  /** 枯萎 */
  wilt: 0x8a7546,
  wiltDark: 0x6d5c37,
  /** 线条（轮廓） */
  outline: 0x2f2418,
} as const;

/** 角色纹理尺寸（设计空间像素）。TILE = 48，留出边距避免和邻格贴住 */
export const FARMER_W = 32;
export const FARMER_H = 44;

/** 角色朝向。side 用于左右，靠 flipX 复用同一张 */
export type Facing = 'down' | 'up' | 'side';

const KEY_FARMER = (f: Facing) => `sjy-farmer-${f}`;
const KEY_SOIL = 'sjy-soil-grain';

/** 建一个不加入显示列表的 Graphics，用于离屏绘制 */
function offscreen(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  return scene.make.graphics({ x: 0, y: 0 }, false);
}

// ---------------------------------------------------------------------------
// 角色
// ---------------------------------------------------------------------------

/**
 * 生成三个朝向的角色纹理。
 *
 * 造型要点：斗笠 + 蓝布衣 + 卷起裤脚 —— 一眼能认出是「下地的农人」，
 * 这比堆细节更重要（《游戏设定》的「视觉签名」主张）。
 */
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

/**
 * 人物部件（2026-10-04）—— 让角色真的会动。
 *
 * ## 为什么要拆部件
 *
 * 原来角色是**一整张贴图**（32×44，含帽/头/躯干/双腿），靠切换纹理表示朝向。
 * 整张图没法让腿单独摆动、手臂单独挥砍 —— 玩家反馈「要能走路的腿和
 * 挥动工具的手臂」，靠换图只能做「四向行走帧」这种笨办法。
 *
 * 拆成 5 件（上半身 / 左右腿 / 左右臂）之后：
 *   - 走路 = 两条腿绕髋部反相摆动 + 两条臂绕肩部反相轻摆
 *   - 挥工具 = 右臂绕肩大幅摆动（带工具贴图）
 * 同一套部件同时满足两个需求，不用画两倍数量的帧。
 *
 * ## 枢轴（pivot）是关键
 *
 * 每张部件贴图都记一个「该绕哪儿转」。腿绕髋、手臂绕肩、上下身绕胯 ——
 * 转错地方，人看起来就是「整块在飘」而不是「关节在动」。
 * 枢轴用**贴图内的像素坐标**表示，FarmScene 组装时换算成相对容器的偏移。
 */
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

// ---------------------------------------------------------------------------
// 作物
// ---------------------------------------------------------------------------

/**
 * 生成「每种作物 × 五个生长阶段」的专属纹理（12 × 5 = 60 张）。
 *
 * 为什么按作物区分：试玩反馈「植物图片单一」—— 此前 12 种作物共用一套形状，
 * 成熟果实也全是金黄，玩家种什么都一个样。现在分四类形状骨架
 * （藤蔓/灌木/高杆/根茎）× 各自的果实色，一眼能认出「这块种的是番茄」。
 *
 * 不变的约定：成熟=果实色鲜亮、枯萎=枯棕下垂 —— 状态冗余编码仍跨作物一致，
 * 玩家在任何季节都认得出「这块熟了 / 这块死了」。
 */
export function makeCropTextures(scene: Phaser.Scene): Record<string, Record<CropStage, string>> {
  const table: Record<string, Record<CropStage, string>> = {};
  for (const crop of CROPS) {
    const stages: CropStage[] = ['seed', 'sprout', 'growing', 'mature', 'wilted'];
    const perStage = {} as Record<CropStage, string>;
    for (const stage of stages) {
      const key = `sjy-crop-${crop.id}-${stage}`;
      if (!scene.textures.exists(key)) {
        const g = offscreen(scene);
        drawCrop(g, stage, crop.shape, crop.fruitColor);
        g.generateTexture(key, TILE, TILE);
        scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        g.destroy();
      }
      perStage[stage] = key;
    }
    table[crop.id] = perStage;
  }
  return table;
}

/** 作物纹理内的地面基线 y（纹理是 TILE×TILE，作物从这条线往上长） */
const GROUND_Y = TILE - 6;

/** 幼芽与种子阶段：各作物共用形状（刚发芽的苗都长得差不多，符合真实） */
function drawSeedling(g: Phaser.GameObjects.Graphics, stage: CropStage): void {
  const cx = TILE / 2;
  if (stage === 'seed') {
    g.fillStyle(PALETTE.wiltDark, 0.55);
    g.fillRect(cx - 8, GROUND_Y - 3, 16, 6);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 1, GROUND_Y - 6, 3, 6);
    return;
  }
  // sprout
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 1, GROUND_Y - 8, 2, 8);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 9, GROUND_Y - 11, 8, 5);
  g.fillRect(cx + 5, GROUND_Y - 11, 8, 5);
}

function drawWilted(g: Phaser.GameObjects.Graphics): void {
  const cx = TILE / 2;
  g.fillStyle(PALETTE.wiltDark);
  g.fillRect(cx - 1.5, GROUND_Y - 14, 3, 14);
  g.fillStyle(PALETTE.wilt);
  g.fillRect(cx - 13, GROUND_Y - 14, 11, 5);
  g.fillRect(cx + 3, GROUND_Y - 12, 11, 5);
  g.fillRect(cx - 8.5, GROUND_Y - 17, 9, 5);
}

/** 藤蔓类（黄瓜/丝瓜）：细藤爬架，成熟时垂挂细长果 */
function drawVine(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.lineStyle(2.5, PALETTE.leafDark, 1);
    g.beginPath();
    g.moveTo(cx, GROUND_Y);
    g.lineTo(cx + 3, GROUND_Y - 14);
    g.lineTo(cx - 3, GROUND_Y - 24);
    g.strokePath();
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 13, GROUND_Y - 15, 10, 6);
    g.fillRect(cx + 3, GROUND_Y - 21, 10, 6);
    return;
  }
  // mature：藤更高 + 两个垂挂长果（方块果）
  g.lineStyle(3, PALETTE.leafDark, 1);
  g.beginPath();
  g.moveTo(cx, GROUND_Y);
  g.lineTo(cx + 4, GROUND_Y - 18);
  g.lineTo(cx - 4, GROUND_Y - 30);
  g.strokePath();
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 14, GROUND_Y - 19, 11, 6);
  g.fillRect(cx + 3, GROUND_Y - 25, 11, 6);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 9, GROUND_Y - 26, 6, 14);
  g.fillRect(cx + 4, GROUND_Y - 32, 6, 14);
  g.fillStyle(fruit);
  g.fillRect(cx - 8, GROUND_Y - 25, 4, 11);
  g.fillRect(cx + 5, GROUND_Y - 31, 4, 11);
}

/** 灌木类（番茄/黄豆/茄子/辣椒）：丛生矮株，成熟时挂圆果 */
function drawBush(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 1.5, GROUND_Y - 16, 3, 16);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 13.5, GROUND_Y - 13, 11, 6);
    g.fillRect(cx + 3, GROUND_Y - 13, 11, 6);
    g.fillRect(cx - 4.5, GROUND_Y - 21.5, 9, 7);
    return;
  }
  // mature：三丛方块叶 + 三颗方块果
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 2, GROUND_Y - 20, 4, 20);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 15, GROUND_Y - 15.5, 12, 7);
  g.fillRect(cx + 3, GROUND_Y - 15.5, 12, 7);
  g.fillRect(cx - 5.5, GROUND_Y - 26, 11, 8);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 12, GROUND_Y - 23, 10, 10);
  g.fillRect(cx + 2, GROUND_Y - 23, 10, 10);
  g.fillRect(cx - 5.5, GROUND_Y - 32.5, 11, 11);
  g.fillStyle(fruit);
  g.fillRect(cx - 10, GROUND_Y - 21, 6, 6);
  g.fillRect(cx + 4, GROUND_Y - 21, 6, 6);
  g.fillRect(cx - 3.5, GROUND_Y - 30, 7, 7);
}

/** 高杆类（玉米）：一根立杆直上，成熟时顶穗 */
function drawTall(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 2, GROUND_Y - 22, 4, 22);
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 15.5, GROUND_Y - 16.5, 13, 5);
    g.fillRect(cx + 2.5, GROUND_Y - 20.5, 13, 5);
    g.fillRect(cx - 12.5, GROUND_Y - 8.5, 11, 5);
    return;
  }
  // mature：杆到顶 + 长叶披垂 + 方块顶穗
  g.fillStyle(PALETTE.leafDark);
  g.fillRect(cx - 2.5, GROUND_Y - 30, 5, 30);
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 18.5, GROUND_Y - 22.5, 15, 5);
  g.fillRect(cx + 3.5, GROUND_Y - 26.5, 15, 5);
  g.fillRect(cx - 15.5, GROUND_Y - 10.5, 13, 5);
  g.fillRect(cx + 6.5, GROUND_Y - 12.5, 13, 5);
  // 穗
  g.fillStyle(fruitDark);
  g.fillRect(cx - 4.5, GROUND_Y - 40, 9, 12);
  g.fillStyle(fruit);
  g.fillRect(cx - 3, GROUND_Y - 37.5, 6, 9);
}

/** 根茎类（南瓜/花生/甘薯/萝卜/白菜）：贴地大叶，成熟时叶心冒出果实 */
function drawRoot(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  fruit: number,
  fruitDark: number,
): void {
  const cx = TILE / 2;
  if (stage === 'growing') {
    g.fillStyle(PALETTE.leaf);
    g.fillRect(cx - 14.5, GROUND_Y - 10, 13, 8);
    g.fillRect(cx + 1.5, GROUND_Y - 10, 13, 8);
    g.fillRect(cx - 6, GROUND_Y - 14, 12, 8);
    return;
  }
  // mature：叶更大 + 叶心冒出的方块大果实（贴地）
  g.fillStyle(PALETTE.leaf);
  g.fillRect(cx - 20, GROUND_Y - 11.5, 16, 9);
  g.fillRect(cx + 4, GROUND_Y - 11.5, 16, 9);
  g.fillRect(cx - 7, GROUND_Y - 18.5, 14, 9);
  g.fillStyle(fruitDark);
  g.fillRect(cx - 9, GROUND_Y - 18, 18, 18);
  g.fillStyle(fruit);
  g.fillRect(cx - 8.5, GROUND_Y - 17, 15, 15);
}

/**
 * 分发到各形状模板。
 * seed/sprout/wilted 三态各作物共用（发芽的苗都差不多，枯了也都一样），
 * growing/mature 才按骨架区分 —— 这正是「越长大越看得出来是什么」的真实感。
 */
function drawCrop(
  g: Phaser.GameObjects.Graphics,
  stage: CropStage,
  shape: 'vine' | 'bush' | 'tall' | 'root',
  fruitColor: number,
): void {
  if (stage === 'seed' || stage === 'sprout') {
    drawSeedling(g, stage);
    return;
  }
  if (stage === 'wilted') {
    drawWilted(g);
    return;
  }

  // 果实暗部 = 主色压暗（直接在绘制时做，不给调色板添 12×2 个字段）
  const dark = ((fruitColor >> 1) & 0x7f7f7f) | 0x202020;
  if (shape === 'vine') drawVine(g, stage, fruitColor, dark);
  else if (shape === 'bush') drawBush(g, stage, fruitColor, dark);
  else if (shape === 'tall') drawTall(g, stage, fruitColor, dark);
  else drawRoot(g, stage, fruitColor, dark);
}

// ---------------------------------------------------------------------------
// 场景装饰
// ---------------------------------------------------------------------------

const KEY_TREE = 'sjy-tree';
const KEY_HOUSE = 'sjy-house';

/** 装饰纹理尺寸 */
export const TREE_W = 72;
export const TREE_H = 96;
export const HOUSE_W = 112;
export const HOUSE_H = 100;

/**
 * 生成网格之外的环境装饰：一棵树、一间农舍。
 *
 * 为什么需要：画面此前是「一张悬在空背景里的网格」，农舍与树一放上，
 * 空间立刻有了「这是一处山间院落」的归属感 —— 成本很低但观感提升明显。
 *
 * 为什么贴在两侧而不是压在网格上：网格里每一格都要能点击（锄地/播种），
 * 装饰若盖上去会挡住操作。两侧的空档本来就是留白，正好用来承载它们。
 */
export function makeSceneryTextures(scene: Phaser.Scene): { tree: string; house: string } {
  if (!scene.textures.exists(KEY_TREE)) {
    const g = offscreen(scene);
    drawTree(g);
    g.generateTexture(KEY_TREE, TREE_W, TREE_H);
    // 像素风：贴图放大用最近邻，禁止平滑模糊
    scene.textures.get(KEY_TREE).setFilter(Phaser.Textures.FilterMode.NEAREST);
    g.destroy();
  }

  if (!scene.textures.exists(KEY_HOUSE)) {
    const g = offscreen(scene);
    drawHouse(g);
    g.generateTexture(KEY_HOUSE, HOUSE_W, HOUSE_H);
    scene.textures.get(KEY_HOUSE).setFilter(Phaser.Textures.FilterMode.NEAREST);
    g.destroy();
  }

  return { tree: KEY_TREE, house: KEY_HOUSE };
}

function drawTree(g: Phaser.GameObjects.Graphics): void {
  // 落地投影：两层椭圆，外淡内实，让树冠与主干「压」在草地上而不是悬浮（星露谷感）
  g.fillStyle(0x1f3318, 0.20);
  g.fillEllipse(36, 92, 54, 10);
  g.fillStyle(0x1f3318, 0.30);
  g.fillEllipse(36, 91, 38, 7);

  // 主干：三木色阶 + 两条木纹竖线，根脚略外扩包住地面
  g.fillStyle(ENV.woodDark);
  g.fillRect(32, 56, 9, 36);
  g.fillRect(30, 88, 13, 4); // 根脚外扩
  g.fillStyle(ENV.wood);
  g.fillRect(32, 56, 4, 36);
  g.fillStyle(ENV.woodLight);
  g.fillRect(38, 56, 3, 36);
  g.fillStyle(0x5a3a1c, 0.9); // 木纹
  g.fillRect(35, 58, 1, 30);
  g.fillRect(39, 60, 1, 26);
  // 左上小分叉，托住左侧叶团，树干不再是一根光棍
  g.fillStyle(ENV.woodDark);
  g.fillRect(28, 50, 6, 5);

  // 树冠最深轮廓：多个错落叶团打底，边缘错出台阶（仍是像素，不用圆弧）
  g.fillStyle(ENV.canopyDark);
  g.fillRect(6, 40, 60, 20);
  g.fillRect(12, 30, 48, 14);
  g.fillRect(19, 23, 34, 9);
  g.fillRect(4, 46, 8, 10);
  g.fillRect(60, 46, 8, 10);
  g.fillRect(11, 50, 10, 8);
  g.fillRect(53, 50, 10, 8);

  // 中绿主体叠压出体积
  g.fillStyle(ENV.canopy);
  g.fillRect(10, 36, 52, 18);
  g.fillRect(16, 28, 40, 12);
  g.fillRect(22, 25, 28, 7);
  g.fillRect(9, 44, 9, 9);
  g.fillRect(54, 44, 9, 9);

  // 受光：顶部与左前亮簇，碎成几小团而不是一整块亮
  g.fillStyle(ENV.canopyLight);
  g.fillRect(23, 25, 16, 6);
  g.fillRect(40, 28, 11, 5);
  g.fillRect(15, 34, 8, 5);
  g.fillRect(50, 36, 7, 5);

  // 右下与叶隙暗部，压出团块深浅
  g.fillStyle(ENV.canopyDark, 0.85);
  g.fillRect(46, 46, 12, 8);
  g.fillRect(20, 48, 10, 6);
}

function drawHouse(g: Phaser.GameObjects.Graphics): void {
  // 木板墙：暖木底 + 水平板缝 + 竖向板条，左受光、右墙角压暗，做出墙的体积
  g.fillStyle(0xc99a63);
  g.fillRect(16, 46, 80, 46);
  // 左受光板
  g.fillStyle(0xd8b078);
  g.fillRect(16, 46, 80, 4);
  g.fillStyle(0xd2a268, 0.6);
  g.fillRect(16, 46, 6, 46);
  // 右墙角暗边
  g.fillStyle(0xa87a48, 0.7);
  g.fillRect(90, 46, 6, 46);
  // 水平板缝（每 8px 一条暗线）
  g.fillStyle(0xa87a48, 0.8);
  for (let y = 54; y < 92; y += 8) g.fillRect(16, y, 80, 1);
  // 竖向板条（隔 13px 一条，弱化在水平缝之上）
  g.fillStyle(0xb8895a, 0.55);
  for (let x = 29; x < 92; x += 13) g.fillRect(x, 46, 1, 46);

  // 红瓦台阶式屋顶（逐层收窄横条，不用三角），明暗交替出瓦垄，檐口下压一道阴影
  g.fillStyle(0x96452e);
  g.fillRect(6, 47, 100, 6); // 挑檐
  g.fillStyle(0x6e2f20, 0.85);
  g.fillRect(6, 51, 100, 2); // 檐口投影
  g.fillStyle(0xb0563a);
  g.fillRect(14, 41, 84, 6);
  g.fillStyle(0x96452e);
  g.fillRect(22, 35, 68, 6);
  g.fillStyle(0xb0563a);
  g.fillRect(30, 29, 52, 6);
  g.fillStyle(0x7a3524);
  g.fillRect(40, 23, 32, 6); // 屋脊
  // 瓦垄：每条瓦带上点几处暗缝，像一片片瓦而不是纯色横条
  g.fillStyle(0x7a3524, 0.7);
  for (const [rx, rw] of [[14, 84], [22, 68], [30, 52]] as const) {
    for (let x = rx + 6; x < rx + rw - 4; x += 14) g.fillRect(x, 41, 1, 6);
  }

  // 烟囱（砖红方块 + 两道砖缝）
  g.fillStyle(0xa8563e);
  g.fillRect(78, 20, 12, 20);
  g.fillStyle(0x86422e);
  g.fillRect(78, 20, 12, 4);
  g.fillRect(78, 28, 12, 2);
  g.fillRect(78, 34, 12, 2);

  // 门（深木框 + 暖门板 + 竖缝 + 门环 + 门槛）
  g.fillStyle(0x5b3d26);
  g.fillRect(48, 62, 18, 30);
  g.fillStyle(0x8a5a36);
  g.fillRect(50, 64, 14, 26);
  g.fillStyle(0x6f4528);
  g.fillRect(56, 64, 2, 26); // 门板竖缝
  g.fillStyle(0xd8b871);
  g.fillRect(58, 77, 3, 3); // 门把
  g.fillStyle(0x6e4a2c);
  g.fillRect(47, 90, 20, 3); // 门槛

  // 门前两级台阶（浅木），让门「落地」
  g.fillStyle(0xa87a48);
  g.fillRect(46, 92, 22, 3);
  g.fillStyle(0xc09358);
  g.fillRect(44, 95, 26, 3);

  // 两扇窗：深框 + 暖玻璃（左上高光）+ 窗棂
  for (const wx of [26, 74]) {
    g.fillStyle(0x5b3d26);
    g.fillRect(wx - 2, 54, 18, 16);
    g.fillStyle(0xf0d78a);
    g.fillRect(wx, 56, 14, 12);
    g.fillStyle(0xfff0c0, 0.9);
    g.fillRect(wx + 1, 57, 5, 3); // 玻璃左上受光
    // 窗棂
    g.fillStyle(0x8a6a45);
    g.fillRect(wx + 6, 56, 2, 12);
    g.fillRect(wx, 61, 14, 2);
  }

  // 墙脚接触阴影：加宽的一片暗部，让屋子「落地」而不是悬浮
  g.fillStyle(0x2f3a24, 0.35);
  g.fillRect(12, 92, 88, 4);
}

// ---------------------------------------------------------------------------
// 邻居（NPC）
// ---------------------------------------------------------------------------

const KEY_NPC = (id: string) => `sjy-npc-${id}`;

/** NPC 纹理尺寸。小满按小孩处理，整体小一号 */
const NPC_W = 32;
const NPC_H = 44;
const KID_W = 26;
const KID_H = 36;

interface NpcStyle {
  /** 头发颜色 */
  hair: number;
  /** 上衣主色与暗部 */
  coat: number;
  coatDark: number;
  pants: number;
  /** 布帽（阿云的货郎帽） */
  cap?: number;
  /** 双辫（小满） */
  braid?: boolean;
  /** 拄着的锄头（陈伯） */
  hoe?: boolean;
}

/**
 * 三位邻居的造型配置。
 *
 * 区分度靠三处同时编码：**主色 + 轮廓特征 + 身高**。
 * 只靠颜色区分在色觉障碍下会失效（第 5 周的「无障碍选项」要考虑这件事），
 * 所以陈伯拄锄头、阿云戴布帽、小满扎双辫且明显矮一头 —— 剪影本身就不一样。
 */
const NPC_STYLES: Record<string, NpcStyle> = {
  // 陈伯：灰白头发 + 土褐衣 + 一把锄头
  N01: { hair: 0xd6d2c4, coat: 0x6d6350, coatDark: 0x554d3e, pants: 0x49412f, hoe: true },
  // 阿云：货郎布帽 + 青绿衣
  N02: { hair: 0x2f2a24, coat: 0x41706a, coatDark: 0x32574f, pants: 0x3c4a52, cap: 0x4e6b58 },
  // 小满：粉衣 + 双辫，个子矮
  N03: { hair: 0x3a2a1e, coat: 0xc75c6c, coatDark: 0xa4455a, pants: 0x6a5a8a, braid: true },
};

export function makeNpcTextures(scene: Phaser.Scene): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const npcId of Object.keys(NPC_STYLES)) {
    const key = KEY_NPC(npcId);
    const isKid = npcId === 'N03';
    const w = isKid ? KID_W : NPC_W;
    const h = isKid ? KID_H : NPC_H;

    if (!scene.textures.exists(key)) {
      const g = offscreen(scene);
      drawNpc(g, NPC_STYLES[npcId], w, h, isKid);
      g.generateTexture(key, w, h);
      scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
      g.destroy();
    }
    keys[npcId] = key;
  }
  return keys;
}

/** 按目标高度等比缩放一组坐标：小孩直接画小一号，而不是画完再缩小 */
function drawNpc(
  g: Phaser.GameObjects.Graphics,
  style: NpcStyle,
  w: number,
  h: number,
  isKid: boolean,
): void {
  const cx = w / 2;
  /** 相对标准身高（44）的比例，所有 y 坐标都乘它 */
  const k = h / NPC_H;
  const y = (v: number) => v * k;

  // 腿脚（方块硬边）
  g.fillStyle(style.pants);
  g.fillRect(cx - 7 * (isKid ? 0.9 : 1), y(30), 14 * (isKid ? 0.9 : 1), y(9));
  g.fillStyle(PALETTE.boot);
  g.fillRect(cx - 8 * (isKid ? 0.9 : 1), y(37), 7, y(5));
  g.fillRect(cx + 1 * (isKid ? 0.9 : 1), y(37), 7, y(5));

  // 手臂 + 方块手
  g.fillStyle(style.coatDark);
  g.fillRect(cx - 12, y(22), 6, y(11));
  g.fillRect(cx + 6, y(22), 6, y(11));
  g.fillStyle(PALETTE.skin);
  g.fillRect(cx - 10, y(32), 4, 4);
  g.fillRect(cx + 8, y(32), 4, 4);

  // 身体
  g.fillStyle(style.coat);
  g.fillRect(cx - 8, y(21), 16, y(13));
  g.fillStyle(style.coatDark);
  g.fillRect(cx - 1, y(23), 2, y(10));

  // 方脸
  g.fillStyle(PALETTE.skin);
  g.fillRect(cx - 8 * (isKid ? 0.95 : 1), y(7), 16 * (isKid ? 0.95 : 1), y(16));

  // 眼睛：陈伯眯一条线（上了年纪），其余是方块眼
  g.fillStyle(PALETTE.outline);
  if (style.hoe) {
    g.fillRect(cx - 4.5, y(15), 3, 1.2);
    g.fillRect(cx + 1.5, y(15), 3, 1.2);
  } else {
    g.fillRect(cx - 4, y(15), 2, 2);
    g.fillRect(cx + 2, y(15), 2, 2);
  }

  // 头发 / 帽子（方块横条）
  if (style.cap !== undefined) {
    g.fillStyle(style.cap);
    g.fillRect(cx - 11, y(8), 22, 4);
    g.fillStyle(style.hair);
    g.fillRect(cx - 7, y(10), 14, y(3));
  } else {
    g.fillStyle(style.hair);
    // 头顶一圈头发，露出脸
    g.fillRect(cx - 8.5, y(7), 17, y(4));
    g.fillRect(cx - 8.5, y(11), 17, y(3));
  }

  // 双辫（方块条）
  if (style.braid) {
    g.fillStyle(style.hair);
    g.fillRect(cx - 12, y(12), 4, y(11));
    g.fillRect(cx + 8, y(12), 4, y(11));
  }

  // 拄着的锄头：一条柄 + 一个锄头刃，立在身体右侧
  if (style.hoe) {
    g.fillStyle(0x8a6a45);
    g.fillRect(cx + 12, y(14), 2.5, y(27));
    g.fillStyle(0x9aa0a6);
    g.fillRect(cx + 9, y(38), 9, y(4));
  }
}

// ---------------------------------------------------------------------------
// 土壤质感
// ---------------------------------------------------------------------------

/**
 * 土壤颗粒纹理：一张 48×48 的半透明斑点图，叠在地块底色之上。
 *
 * 为什么要单独一张而不直接改底色：底色要随节气插值变色，
 * 而颗粒是「质感」不该跟着变色。分开之后，两者各管各的 ——
 * 换季时只改底色（矩形 setFillStyle），颗粒纹理保持不变。
 *
 * 斑点位置用固定序列生成（不是 Math.random），保证每块地看起来一致；
 * 否则 126 块地各自不同，画面会显得很花。
 */
export function makeSoilTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_SOIL)) return KEY_SOIL;

  const g = offscreen(scene);
  const size = TILE - 3; // 与地块矩形同尺寸，避免溢出到相邻格子

  // 线性同余伪随机：固定种子 → 每次生成的斑点布局完全相同
  let seed = 20260920;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 14; i += 1) {
    const x = 2 + rnd() * (size - 4);
    const y = 2 + rnd() * (size - 4);
    // 一半深色颗粒、一半浅色颗粒，形成「翻过的土」的颗粒感（方块点）
    const dark = rnd() > 0.45;
    g.fillStyle(dark ? 0x000000 : 0xffffff, dark ? 0.1 : 0.06);
    g.fillRect(x - 1, y - 1, 2, 2);
  }

  // 四角稍暗：让地块有轻微的体积感，边界更清楚
  g.fillStyle(0x000000, 0.05);
  g.fillRect(0, 0, size, 2);
  g.fillRect(0, size - 2, size, 2);
  g.fillRect(0, 0, 2, size);
  g.fillRect(size - 2, 0, 2, size);

  g.generateTexture(KEY_SOIL, size, size);
  g.destroy();
  return KEY_SOIL;
}

export { KEY_SOIL };

// ---------------------------------------------------------------------------
// 草地与杂物
// ---------------------------------------------------------------------------

const KEY_GRASS = 'sjy-grass';
const KEY_ROCK = 'sjy-rock';

/**
 * 草地纹理：一张可平铺的草地图，替代「整片土色方块」的背景观感。
 *
 * 为什么用平铺纹理而不是给每格单独画：草地是「连续的底色」，
 * 逐格画会露出格子接缝，显得更碎。平铺纹理叠上草叶斑点后，
 * 一眼是「一片草地」，格子的边界只靠未锄/已锄的颜色差来体现。
 */
export function makeGrassTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_GRASS)) return KEY_GRASS;

  const g = offscreen(scene);
  const size = 64;

  // 底色：鲜亮中绿（星露谷草地），比作物绿浅、比土壤冷，一眼是草地
  g.fillStyle(0x579a38);
  g.fillRect(0, 0, size, size);

  // 草叶斑点：暗簇短线 + 亮草尖竖点 + 横向短高光，三层叠出短草簇质感
  let seed = 20260921;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // 暗簇：贴地的深绿短叶，成小丛
  for (let i = 0; i < 38; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x356b26, 0.85);
    g.fillRect(x, y, 2, 3 + rnd() * 2);
    g.fillRect(x + 2, y + 1, 2, 2);
  }

  // 亮草尖：受光的浅绿竖点，零散拔高
  for (let i = 0; i < 30; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x9ede6f, 0.85);
    g.fillRect(x, y, 1, 3);
    g.fillRect(x, y - 1, 3, 1);
  }

  // 横向短高光：像素风地面纹理，打破纯斑点感
  for (let i = 0; i < 12; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x7cc45a, 0.5);
    g.fillRect(x, y, 4, 1);
  }

  g.generateTexture(KEY_GRASS, size, size);
  scene.textures.get(KEY_GRASS).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return KEY_GRASS;
}

/**
 * 杂草纹理：一簇歪斜的野草。
 * 画成「明显不属于农田」的样子 —— 颜色偏黄褐、姿态凌乱，
 * 与整齐的作物形成反差，玩家一看就知道「这是该清掉的杂草」。
 *
 * 三个变体（单株 / 双株 / 三株带小花）供同一格内叠加使用 ——
 * 试玩反馈「星露谷的杂草一格不止一株，看起来十分茂盛」：
 * 一格内随机放 1–3 株不同变体 + 偏移/缩放/翻转，草地才显得长满了草。
 */
const WEED_VARIANT_KEYS = ['sjy-weed-a', 'sjy-weed-b', 'sjy-weed-c'];

export function makeWeedTextures(scene: Phaser.Scene): string[] {
  if (scene.textures.exists(WEED_VARIANT_KEYS[0])) return WEED_VARIANT_KEYS;

  const variants: Array<Array<{ dx: number; h: number; lean: number; flower: boolean }>> = [
    // A：单株高草，叶子细长
    [{ dx: 0, h: 24, lean: 3, flower: true }],
    // B：双株（一高一矮），最像野地里成簇长的草
    [
      { dx: -6, h: 18, lean: -4, flower: false },
      { dx: 5, h: 22, lean: 3, flower: true },
    ],
    // C：三株小簇，密而矮
    [
      { dx: -9, h: 14, lean: -5, flower: false },
      { dx: 0, h: 17, lean: 1, flower: false },
      { dx: 9, h: 13, lean: 6, flower: true },
    ],
  ];

  variants.forEach((blades, i) => {
    const g = offscreen(scene);
    const cx = TILE / 2;
    const gy = TILE - 8;

    for (const b of blades) {
      const baseX = cx + b.dx;
      const tipX = baseX + b.lean;
      const tipY = gy - b.h;

      // 根部落地投影：把杂草从绿底里托出来，轮廓不再糊成一片
      g.fillStyle(0x2b1d10, 0.28);
      g.fillEllipse(baseX, gy + 1, 11, 3);

      // 草茎（两段折线，看起来是弯的而不是根根直棍）—— 压深一档，与基底中绿拉开明度
      g.lineStyle(2, 0x3f7d2e, 0.95);
      g.beginPath();
      g.moveTo(baseX, gy);
      g.lineTo(baseX + b.lean * 0.4, gy - b.h * 0.55);
      g.lineTo(tipX, tipY);
      g.strokePath();

      // 叶尖：开花的是淡黄小野花，不开花的是亮绿草尖（不再是枯黄穗）
      g.fillStyle(b.flower ? 0xe8dc9a : 0x86c956, 0.9);
      g.fillRect(tipX - 2, tipY - 3, 5, 3);
      if (b.flower) {
        g.fillStyle(0xfff3c4, 0.9);
        g.fillRect(tipX - 1, tipY - 5, 3, 2);
      }
    }

    g.generateTexture(WEED_VARIANT_KEYS[i], TILE, TILE);
    scene.textures.get(WEED_VARIANT_KEYS[i]).setFilter(Phaser.Textures.FilterMode.NEAREST);
    g.destroy();
  });

  return WEED_VARIANT_KEYS;
}

/** 兼容入口：只要一个杂草纹理的地方（如测试）取第一个变体 */
export function makeWeedTexture(scene: Phaser.Scene): string {
  return makeWeedTextures(scene)[0];
}

/**
 * 枯枝纹理（需求 13 的木料来源）：一摞交叉的干柴。
 *
 * ⚠️ 这一版是**重画**过的。原来只有三条 2~3 px 细线、颜色偏暗红，
 * 铺在草地上远看就是杂色 —— 玩家完全认不出那是能捡的木头，
 * 于是「木料没有获取方式」。**可见性不是审美问题，是玩法问题：认不出 = 不存在。**
 *
 * 三处都为了让它从草皮里跳出来：
 *   1. 底下垫一层深色阴影，把柴堆从草地上「托」起来
 *   2. 木棍加粗（7 px 深棕描边 + 4 px 亮木色芯子）
 *   3. 交叉成三根、占满整格，不再是贴底的细线
 */
export function makeBranchTexture(scene: Phaser.Scene): string {
  const key = 'sjy-branch';
  if (scene.textures.exists(key)) return key;

  const g = offscreen(scene);
  const cx = TILE / 2;
  const cy = TILE / 2 + 2;

  // ① 阴影底：让柴堆有「落在地上」的体积，而不是浮在草皮上
  g.fillStyle(0x2b1d10, 0.34);
  g.fillRect(cx - 12, cy + 6, 25, 7);

  // ② 三根交叉木棍：先深棕描边加粗，再压亮木色芯子
  //    色相刻意压灰（0x8f7048 而非 0xa9784a）：带红的棕在草地上会读成「落叶」，
  //    而落叶是背景噪声不是可拾取物 —— 木料要看着像木头，不像掉下来的东西
  const sticks: ReadonlyArray<readonly [number, number, number, number]> = [
    [-11, 8, 10, -9],
    [-10, -4, 11, 7],
    [-2, 10, 8, -11],
  ];
  for (const [x1, y1, x2, y2] of sticks) {
    g.lineStyle(7, 0x3a2814, 1);
    g.beginPath();
    g.moveTo(cx + x1, cy + y1);
    g.lineTo(cx + x2, cy + y2);
    g.strokePath();
  }
  for (const [x1, y1, x2, y2] of sticks) {
    g.lineStyle(4, 0x9c8055, 1);
    g.beginPath();
    g.moveTo(cx + x1, cy + y1);
    g.lineTo(cx + x2, cy + y2);
    g.strokePath();
  }

  // ③ 节疤：让木纹不像三根塑料条（方块）
  g.fillStyle(0x5f472c, 1);
  g.fillRect(cx - 5, cy, 3, 3);
  g.fillRect(cx + 4, cy - 4, 3, 3);

  g.generateTexture(key, TILE, TILE);
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return key;
}

/** 石块纹理：一块灰扑扑的石头，带点高光做出体积 */
export function makeRockTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_ROCK)) return KEY_ROCK;

  const g = offscreen(scene);
  const cx = TILE / 2;
  const cy = TILE - 8;

  // 圆润石块：阴影垫 + 主体圆角石 + 顶侧高光，避免“灰色方块”感
  g.fillStyle(0x4a4a4a, 0.5);
  g.fillEllipse(cx, cy + 3, 20, 7);
  g.fillStyle(0x6e6e6e);
  g.fillRoundedRect(cx - 9, cy - 5, 18, 11, 4);
  g.fillStyle(0x7d7d7d);
  g.fillRoundedRect(cx - 6, cy - 7, 11, 6, 3);
  // 高光
  g.fillStyle(0x9a9a9a, 0.7);
  g.fillRoundedRect(cx - 5, cy - 5, 5, 3, 2);

  g.generateTexture(KEY_ROCK, TILE, TILE);
  scene.textures.get(KEY_ROCK).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return KEY_ROCK;
}

export { KEY_GRASS, KEY_ROCK };

// ---------------------------------------------------------------------------
// 工具图标
// ---------------------------------------------------------------------------

const KEY_TOOL = (t: string) => `sjy-tool-${t}`;

/** 工具种类与 data/tools.ts 的 ToolId 同源（别名保留，场景层历史代码沿用此名） */
export type ToolKind = ToolId;

/**
 * 五件农具的小图标（22×22）：既用于操作瞬间的闪现，也用于 UIScene 的工具条。
 * 工具栏上线后这里的每一张图都有了两个消费方 —— 改造型时两处会一起变。
 */
export function makeToolTextures(scene: Phaser.Scene): Record<ToolKind, string> {
  const kinds: ToolKind[] = ['hoe', 'can', 'basket', 'pouch', 'sickle', 'axe', 'rod'];
  const table = {} as Record<ToolKind, string>;
  for (const kind of kinds) {
    const key = KEY_TOOL(kind);
    if (!scene.textures.exists(key)) {
      const g = offscreen(scene);
      if (kind === 'hoe') drawHoe(g);
      else if (kind === 'can') drawCan(g);
      else if (kind === 'basket') drawBasket(g);
      else if (kind === 'pouch') drawPouch(g);
      else if (kind === 'sickle') drawSickle(g);
      else if (kind === 'axe') drawAxe(g);
      else drawRod(g);
      g.generateTexture(key, 22, 22);
      scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
      g.destroy();
    }
    table[kind] = key;
  }
  return table;
}

/** 锄头：木柄 + 横向扁平锄板（横板是锄头区别于斧/镰的标志） */
function drawHoe(g: Phaser.GameObjects.Graphics): void {
  // 斜木柄
  g.lineStyle(3, 0x8a6a45, 1);
  g.beginPath();
  g.moveTo(4, 19);
  g.lineTo(15, 7);
  g.strokePath();
  // 横向锄板：一块水平扁平金属板，底部压暗
  g.fillStyle(0x9aa0a6);
  g.fillRect(10, 3, 11, 4);
  g.fillStyle(0x7a8086);
  g.fillRect(10, 6, 11, 1);
  // 板与柄的衔接
  g.fillStyle(0x8a6a45);
  g.fillRect(14, 6, 3, 3);
}

/** 浇水壶：鼓腹壶身 + 明显外伸的壶嘴喷头 + 拱形提手（侧嘴是最大辨识点） */
function drawCan(g: Phaser.GameObjects.Graphics): void {
  // 壶身
  g.fillStyle(0x5a86bd);
  g.fillRect(4, 10, 11, 11);
  g.fillStyle(0x466a99);
  g.fillRect(4, 10, 11, 2);
  // 右侧壶嘴：斜向上外伸一段 + 端头喷头（比壶身长，一眼认出）
  g.fillRect(14, 13, 5, 3);
  g.fillRect(18, 10, 3, 5);
  g.fillRect(19, 9, 2, 2);
  // 拱形提手（台阶，跨在壶身上方）
  g.fillStyle(0x466a99);
  g.fillRect(7, 6, 6, 2);
  g.fillRect(6, 8, 2, 2);
  g.fillRect(13, 8, 2, 2);
  // 水滴
  g.fillStyle(0x8ecae6, 0.9);
  g.fillRect(19, 18, 2, 2);
}

/** 采摘篮：上宽下窄藤篮 + 提手，篮里露出一颗红果 */
function drawBasket(g: Phaser.GameObjects.Graphics): void {
  // 篮身（两层方块收成梯形）
  g.fillStyle(0xb5893f);
  g.fillRect(3, 12, 16, 4);
  g.fillRect(5, 16, 12, 4);
  // 编织横纹
  g.fillStyle(0x8a6a2f);
  g.fillRect(3, 14, 16, 1);
  g.fillRect(5, 18, 12, 1);
  // 拱形提手（台阶）
  g.fillRect(8, 8, 6, 2);
  g.fillRect(7, 10, 2, 2);
  g.fillRect(15, 10, 2, 2);
  // 篮里露出的红果 + 叶
  g.fillStyle(0xc0392b);
  g.fillRect(7, 10, 3, 3);
  g.fillStyle(0x4a7a3a);
  g.fillRect(12, 10, 3, 3);
}

/** 种子袋：束口布袋 + 绳扎 + 正面一粒种子标签 */
function drawPouch(g: Phaser.GameObjects.Graphics): void {
  // 袋身
  g.fillStyle(0xc9a54a);
  g.fillRect(6, 9, 10, 12);
  g.fillStyle(0xb08d3a);
  g.fillRect(6, 18, 10, 3);
  // 扎口（收口 + 绳）
  g.fillStyle(0x8a6a2f);
  g.fillRect(7, 6, 8, 4);
  g.fillRect(9, 4, 4, 2);
  // 正面种子标签
  g.fillStyle(0xe0c878);
  g.fillRect(9, 13, 4, 5);
}

/** 镰刀：短柄 + 饱满弯月形开口刃（阶梯金属块拼 C 形），割杂草与枯苗用 */
function drawSickle(g: Phaser.GameObjects.Graphics): void {
  // 短木柄
  g.lineStyle(3, 0x8a6a45, 1);
  g.beginPath();
  g.moveTo(6, 19);
  g.lineTo(11, 12);
  g.strokePath();
  // 弯月刃：右侧从上弯到下的饱满 C 形（开口朝右下），外侧最凸
  g.fillStyle(0xb9bec4);
  g.fillRect(11, 4, 4, 3);
  g.fillRect(15, 6, 3, 3);
  g.fillRect(17, 9, 3, 3);
  g.fillRect(17, 12, 3, 3);
  g.fillRect(15, 15, 3, 3);
  g.fillRect(12, 17, 4, 3);
  // 刃口高光（外侧亮边）
  g.fillStyle(0xe6eaee);
  g.fillRect(19, 8, 1, 7);
}

/** 斧头：短柄 + 顶端一侧突出的厚斧刃（刃口开在右上），砍树用 */
function drawAxe(g: Phaser.GameObjects.Graphics): void {
  // 柄：从左下斜向右上
  g.lineStyle(3, 0x8a6a45, 1);
  g.beginPath();
  g.moveTo(5, 19);
  g.lineTo(14, 7);
  g.strokePath();
  // 厚斧刃：顶端右侧突出的金属块，外侧亮边、底边压暗
  g.fillStyle(0x9aa0a6);
  g.fillRect(12, 3, 7, 7);
  g.fillStyle(0xd6dbe0, 0.9);
  g.fillRect(17, 3, 2, 7);
  g.fillStyle(0x7a8086);
  g.fillRect(12, 9, 7, 1);
}

/** 鱼竿：斜出长竿 + 下垂钓线 + 浮漂 + 水面涟漪 */
function drawRod(g: Phaser.GameObjects.Graphics): void {
  // 竿（斜向右上）
  g.lineStyle(2, 0x6d4c2f, 1);
  g.beginPath();
  g.moveTo(3, 19);
  g.lineTo(16, 4);
  g.strokePath();
  // 钓线下垂 + 浮漂
  g.lineStyle(1, 0xdfe8ee, 0.9);
  g.beginPath();
  g.moveTo(16, 4);
  g.lineTo(18, 12);
  g.strokePath();
  g.fillStyle(0xc0392b);
  g.fillRect(17, 12, 3, 3);
  // 水面涟漪（两段短横）
  g.fillStyle(0x8ecae6, 0.8);
  g.fillRect(14, 19, 9, 1);
  g.fillRect(16, 21, 5, 1);
}

// ---------------------------------------------------------------------------
// 村庄与河流（大地图第二、三区）
// ---------------------------------------------------------------------------

const KEY_WATER = 'sjy-water';
const KEY_SIGN = 'sjy-sign';
const KEY_WHEEL = 'sjy-waterwheel';

export const SIGN_W = 36;
export const SIGN_H = 48;
export const WHEEL_W = 88;
export const WHEEL_H = 88;

/** 水面平铺纹理：蓝绿底 + 几条浅色波纹，静置时也在「流动」 */
export function makeWaterTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_WATER)) return KEY_WATER;

  const g = offscreen(scene);
  const size = 64;
  g.fillStyle(0x2f6f8f);
  g.fillRect(0, 0, size, size);

  let seed = 20260922;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  // 浅波纹：长短错落，疏密比原来更密，平铺后水面有「流动」的层次
  for (let i = 0; i < 20; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.lineStyle(1.5, 0x5a9ab8, 0.55);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 6 + rnd() * 14, y);
    g.strokePath();
  }
  // 深色波谷短纹：压在浅波之间，让水面有深浅起伏而不是一片平蓝
  for (let i = 0; i < 9; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.lineStyle(1.5, 0x245873, 0.4);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 5 + rnd() * 8, y);
    g.strokePath();
  }
  // 点点高光
  for (let i = 0; i < 9; i += 1) {
    g.fillStyle(0x9ed4ea, 0.5);
    g.fillCircle(rnd() * size, rnd() * size, 1.2);
  }

  g.generateTexture(KEY_WATER, size, size);
  g.destroy();
  return KEY_WATER;
}

/** 木路牌：一根柱 + 一块斜顶牌面。传送点旁的视觉锚 */
export function makeSignTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_SIGN)) return KEY_SIGN;

  const g = offscreen(scene);
  g.fillStyle(0x6d4c2f);
  g.fillRect(15, 20, 6, 28);
  g.fillStyle(0x8a6a45);
  g.fillRoundedRect(2, 8, 32, 18, 3);
  g.fillStyle(0xa5825a);
  g.fillRoundedRect(4, 10, 28, 14, 2);
  g.fillStyle(0x5b3d26);
  g.fillRect(8, 15, 20, 2);
  g.fillRect(8, 19, 14, 2);

  g.generateTexture(KEY_SIGN, SIGN_W, SIGN_H);
  g.destroy();
  return KEY_SIGN;
}

/**
 * 水车：大轮辐 + 轮叶。未修时不摆放；修好后立在河边缓缓转动 ——
 * 花出去的 500 文有一个看得见的实体，而不是余额上消失的数字。
 */
export function makeWaterwheelTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_WHEEL)) return KEY_WHEEL;

  const g = offscreen(scene);
  const cx = WHEEL_W / 2;
  const cy = WHEEL_H / 2;
  const r = 38;

  // 轮圈（内外两圈）
  g.lineStyle(5, 0x6d4c2f, 1);
  g.strokeCircle(cx, cy, r);
  g.lineStyle(3, 0x8a6a45, 1);
  g.strokeCircle(cx, cy, r - 6);

  // 轮辐与轮叶
  for (let i = 0; i < 8; i += 1) {
    const a = (Math.PI * 2 * i) / 8;
    g.lineStyle(3, 0x8a6a45, 1);
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.strokePath();
    // 轮叶（舀水的小斗）
    g.fillStyle(0x5d4a33);
    g.save();
    g.translateCanvas(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.rotateCanvas(a);
    g.fillRect(-2, -6, 4, 10);
    g.restore();
  }

  // 中轴
  g.fillStyle(0x4a3524);
  g.fillCircle(cx, cy, 6);
  g.fillStyle(0xd8b871);
  g.fillCircle(cx, cy, 2.5);

  g.generateTexture(KEY_WHEEL, WHEEL_W, WHEEL_H);
  g.destroy();
  return KEY_WHEEL;
}

/**
 * 邻居小屋：农舍的变体 —— 同一结构、不同主色（屋顶与墙），
 * 「一个村的房子是一个模样」的统一感，又靠颜色认出自家门。
 */
export function makeHouseVariant(
  scene: Phaser.Scene,
  id: string,
  roof: number,
  roofDark: number,
  wall: number,
): string {
  const key = `sjy-house-${id}`;
  if (scene.textures.exists(key)) return key;

  const g = offscreen(scene);
  // 木板墙：暖木底 + 水平板缝
  g.fillStyle(wall);
  g.fillRect(16, 46, 80, 46);
  g.fillStyle(0x8a6a45, 0.6);
  for (let y = 54; y < 92; y += 8) g.fillRect(16, y, 80, 1);
  g.fillStyle(0xd8b078, 0.7);
  g.fillRect(16, 46, 80, 4);
  // 台阶式山墙屋顶（逐层收窄的横条，不用三角）
  g.fillStyle(roofDark);
  g.fillRect(6, 47, 100, 6); // 挑檐
  g.fillStyle(roof);
  g.fillRect(14, 41, 84, 6);
  g.fillStyle(roofDark);
  g.fillRect(22, 35, 68, 6);
  g.fillStyle(roof);
  g.fillRect(30, 29, 52, 6);
  g.fillStyle(roofDark);
  g.fillRect(40, 23, 32, 6); // 屋脊
  // 门（位置不动，去圆角）
  g.fillStyle(0x5b3d26);
  g.fillRect(48, 62, 18, 30);
  g.fillStyle(0x7d5738);
  g.fillRect(50, 64, 14, 26);
  g.fillStyle(0xd8b871);
  g.fillRect(58, 77, 3, 3); // 门把
  // 门前两级浅木台阶
  g.fillStyle(0xa87a48);
  g.fillRect(46, 92, 22, 3);
  g.fillStyle(0xc09358);
  g.fillRect(44, 95, 26, 3);
  // 一扇窗（去圆角）
  g.fillStyle(0x5b3d26);
  g.fillRect(24, 54, 18, 16);
  g.fillStyle(0xf0d78a);
  g.fillRect(26, 56, 14, 12);

  g.generateTexture(key, HOUSE_W, HOUSE_H);
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return key;
}

/**
 * 采集物的图标（2026-10-01）。
 *
 * 用途见 data/facilities.ts 的 `visual` 字段：果园树上要**看得见挂着果子**、
 * 鸡舍门口要看得见蛋、林间地上要看得见蘑菇。原先这些设施只有一块写着
 * 「果园 · 采摘 今日 3/3」的木牌 —— 玩家得先读懂牌子才知道这里有东西可拿；
 * 把产出物本身画出来之后，「走过去把果子摘下来」这件事一眼就成立，
 * 不需要任何文字解释（这也是《游戏设定》里「无文字引导」那条主张的落点）。
 *
 * 统一画成 20×20 的小图，origin 居中 —— 尺寸一致才好在同一套定位逻辑里排布。
 */
export function makePickupTextures(scene: Phaser.Scene): Record<string, string> {
  const make = (id: string, draw: (g: Phaser.GameObjects.Graphics) => void): string => {
    const key = `sjy-pick-${id}`;
    if (scene.textures.exists(key)) return key;
    const g = offscreen(scene);
    draw(g);
    g.generateTexture(key, 20, 20);
    scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    g.destroy();
    return key;
  };

  return {
    // 山果：圆形红果（像素台阶）+ 左上高光 + 短梗与小叶，不再是方块
    berry: make('berry', (g) => {
      g.fillStyle(0xc0392b);
      const rows: ReadonlyArray<readonly [number, number]> = [
        [6, 8], [7, 10], [8, 12], [9, 12], [10, 12], [11, 12],
        [12, 12], [13, 12], [14, 10], [15, 8], [16, 6],
      ];
      for (const [yy, w] of rows) {
        g.fillRect(10 - Math.floor(w / 2), yy, w, 1);
      }
      g.fillStyle(0xe05a48);
      g.fillRect(6, 8, 3, 3);
      g.fillStyle(0x6b4a2a); // 短梗
      g.fillRect(10, 4, 1, 2);
      g.fillStyle(0x4a7a3a); // 小叶
      g.fillRect(11, 4, 5, 3);
    }),
    // 蘑菇：褐伞 + 白柄（方块伞）
    mushroom: make('mushroom', (g) => {
      g.fillStyle(0xf0e6d0);
      g.fillRect(8, 11, 4, 7);
      g.fillStyle(0x8d5a3e);
      g.fillRect(2, 6, 16, 6);
      g.fillRect(4, 4, 12, 2);
      g.fillStyle(0xd9c9a3);
      g.fillRect(6, 7, 2, 2);
      g.fillRect(12, 6, 2, 2);
    }),
    // 鸡蛋：上窄下宽、中部饱满的椭圆蛋（像素台阶）+ 左上高光 + 底部投影，
    // 小尺寸下也不会被看成方块
    egg: make('egg', (g) => {
      g.fillStyle(0xd8cfb8, 0.6);
      g.fillRect(6, 16, 8, 1);
      g.fillStyle(0xf5efe0);
      const rows: ReadonlyArray<readonly [number, number]> = [
        [5, 6], [6, 8], [7, 10], [8, 12], [9, 12], [10, 12],
        [11, 12], [12, 12], [13, 10], [14, 8], [15, 6],
      ];
      for (const [yy, w] of rows) {
        g.fillRect(10 - Math.floor(w / 2), yy, w, 1);
      }
      g.fillStyle(0xffffff);
      g.fillRect(7, 7, 3, 4);
    }),
    // 酱菜：一坛子，坛口扎布（去圆角）
    preserve: make('preserve', (g) => {
      g.fillStyle(0x6b5238);
      g.fillRect(5, 7, 10, 11);
      g.fillStyle(0x8a6a45);
      g.fillRect(6, 9, 8, 8);
      g.fillStyle(0xd9c9a3);
      g.fillRect(4, 5, 12, 3);
    }),
    // 鲜鱼：方块灰身 + 方块尾鳍
    fish: make('fish', (g) => {
      g.fillStyle(0x6f8fa3);
      g.fillRect(4, 6, 13, 8);
      g.fillStyle(0x5b7a8f);
      g.fillRect(1, 7, 3, 3);
      g.fillRect(1, 11, 3, 3);
      g.fillStyle(0x22301f);
      g.fillRect(14, 8, 2, 2);
    }),
  };
}

