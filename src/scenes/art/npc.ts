import Phaser from 'phaser';

import { PALETTE, offscreen } from './shared';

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
