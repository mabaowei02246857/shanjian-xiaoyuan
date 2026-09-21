import Phaser from 'phaser';

import { TILE } from '../config';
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
const KEY_CROP = (s: CropStage) => `sjy-crop-${s}`;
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

/** 草帽：帽檐 + 帽顶。朝向只影响帽檐的偏移 */
function drawHat(g: Phaser.GameObjects.Graphics, cx: number, tilt: number): void {
  g.fillStyle(PALETTE.hatDark);
  g.fillEllipse(cx + tilt, 10, 32, 10);
  g.fillStyle(PALETTE.hat);
  g.fillEllipse(cx + tilt, 8, 30, 9);
  // 帽顶（斗笠的锥形）
  g.fillStyle(PALETTE.hat);
  g.fillTriangle(cx - 8 + tilt, 9, cx + 8 + tilt, 9, cx + tilt, 0);
  g.fillStyle(PALETTE.hatDark);
  g.fillRoundedRect(cx - 8 + tilt, 7, 16, 3, 1);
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

// ---------------------------------------------------------------------------
// 作物
// ---------------------------------------------------------------------------

/**
 * 生成五个生长阶段的作物纹理。
 *
 * 每个阶段的**轮廓高度**递增，玩家不看进度条也能判断长到哪一步 ——
 * 这是「成熟度冗余编码」（交互设计 D 组决策）的第一步：
 * 高度、颜色、形状三者同时编码，而不是只靠一个数字。
 *
 * 果实恒为金黄、枯萎恒为枯棕：不随节气变，否则玩家秋天会认不出成熟地块。
 */
export function makeCropTextures(scene: Phaser.Scene): Record<CropStage, string> {
  const stages: CropStage[] = ['seed', 'sprout', 'growing', 'mature', 'wilted'];
  for (const s of stages) {
    const key = KEY_CROP(s);
    if (scene.textures.exists(key)) continue;

    const g = offscreen(scene);
    drawCrop(g, s);
    g.generateTexture(key, TILE, TILE);
    g.destroy();
  }
  return {
    seed: KEY_CROP('seed'),
    sprout: KEY_CROP('sprout'),
    growing: KEY_CROP('growing'),
    mature: KEY_CROP('mature'),
    wilted: KEY_CROP('wilted'),
  };
}

/** 作物纹理内的地面基线 y（纹理是 TILE×TILE，作物从这条线往上长） */
const GROUND_Y = TILE - 6;

function drawCrop(g: Phaser.GameObjects.Graphics, stage: CropStage): void {
  const cx = TILE / 2;

  if (stage === 'seed') {
    // 刚下种：只冒出一点芽尖 + 一撮翻起的土
    g.fillStyle(PALETTE.wiltDark, 0.55);
    g.fillEllipse(cx, GROUND_Y, 16, 6);
    g.fillStyle(PALETTE.leaf);
    g.fillEllipse(cx, GROUND_Y - 3, 3, 6);
    return;
  }

  if (stage === 'sprout') {
    // 幼芽：两片初叶，高度约 10
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 1, GROUND_Y - 8, 2, 8);
    g.fillStyle(PALETTE.leaf);
    g.fillEllipse(cx - 5, GROUND_Y - 9, 8, 5);
    g.fillEllipse(cx + 5, GROUND_Y - 9, 8, 5);
    return;
  }

  if (stage === 'growing') {
    // 生长中：茎拔高 + 四片叶，高度约 22
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 1.5, GROUND_Y - 20, 3, 20);
    g.fillStyle(PALETTE.leaf);
    g.fillEllipse(cx - 7, GROUND_Y - 8, 11, 6);
    g.fillEllipse(cx + 7, GROUND_Y - 8, 11, 6);
    g.fillEllipse(cx - 6, GROUND_Y - 15, 10, 5);
    g.fillEllipse(cx + 6, GROUND_Y - 15, 10, 5);
    g.fillEllipse(cx, GROUND_Y - 21, 7, 8);
    return;
  }

  if (stage === 'mature') {
    // 成熟：茎最高 + 叶 + 金黄果实，高度约 30（明显的轮廓跃迁）
    g.fillStyle(PALETTE.leafDark);
    g.fillRect(cx - 2, GROUND_Y - 24, 4, 24);
    g.fillStyle(PALETTE.leaf);
    g.fillEllipse(cx - 8, GROUND_Y - 10, 12, 6);
    g.fillEllipse(cx + 8, GROUND_Y - 10, 12, 6);
    g.fillEllipse(cx - 7, GROUND_Y - 18, 11, 6);
    g.fillEllipse(cx + 7, GROUND_Y - 18, 11, 6);
    // 果实
    g.fillStyle(PALETTE.fruitDark);
    g.fillCircle(cx, GROUND_Y - 28, 6.5);
    g.fillStyle(PALETTE.fruit);
    g.fillCircle(cx - 1, GROUND_Y - 29, 5);
    return;
  }

  // wilted：枯棕、矮且下垂 —— 与成熟形成鲜明的形状差异
  g.fillStyle(PALETTE.wiltDark);
  g.fillRect(cx - 1.5, GROUND_Y - 14, 3, 14);
  g.fillStyle(PALETTE.wilt);
  g.fillEllipse(cx - 8, GROUND_Y - 12, 11, 5);
  g.fillEllipse(cx + 8, GROUND_Y - 10, 11, 5);
  g.fillEllipse(cx - 4, GROUND_Y - 15, 9, 5);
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
    g.destroy();
  }

  if (!scene.textures.exists(KEY_HOUSE)) {
    const g = offscreen(scene);
    drawHouse(g);
    g.generateTexture(KEY_HOUSE, HOUSE_W, HOUSE_H);
    g.destroy();
  }

  return { tree: KEY_TREE, house: KEY_HOUSE };
}

