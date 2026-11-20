/**
 * 地面杂物（草簇 / 石头 / 枯枝）插画资源表。
 *
 * 原来是 Kenney Tiny Farm 的 16px 像素帧、2× 放大铺在草地上 ——
 * 造形只分得出「一团绿 / 一团灰 / 一根枝」，在 5 倍相机下就是像素块。
 * 这里换成豆包生成的卡通插画（粗黑描边、扁平色块），与工具图标、角色躯干
 * 同一套语言。
 *
 * 贴图尺寸已按调用处的缩放系数反算（草 24 / 石 28 / 枝 24 高），
 * 所以解析结果 base 恒为 1，视觉大小与接素材前一致，不必改各处 setScale。
 */
import branch1Url from '../../assets/debris/branch1.png?inline';
import branch2Url from '../../assets/debris/branch2.png?inline';
import rock1Url from '../../assets/debris/rock1.png?inline';
import rock2Url from '../../assets/debris/rock2.png?inline';
import weed1Url from '../../assets/debris/weed1.png?inline';
import weed2Url from '../../assets/debris/weed2.png?inline';
import weed3Url from '../../assets/debris/weed3.png?inline';

export interface DebrisArtAsset {
  key: string;
  url: string;
}

/** 草簇三变体：细长散开 / 矮圆层叠 / 带枯黄叶尖 */
export const WEED_ART: DebrisArtAsset[] = [
  { key: 'sjy-debris-weed-0', url: weed1Url },
  { key: 'sjy-debris-weed-1', url: weed2Url },
  { key: 'sjy-debris-weed-2', url: weed3Url },
];

/** 石头两变体：单块浑圆 / 两块相叠 */
export const ROCK_ART: DebrisArtAsset[] = [
  { key: 'sjy-debris-rock-0', url: rock1Url },
  { key: 'sjy-debris-rock-1', url: rock2Url },
];

/** 枯枝两变体：X 形交叉 / 一段折枝 */
export const BRANCH_ART: DebrisArtAsset[] = [
  { key: 'sjy-debris-branch-0', url: branch1Url },
  { key: 'sjy-debris-branch-1', url: branch2Url },
];

export const DEBRIS_ART_LIST: DebrisArtAsset[] = [...WEED_ART, ...ROCK_ART, ...BRANCH_ART];
