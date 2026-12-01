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

// ---------------------------------------------------------------------------
// v2 两段式钓鱼（方案 7.1）：第一段抛准、第二段收线张力
//
// 设计红线（方案 7.1 / 7.4）：**随机性只用于鱼种与稀有度，不再决定是否命中**。
// 于是 castQuality / tensionStep 都是纯函数，相同输入必得相同结果。
// ---------------------------------------------------------------------------

/** 第一段：抛竿落点质量 */
export type CastQuality = 'perfect' | 'good' | 'poor';

/** 完美圈 / 良好圈半径（世界像素）。落点与鱼影的距离落在哪一圈 */
export const PERFECT_RADIUS = 12;
export const GOOD_RADIUS = 26;

/** 落点距离 → 抛准质量（门槛值归入更优一档） */
export function castQuality(distPx: number, perfect = PERFECT_RADIUS, good = GOOD_RADIUS): CastQuality {
  if (distPx <= perfect) return 'perfect';
  if (distPx <= good) return 'good';
  return 'poor';
}

/** 只有完美/良好会吸引鱼；落空就是空钩 —— 不再有隐藏命中概率 */
export function castAttractsFish(q: CastQuality): boolean {
  return q !== 'poor';
}

/** 咬钩等待（毫秒）：进完美圈更快咬钩 */
export function biteDelayMs(q: CastQuality): number {
  if (q === 'perfect') return 900;
  if (q === 'good') return 1500;
  return 0;
}

/** 第二段：张力小游戏状态 */
export interface TensionState {
  progress: number;
  elapsedMs: number;
  status: 'running' | 'success' | 'failed';
}

/** 张力参数。durationMs 落 3–8 秒；绿区随时间缩小并左右移动 */
export interface TensionConfig {
  durationMs: number;
  baseZone: number;
  minZone: number;
  periodMs: number;
  assist?: boolean;
  /** 绿区宽度被动系数（完备化②：钓鱼技能等级放宽容错，默认 1，不改鱼获与价格） */
  zoneFactor?: number;
}

/** 按稀有度给时长：普通 3.5 秒，少见 5 秒，稀有 7 秒（均在 3–8 秒内） */
export function tensionConfigFor(
  rarity: 'common' | 'uncommon' | 'rare',
  assist = false,
  zoneFactor = 1,
): TensionConfig {
  const durationMs = rarity === 'common' ? 3500 : rarity === 'uncommon' ? 5000 : 7000;
  const base: TensionConfig = {
    durationMs,
    // 2026-11-20 手感放宽：绿区起始/收窄后的宽度都略放大、来回摆动放慢，
    // 收线容错更高（原 baseZone 0.42 / minZone 0.18 / periodMs 2600）。
    baseZone: 0.48,
    minZone: 0.24,
    periodMs: 3200,
    zoneFactor,
  };
  if (!assist) return base;
  // 辅助模式只放宽，不改变奖励（方案 7.3）
  return {
    durationMs,
    baseZone: 0.62,
    minZone: 0.3,
    periodMs: 3600,
    assist: true,
    zoneFactor,
  };
}

export function createTension(): TensionState {
  return { progress: 0.35, elapsedMs: 0, status: 'running' };
}

/** 绿区中心（0..1）：正弦来回移动，由已过时间决定 —— 可复现 */
export function tensionZoneCenter(elapsedMs: number, cfg: TensionConfig): number {
  const phase = (Math.PI * 2 * elapsedMs) / cfg.periodMs;
  return clamp01(0.5 + 0.26 * Math.sin(phase));
}

/** 绿区宽度（0..1）：随时间线性收窄到最小值；辅助与技能被动系数叠加放宽 */
export function tensionZoneWidth(elapsedMs: number, cfg: TensionConfig): number {
  const t = clamp01(elapsedMs / cfg.durationMs);
  const width = cfg.baseZone + (cfg.minZone - cfg.baseZone) * t;
  const factor = (cfg.assist ? 1.35 : 1) * (cfg.zoneFactor ?? 1);
  return clamp01(width * factor);
}

/**
 * 推进一步张力小游戏。
 *
 * - 指针在绿区内：进度按 1 倍速增长（只要稳住就能在时长内收上来）
 * - 指针在绿区外：进度倒退（1.25 倍速），给「松手」明确代价；2026-11-20 由
 *   1.6 倍速放缓到 1.25，区外脱钩的惩罚更宽容
 * - progress 满 1 = 成功；归零或到时未满 = 失败
 */
export function tensionStep(
  state: TensionState,
  pointer: number,
  dtMs: number,
  cfg: TensionConfig,
): TensionState {
  if (state.status !== 'running') return state;
  const dt = Math.max(0, dtMs);
  const elapsed = state.elapsedMs + dt;
  const center = tensionZoneCenter(elapsed, cfg);
  const width = tensionZoneWidth(elapsed, cfg);
  const inZone = Math.abs(clamp01(pointer) - center) <= width / 2;

  let progress = state.progress + (inZone ? dt / cfg.durationMs : -dt / (cfg.durationMs * 1.25));
  progress = clamp01(progress);

  if (progress >= 1) return { progress: 1, elapsedMs: elapsed, status: 'success' };
  if (progress <= 0) return { progress: 0, elapsedMs: elapsed, status: 'failed' };
  if (elapsed >= cfg.durationMs) return { progress, elapsedMs: elapsed, status: 'failed' };
  return { progress, elapsedMs: elapsed, status: 'running' };
}

// ---------------------------------------------------------------------------
// 鱼种抽取（稀有度只影响权重）
// ---------------------------------------------------------------------------

/** 从候选鱼种里按稀有度权重抽一条；rng 可注入以便确定性测试 */
export function pickFish<T extends { rarity: 'common' | 'uncommon' | 'rare' }>(
  candidates: readonly T[],
  rng: () => number = Math.random,
): T | undefined {
  if (candidates.length === 0) return undefined;
  const weights: Record<string, number> = { common: 6, uncommon: 3, rare: 1 };
  const total = candidates.reduce((n, f) => n + weights[f.rarity], 0);
  let r = clamp01(rng()) * total;
  for (const fish of candidates) {
    r -= weights[fish.rarity];
    if (r < 0) return fish;
  }
  return candidates[candidates.length - 1];
}
