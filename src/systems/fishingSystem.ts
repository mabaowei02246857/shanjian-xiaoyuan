/**
 * 钓鱼的数值规则。
 *
 * 为什么单拿出来：**「蓄力越久抛得越远、渔获越好」这句话必须能在数值上被验证**，
 * 而不是散在场景代码里只靠手感。抽成纯函数后（与地块状态机、制造系统同样的
 * 做法），这些数字可以被单测直接断言，改动时也能立刻知道有没有破坏平衡。
 *
 * 三个档位对应三种水域，也对应三条给玩家的反馈：
 *   浅水（浅蓝）：命中率最低，但门槛也最低 —— 新手随便一按就能钓到东西
 *   中流（青绿）：稳步提升，是「正常操作」的落点
 *   深水（金黄）：命中率最高，还额外有双尾机会 —— 这是奖励「会蓄力」的人
 */

/** 抛竿力度档位 */
export type CastZone = 'shallow' | 'mid' | 'deep';

/** 档位分界：power < MID 为浅水，< FAR 为中流，其余为深水 */
export const CAST_MID = 0.35;
export const CAST_FAR = 0.7;

/** 蓄满一次抛竿所需的时长（毫秒）。1.2 秒：够感知「可以蓄」，又不至于等得烦 */
export const CAST_CHARGE_MS = 1200;

export function castZone(power: number): CastZone {
  const p = clamp01(power);
  if (p < CAST_MID) return 'shallow';
  if (p < CAST_FAR) return 'mid';
  return 'deep';
}

/** 命中率：45% → 87%，随力度线性上升（浅水也有近半概率，保留「下一竿」的盼头） */
export function castHitRate(power: number): number {
  return 0.45 + clamp01(power) * 0.42;
}

/** 双尾概率：只有深水区才有 —— 远投的独家回报 */
export function castDoubleChance(power: number): number {
  return castZone(power) === 'deep' ? 0.25 : 0;
}

/** 档位文案。既是抛竿瞬间的提示，也解释了为什么渔获变了 */
export const CAST_ZONE_LABELS: Record<CastZone, string> = {
  shallow: '浅水 · 再蓄久一点',
  mid: '中流 · 有戏',
  deep: '深水 · 好地方！',
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
