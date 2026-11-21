import Phaser from 'phaser';

import type { ToolId } from '../../data/tools';
import { offscreen } from './shared';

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
const KEY_WATER = 'sjy-water';
const KEY_SIGN = 'sjy-sign';
const KEY_WHEEL = 'sjy-waterwheel';

export const SIGN_W = 36;
export const SIGN_H = 48;
export const WHEEL_W = 88;
export const WHEEL_H = 88;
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
    // 铜矿石（2026-11-21 矿洞）：灰岩块 + 铜色矿斑 + 深色描边底，一眼区别于普通石料
    ore: make('ore', (g) => {
      g.fillStyle(0x3a3f45);
      g.fillRect(3, 8, 14, 9);
      g.fillRect(5, 6, 10, 2);
      g.fillStyle(0x6e7681);
      g.fillRect(4, 8, 12, 7);
      g.fillRect(6, 6, 8, 2);
      g.fillStyle(0x9aa3ad);
      g.fillRect(5, 7, 4, 3);
      g.fillStyle(0xc47a3a);
      g.fillRect(9, 9, 3, 3);
      g.fillRect(13, 12, 2, 2);
      g.fillRect(6, 12, 2, 2);
      g.fillStyle(0xe09a52);
      g.fillRect(10, 10, 1, 1);
    }),
  };
}
