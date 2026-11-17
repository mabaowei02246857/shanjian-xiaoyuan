/**
 * 图形素材清单 —— Kenney Tiny Farm 图集的加载元数据与「杂物 → 图集帧号」映射。
 *
 * 为什么单独一张表：图集 key、路径、切分尺寸是稳定的工程事实，
 * 而「哪个杂物用哪一格」是内容侧的事，会随真机截图反复微调。分开放之后，
 * 换格不用动场景摆放代码，只改这张表。
 *
 * 授权：Kenney Tiny Farm 1.0，**CC0 1.0**（公共领域，可商用、无需署名），
 * 原始授权登记见 `public/assets/ATTRIBUTION.md`。
 *
 * 分层口径：本文件是纯数据，不引用 Phaser；图集是否真的加载到由运行时探针
 * （debug/probes.ts 的 assetTextures）与端到端 smoke 脚本回答。
 */

/** 图集加载元数据 */
export const TINY_FARM_SHEET = {
  /** Phaser 纹理 key */
  key: 'kf-tiles',
  /** public/ 下的相对路径（带扩展名，图片加载与音频清单口径不同） */
  url: 'assets/tiles/tiny-farm.png',
  /** 单格边长（px）：原图 16×16，packed 图集无间距 */
  frameWidth: 16,
  frameHeight: 16,
  /** 图集列数（行号 × 列数 + 列号 = 帧号） */
  columns: 12,
  /** 图集总帧数：12 列 × 11 行 = 132 */
  frameCount: 132,
} as const;

/**
 * 素材统一描边色（深褐紫，整套包的物件轮廓共用这一纯色）。
 * 位图 1px 描边经 2× 放大后偏粗、发紫黑，在亮绿草地上对比过强。
 */
export const SHEET_OUTLINE = 0x3f2631;

/** 草簇描边重着色目标：同色系深绿，弱化紫黑轮廓与草地的对比（不改形状） */
export const WEED_OUTLINE_TINT = 0x2c5a20;

/**
 * 帧号编码：编号 = row * 12 + col（row 0..10，col 0..11），
 * 与 Phaser spritesheet 从左到右、从上到下的帧索引一致。
 */

/** 批1 对位：杂物逻辑类 → 图集帧号数组（数组顺序对应程序化变体顺序） */
export const TINY_FARM_DEBRIS = {
  /** 草簇（杂草三变体：单株高草 / 多株直立 / 贴地矮簇） */
  weed: [28, 80, 64],
  /** 石头（两灰石） */
  rock: [77],
  /** 枯枝（三根交叉木棍） */
  branch: [67],
} as const;

/** 杂物逻辑类名（类型收窄，供解析层与单测复用） */
export type DebrisAssetKind = keyof typeof TINY_FARM_DEBRIS;

/** 收集清单里出现的全部帧号（供查重 / 越界校验） */
export function allDebrisFrames(): number[] {
  const out: number[] = [];
  for (const frames of Object.values(TINY_FARM_DEBRIS)) out.push(...frames);
  return out;
}
