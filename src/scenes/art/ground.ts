import Phaser from 'phaser';

import { TILE } from '../../config';
import { offscreen } from './shared';

const KEY_SOIL = 'sjy-soil-grain-32';
/**
 * 已锄地的「翻土」纹理。
 *
 * 2026-11-18 第二轮：这里改成**透明底 + 颗粒**，底色交给每格矩形按节气与浇水
 * 状态给（`soilTilled` / `soilWet`）。两个原因：
 *   1. 原来带一层不透明暖褐底，把矩形上的浇水色整个盖住 —— 浇过的地看不出变化；
 *   2. 原来是 29×29、四周留 3px 缝，相邻两格拼起来就是「瓷砖格」。
 *      现在铺满 32×32 一格，接缝交给下层连续的地块矩形，相邻的已锄格才连得起来。
 * 图上那层极薄的暖色负责把已锄地比未锄的板结地提亮一档，颗粒负责质感。
 */
export function makeSoilTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_SOIL)) return KEY_SOIL;

  const g = offscreen(scene);
  const size = TILE;

  // 整层薄暖色：已锄 vs 未锄的底色只差几个色阶，不提亮就分不出「这块翻过了」
  g.fillStyle(0xd2ad7d, 0.34);
  g.fillRect(0, 0, size, size);

  let seed = 20261118;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // 细碎颗粒
  for (let i = 0; i < 30; i += 1) {
    const light = rnd() > 0.45;
    g.fillStyle(light ? 0xb69465 : 0x6f522f, light ? 0.34 : 0.28);
    g.fillRect(Math.floor(rnd() * (size - 2)), Math.floor(rnd() * (size - 2)), 2, 1);
  }

  // 几块翻起来的土坷垃：只有 1px 点会读成噪点，2~3px 的小块才像土
  for (let i = 0; i < 7; i += 1) {
    g.fillStyle(rnd() > 0.5 ? 0x8a6a42 : 0x9d7c50, 0.3);
    const w = 2 + Math.floor(rnd() * 2);
    const h = 1 + Math.floor(rnd() * 2);
    g.fillRect(Math.floor(rnd() * (size - w)), Math.floor(rnd() * (size - h)), w, h);
  }

  g.generateTexture(KEY_SOIL, size, size);
  scene.textures.get(KEY_SOIL).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return KEY_SOIL;
}

export { KEY_SOIL };
const KEY_GRASS = 'sjy-grass';
const KEY_ROCK = 'sjy-rock';
export function makeGrassTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_GRASS)) return KEY_GRASS;

  const g = offscreen(scene);
  const size = 64;

  // 底色保持中绿，避免作物与角色在草面上失去对比。
  g.fillStyle(0x6f8956);
  g.fillRect(0, 0, size, size);

  // 极低对比的草叶层：只做「地面不是一整块塑料」的暗示，不做碎点地毯。
  // 底色不变，草叶只用同色系深浅两笔，alpha 压在 0.1 上下 ——
  // 放大 3 倍后是柔和的斑驳，不会在地块与作物之间抢注意力。
  let seed = 20261118;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 10; i += 1) {
    const x = 4 + rnd() * (size - 8);
    const y = 4 + rnd() * (size - 8);
    const h = 3 + rnd() * 3;
    const lean = (rnd() - 0.5) * 4;
    const dark = rnd() > 0.45;
    g.lineStyle(1, dark ? 0x5f7b48 : 0x7fa063, dark ? 0.34 : 0.26);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + lean * 0.4, y - h * 0.6);
    g.lineTo(x + lean, y - h);
    g.strokePath();
    if (rnd() > 0.55) {
      g.lineStyle(1, dark ? 0x5f7b48 : 0x7fa063, 0.1);
      g.beginPath();
      g.moveTo(x + 2, y);
      g.lineTo(x + 2 + lean * 0.6, y - h * 0.8);
      g.strokePath();
    }
  }

  g.generateTexture(KEY_GRASS, size, size);
  scene.textures.get(KEY_GRASS).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return KEY_GRASS;
}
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
export function makeWeedTexture(scene: Phaser.Scene): string {
  return makeWeedTextures(scene)[0];
}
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
const KEY_REED = 'sjy-reed';
/**
 * 河岸芦苇丛（2026-11-28 第 15 项）：透明底一簇三秆，细长深绿秆 + 顶部棕黄穗。
 * 与岸边普通杂草（makeWeedTextures）区分开 —— 芦苇更高、有穗，用来标示水岸交界。
 */
export function makeReedTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_REED)) return KEY_REED;
  const g = offscreen(scene);
  const w = 32;
  const h = 44;

  // [基部 x, 基部 y, 顶 x, 顶 y]：三秆高低错落、略向外斜
  const stems: Array<[number, number, number, number]> = [
    [9, h - 4, 7, 12],
    [16, h - 4, 17, 7],
    [23, h - 4, 25, 14],
  ];
  stems.forEach(([bx, by, tx, ty], i) => {
    const stemColor = i === 1 ? 0x558f3a : 0x3f7d2e;
    g.lineStyle(1.5, stemColor, 0.95);
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(tx, ty);
    g.strokePath();
    // 顶部棕黄芦苇穗，包住秆顶
    g.fillStyle(i === 1 ? 0xc9a65a : 0xb8924a, 0.95);
    g.fillRoundedRect(tx - 2, ty - 2, 4, 9, 2);
    // 根部两短片草叶
    g.lineStyle(1, 0x6f9e46, 0.8);
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(bx - 4, by - 5);
    g.moveTo(bx, by);
    g.lineTo(bx + 4, by - 4);
    g.strokePath();
  });

  g.generateTexture(KEY_REED, w, h);
  scene.textures.get(KEY_REED).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return KEY_REED;
}

export { KEY_GRASS, KEY_ROCK, KEY_REED };
