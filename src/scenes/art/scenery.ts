import Phaser from 'phaser';

import { PALETTE as ENV } from '../../data/palette';
import { offscreen } from './shared';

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
