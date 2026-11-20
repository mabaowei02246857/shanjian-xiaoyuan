/**
 * 角色躯干插画资源表（三朝向）。
 *
 * 为什么只换躯干：人物是「躯干 + 双臂 + 双腿」的部件化结构，靠绕肩/绕髋
 * 旋转做走路与挥工具。躯干面积最大、细节最多，插画化收益最高；而手臂在
 * 角色只有 32px 宽时只有 7×15，「袖子 + 圆手」用插画缩到这个世界尺寸只剩
 * 一团色块，反而比程序化描边胶囊更糊、旋转时还会露出接缝。
 * 所以四肢保留程序化绘制，但配色改为从这张插画里取样的同一套颜色，
 * 在成品 27px 的尺寸上两者读起来是一个风格。
 */
import backUrl from '../../assets/characters/back.png?inline';
import frontUrl from '../../assets/characters/front.png?inline';
import sideUrl from '../../assets/characters/side.png?inline';

export type BodyFacing = 'down' | 'up' | 'side';

export interface BodyArtAsset {
  key: string;
  url: string;
}

export const BODY_ART: Record<BodyFacing, BodyArtAsset> = {
  down: { key: 'sjy-body-front', url: frontUrl },
  up: { key: 'sjy-body-back', url: backUrl },
  side: { key: 'sjy-body-side', url: sideUrl },
};

export const BODY_ART_LIST: BodyArtAsset[] = Object.values(BODY_ART);

/** 躯干插画的锚点：底边中点坐在腰部（角色坐标 16, 33） */
export const BODY_ART_ANCHOR = { x: 16, y: 33 } as const;