function drawTree(g: Phaser.GameObjects.Graphics): void {
  // 树干
  g.fillStyle(0x6b4f32);
  g.fillRect(32, 58, 9, 36);
  g.fillStyle(0x543d26);
  g.fillRect(32, 58, 3, 36);

  // 树冠：三层叠加，底层最深、顶层最亮，做出体积
  g.fillStyle(0x2f5d2a);
  g.fillCircle(36, 44, 26);
  g.fillCircle(20, 52, 17);
  g.fillCircle(52, 52, 17);

  g.fillStyle(0x3f7a33);
  g.fillCircle(34, 38, 19);
  g.fillCircle(48, 46, 13);

  g.fillStyle(0x59a03f);
  g.fillCircle(30, 30, 11);
  g.fillCircle(43, 36, 8);

  // 高光：给顶部一点受光感
  g.fillStyle(0x74bb52, 0.75);
  g.fillCircle(27, 25, 6);
}

function drawHouse(g: Phaser.GameObjects.Graphics): void {
  // 墙
  g.fillStyle(0xd9c9a3);
  g.fillRect(16, 46, 80, 46);
  g.fillStyle(0xc3b189);
  g.fillRect(16, 46, 80, 5);

  // 屋顶（山墙式：两条斜边 + 挑檐）
  g.fillStyle(0x7a4a33);
  g.fillTriangle(8, 50, 104, 50, 56, 12);
  g.fillStyle(0x8d5a3e);
  g.fillTriangle(14, 47, 98, 47, 56, 18);
  // 屋脊
  g.fillStyle(0x5d3726);
  g.fillRoundedRect(6, 47, 100, 5, 2);

  // 烟囱
  g.fillStyle(0x8a6a55);
  g.fillRect(78, 20, 12, 20);
  g.fillStyle(0x6f5442);
  g.fillRect(78, 20, 12, 4);

  // 门
  g.fillStyle(0x5b3d26);
  g.fillRoundedRect(48, 62, 18, 30, 2);
  g.fillStyle(0x7d5738);
  g.fillRoundedRect(50, 64, 14, 26, 2);
  // 门把手
  g.fillStyle(0xd8b871);
  g.fillCircle(59, 78, 1.6);

  // 两扇窗：暖黄，像屋里点着灯
  for (const wx of [26, 74]) {
    g.fillStyle(0x5b3d26);
    g.fillRoundedRect(wx - 2, 54, 18, 16, 2);
    g.fillStyle(0xf0d78a);
    g.fillRoundedRect(wx, 56, 14, 12, 1);
    // 窗棂
    g.fillStyle(0x8a6a45);
    g.fillRect(wx + 6, 56, 2, 12);
    g.fillRect(wx, 61, 14, 2);
  }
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

  // 腿脚
  g.fillStyle(style.pants);
  g.fillRoundedRect(cx - 7 * (isKid ? 0.9 : 1), y(30), 14 * (isKid ? 0.9 : 1), y(9), 2);
  g.fillStyle(PALETTE.boot);
  g.fillRoundedRect(cx - 8 * (isKid ? 0.9 : 1), y(37), 7, y(5), 2);
  g.fillRoundedRect(cx + 1 * (isKid ? 0.9 : 1), y(37), 7, y(5), 2);

  // 手臂
  g.fillStyle(style.coatDark);
  g.fillRoundedRect(cx - 12, y(22), 6, y(11), 3);
  g.fillRoundedRect(cx + 6, y(22), 6, y(11), 3);
  g.fillStyle(PALETTE.skin);
  g.fillCircle(cx - 9, y(33), 3 * k + 1);
  g.fillCircle(cx + 9, y(33), 3 * k + 1);

  // 身体
  g.fillStyle(style.coat);
  g.fillRoundedRect(cx - 8, y(21), 16, y(13), 3);
  g.fillStyle(style.coatDark);
  g.fillRect(cx - 1, y(23), 2, y(10));

  // 头
  g.fillStyle(PALETTE.skin);
  g.fillCircle(cx, y(15), 8 * (isKid ? 0.95 : 1));

  // 眼睛：陈伯眯一条线（上了年纪），其余是圆点
  g.fillStyle(PALETTE.outline);
  if (style.hoe) {
    g.fillRect(cx - 4.5, y(15), 3, 1.2);
    g.fillRect(cx + 1.5, y(15), 3, 1.2);
  } else {
    g.fillCircle(cx - 3, y(15), 1.4);
    g.fillCircle(cx + 3, y(15), 1.4);
  }

  // 头发 / 帽子
  if (style.cap !== undefined) {
    g.fillStyle(style.cap);
    g.fillEllipse(cx, y(10), 22, 9);
    g.fillStyle(style.hair);
    g.fillRect(cx - 7, y(10), 14, y(3));
  } else {
    g.fillStyle(style.hair);
    // 头顶一圈头发，露出脸
    g.fillEllipse(cx, y(9), 17, 10);
    g.fillRect(cx - 8.5, y(9), 17, y(4));
  }

  // 双辫
  if (style.braid) {
    g.fillStyle(style.hair);
    g.fillEllipse(cx - 10, y(14), 5, y(11));
    g.fillEllipse(cx + 10, y(14), 5, y(11));
  }

  // 拄着的锄头：一条柄 + 一个锄头刃，立在身体右侧
  if (style.hoe) {
    g.fillStyle(0x8a6a45);
    g.fillRect(cx + 12, y(14), 2.5, y(27));
    g.fillStyle(0x9aa0a6);
    g.fillRoundedRect(cx + 9, y(38), 9, y(4), 1);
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
    const r = 0.8 + rnd() * 1.6;
    // 一半深色颗粒、一半浅色颗粒，形成「翻过的土」的颗粒感
    const dark = rnd() > 0.45;
    g.fillStyle(dark ? 0x000000 : 0xffffff, dark ? 0.1 : 0.06);
    g.fillCircle(x, y, r);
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
const KEY_WEED = 'sjy-weed';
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

  // 底色：柔和的中绿，比作物绿浅、比土壤黄冷，形成「草地」的观感
  g.fillStyle(0x4a6b38);
  g.fillRect(0, 0, size, size);

  // 草叶斑点：深浅两种绿的小短线，模拟草的质感
  let seed = 20260921;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 40; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const light = rnd() > 0.5;
    g.fillStyle(light ? 0x5d8048 : 0x3e5c2f, 0.7);
    // 小草叶：一条 2px 高的短线，方向随机一点
    g.fillRect(x, y, 2, 3 + rnd() * 2);
  }

  g.generateTexture(KEY_GRASS, size, size);
  g.destroy();
  return KEY_GRASS;
}

