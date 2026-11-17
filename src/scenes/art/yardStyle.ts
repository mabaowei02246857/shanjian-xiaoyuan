import Phaser from 'phaser';

import { offscreen } from './shared';

const KEY_POND = 'sjy-yard-pond';
const KEY_BRIDGE = 'sjy-yard-bridge';
const KEY_CHICKEN = 'sjy-yard-chicken';
const KEY_COW = 'sjy-yard-cow';
const KEY_PIG = 'sjy-yard-pig';
const KEY_FLOWERS = 'sjy-yard-flowers';

export const YARD_POND_W = 200;
export const YARD_POND_H = 130;

export interface YardStyleTextures {
  pond: string;
  bridge: string;
  chicken: string;
  cow: string;
  pig: string;
  flowers: string;
}

function makeTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): string {
  if (scene.textures.exists(key)) return key;
  const g = offscreen(scene);
  draw(g);
  g.generateTexture(key, width, height);
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  g.destroy();
  return key;
}

export function makeYardStyleTextures(scene: Phaser.Scene): YardStyleTextures {
  const pond = makeTexture(scene, KEY_POND, YARD_POND_W, YARD_POND_H, (g) => {
    g.fillStyle(0x263529, 0.25);
    g.fillEllipse(100, 72, 188, 52);
    g.fillStyle(0x4c6540, 1);
    g.fillEllipse(100, 64, 188, 112);
    g.fillStyle(0x68805a, 1);
    g.fillEllipse(100, 62, 168, 92);
    g.fillStyle(0x60919f, 1);
    g.fillEllipse(100, 62, 150, 76);
    g.fillStyle(0x76a4ad, 0.7);
    g.fillEllipse(92, 52, 92, 42);
    g.fillStyle(0x9bc5c4, 0.5);
    g.fillRect(58, 55, 22, 3);
    g.fillRect(99, 68, 31, 3);
    g.fillRect(76, 80, 18, 2);
    g.fillStyle(0x2f5760, 0.42);
    g.fillRect(111, 46, 26, 3);
    g.fillRect(48, 72, 18, 2);
    // 两岸芦苇
    for (const [x, y, h] of [[41, 81, 25], [47, 85, 18], [151, 72, 24], [158, 76, 17]] as const) {
      g.fillStyle(0x425c36, 1);
      g.fillRect(x, y - h, 3, h);
      g.fillStyle(0x7a6a42, 1);
      g.fillRect(x - 1, y - h - 5, 5, 6);
    }
    g.fillStyle(0xd7c58f, 0.9);
    g.fillRect(64, 44, 5, 2);
    g.fillRect(132, 88, 6, 2);
  });

  const bridge = makeTexture(scene, KEY_BRIDGE, 92, 34, (g) => {
    g.fillStyle(0x2b2118, 0.3);
    g.fillRect(5, 25, 82, 7);
    for (let i = 0; i < 7; i += 1) {
      const x = 5 + i * 12;
      g.fillStyle(i % 2 === 0 ? 0xa17043 : 0xb98550, 1);
      g.fillRect(x, 9, 10, 17);
      g.fillStyle(0xc69a64, 0.65);
      g.fillRect(x + 1, 10, 8, 2);
    }
    g.fillStyle(0x6b492c, 1);
    g.fillRect(2, 4, 5, 25);
    g.fillRect(85, 4, 5, 25);
    g.fillStyle(0xb88a55, 1);
    g.fillRect(4, 10, 84, 3);
    g.fillRect(4, 22, 84, 3);
  });

  const chicken = makeTexture(scene, KEY_CHICKEN, 24, 22, (g) => {
    g.fillStyle(0x263025, 0.2);
    g.fillEllipse(12, 19, 15, 4);
    g.fillStyle(0xd7a341, 1);
    g.fillRect(5, 15, 2, 5);
    g.fillRect(15, 15, 2, 5);
    g.fillStyle(0xf3ead1, 1);
    g.fillEllipse(12, 13, 13, 10);
    g.fillEllipse(16, 9, 7, 7);
    g.fillStyle(0xc95b3f, 1);
    g.fillRect(14, 5, 4, 4);
    g.fillStyle(0xd6a53d, 1);
    g.fillRect(20, 10, 4, 2);
    g.fillStyle(0x263025, 1);
    g.fillRect(18, 8, 2, 2);
  });

  const cow = makeTexture(scene, KEY_COW, 58, 42, (g) => {
    g.fillStyle(0x263025, 0.2);
    g.fillEllipse(29, 38, 48, 7);
    g.fillStyle(0x47372c, 1);
    g.fillRect(12, 28, 5, 11);
    g.fillRect(41, 28, 5, 11);
    g.fillStyle(0xe9dfc7, 1);
    g.fillRoundedRect(6, 14, 45, 22, 8);
    g.fillStyle(0x8b6548, 1);
    g.fillRect(14, 17, 12, 10);
    g.fillRect(36, 23, 10, 8);
    g.fillStyle(0xf4ecd8, 1);
    g.fillEllipse(49, 18, 16, 15);
    g.fillStyle(0xb98a68, 1);
    g.fillRect(45, 12, 4, 5);
    g.fillRect(54, 12, 4, 5);
    g.fillStyle(0x263025, 1);
    g.fillRect(46, 17, 2, 2);
    g.fillRect(55, 17, 2, 2);
    g.fillStyle(0xc49a76, 1);
    g.fillRect(51, 23, 7, 4);
  });

  const pig = makeTexture(scene, KEY_PIG, 46, 32, (g) => {
    g.fillStyle(0x263025, 0.2);
    g.fillEllipse(23, 28, 38, 6);
    g.fillStyle(0xa96d5e, 1);
    g.fillRect(10, 22, 4, 8);
    g.fillRect(32, 22, 4, 8);
    g.fillStyle(0xc98b7a, 1);
    g.fillRoundedRect(5, 10, 34, 16, 8);
    g.fillEllipse(36, 16, 17, 14);
    g.fillStyle(0xe0ad9d, 1);
    g.fillEllipse(42, 18, 7, 5);
    g.fillStyle(0x6b4438, 1);
    g.fillRect(40, 17, 2, 2);
    g.fillRect(44, 17, 2, 2);
    g.fillStyle(0xb17565, 1);
    g.fillRect(34, 9, 5, 4);
  });

  const flowers = makeTexture(scene, KEY_FLOWERS, 24, 18, (g) => {
    g.fillStyle(0x4f6d43, 1);
    g.fillRect(8, 8, 2, 8);
    g.fillRect(16, 9, 2, 7);
    g.fillStyle(0xe1b852, 1);
    g.fillRect(5, 5, 7, 5);
    g.fillStyle(0xf6e5aa, 1);
    g.fillRect(7, 6, 3, 3);
    g.fillStyle(0xb96340, 1);
    g.fillRect(14, 6, 6, 5);
    g.fillStyle(0xdfd0a8, 1);
    g.fillRect(16, 7, 2, 2);
  });

  return { pond, bridge, chicken, cow, pig, flowers };
}
