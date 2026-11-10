import Phaser from 'phaser';

/** 程序化美术共享：本地调色板与离屏绘制辅助（供各纹理模块复用）。 */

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
export function offscreen(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  return scene.make.graphics({ x: 0, y: 0 }, false);
}
