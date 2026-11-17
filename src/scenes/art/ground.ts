import Phaser from 'phaser';

import { TILE } from '../../config';
import { offscreen } from './shared';

const KEY_SOIL = 'sjy-soil-grain';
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
const KEY_GRASS = 'sjy-grass';
const KEY_ROCK = 'sjy-rock';
export function makeGrassTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(KEY_GRASS)) return KEY_GRASS;

  const g = offscreen(scene);
  const size = 64;

  // 底色：鲜亮中绿（星露谷草地），比作物绿浅、比土壤冷，一眼是草地
  g.fillStyle(0x6f8956);
  g.fillRect(0, 0, size, size);

  // 草叶斑点：暗簇短线 + 亮草尖竖点 + 横向短高光，三层叠出短草簇质感。
  // 密度刻意压低、透明度放柔：星露谷草地以整块底色为主，点缀稀疏成簇，
  // 满屏碎点会显得背景杂乱。
  let seed = 20260921;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // 暗簇：贴地的深绿短叶，成小丛（稀疏、半透明，不压过底色）
  for (let i = 0; i < 16; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x4c6540, 0.62);
    g.fillRect(x, y, 2, 3 + rnd() * 2);
    g.fillRect(x + 2, y + 1, 2, 2);
  }

  // 亮草尖：受光的浅绿竖点，零散拔高（低密度、柔化）
  for (let i = 0; i < 10; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x9ab27b, 0.48);
    g.fillRect(x, y, 1, 3);
    g.fillRect(x, y - 1, 3, 1);
  }

  // 横向短高光：像素风地面纹理，打破纯斑点感（少量、淡）
  for (let i = 0; i < 6; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle(0x89a26d, 0.32);
    g.fillRect(x, y, 4, 1);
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
export { KEY_GRASS, KEY_ROCK };