/**
 * 杂草纹理：一簇歪斜的野草。
 * 画成「明显不属于农田」的样子 —— 颜色偏黄褐、姿态凌乱，
 * 与整齐的作物形成反差，玩家一看就知道「这是该清掉的杂草」。
 */
export function makeWeedTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_WEED)) return KEY_WEED;

  const g = offscreen(scene);
  const cx = TILE / 2;
  const gy = TILE - 8;

  // 三根歪斜的草茎
  g.lineStyle(2, 0x7a8a3a, 0.9);
  g.beginPath();
  g.moveTo(cx - 7, gy);
  g.lineTo(cx - 12, gy - 16);
  g.strokePath();
  g.beginPath();
  g.moveTo(cx, gy);
  g.lineTo(cx + 1, gy - 20);
  g.strokePath();
  g.beginPath();
  g.moveTo(cx + 7, gy);
  g.lineTo(cx + 13, gy - 14);
  g.strokePath();

  // 草穗
  g.fillStyle(0x9a8a4a, 0.9);
  g.fillEllipse(cx - 12, gy - 18, 5, 3);
  g.fillEllipse(cx + 1, gy - 22, 5, 3);
  g.fillEllipse(cx + 13, gy - 16, 5, 3);

  g.generateTexture(KEY_WEED, TILE, TILE);
  g.destroy();
  return KEY_WEED;
}

/** 石块纹理：一块灰扑扑的石头，带点高光做出体积 */
export function makeRockTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_ROCK)) return KEY_ROCK;

  const g = offscreen(scene);
  const cx = TILE / 2;
  const cy = TILE - 8;

  g.fillStyle(0x6e6e6e);
  g.fillEllipse(cx, cy, 20, 15);
  g.fillStyle(0x585858);
  g.fillEllipse(cx, cy + 1, 16, 11);
  // 高光
  g.fillStyle(0x8f8f8f, 0.6);
  g.fillEllipse(cx - 4, cy - 4, 7, 4);

  g.generateTexture(KEY_ROCK, TILE, TILE);
  g.destroy();
  return KEY_ROCK;
}

export { KEY_GRASS, KEY_WEED, KEY_ROCK };

