import type { CropConfig } from '../data/crops';
import type { CropStage, SeasonId } from '../types/game';

/** 连续多少天未浇水判定为枯萎 */
export const WILT_AFTER_DRY_DAYS = 3;

/**
 * 推算作物当前所处的生长阶段 —— 本项目的核心纯函数。
 *
 * 约束来源：立项文档 5.3「约束二」与《技术栈》§3.2。
 * 函数内不含随机数、不含场景引用、不含渲染逻辑，因此：
 *   1. 可在 Node 环境下直接单元测试，不需要启动浏览器；
 *   2. H2 / H3 的对照实验只需替换参数，不必改写代码。
 *
 * @param crop        作物配置
 * @param plantedDay  播种时的游戏日
 * @param wateredDays 本茬次内已浇水的游戏日列表
 * @param today       当前游戏日
 */
export function getStage(
  crop: CropConfig,
  plantedDay: number,
  wateredDays: readonly number[],
  today: number,
): CropStage {
  // 尚未播种的当天视为种子
  if (today < plantedDay) return 'seed';

  const watered = new Set(wateredDays);

  const effectiveDays = countWateredDays(watered, plantedDay, today);

  // 成熟优先：已成熟的作物不再因断水而枯萎，避免「离开几天回来全枯光」的挫败。
  // 对应交互设计决策 D7「零惩罚失败」与假设 H3「降低时间焦虑」。
  if (effectiveDays >= crop.growDays) return 'mature';

  // 未成熟时，连续断水达到阈值即判枯萎
  if (countTrailingDryDays(watered, plantedDay, today) >= WILT_AFTER_DRY_DAYS) {
    return 'wilted';
  }

  const progress = crop.growDays <= 0 ? 1 : effectiveDays / crop.growDays;
  if (progress <= 0) return 'seed';
  if (progress < 0.5) return 'sprout';
  return 'growing';
}

/** 生长进度 0 至 1，供界面展示进度条或高度变化 */
export function getProgress(
  crop: CropConfig,
  plantedDay: number,
  wateredDays: readonly number[],
  today: number,
): number {
  const watered = new Set(wateredDays);
  const effectiveDays = countWateredDays(watered, plantedDay, today);
  return Math.min(1, effectiveDays / Math.max(1, crop.growDays));
}

/** 播种时的节气是否为该作物的适播节气（对应附录 D 的 seasonFit 载荷） */
export function isSeasonFit(crop: CropConfig, season: SeasonId): boolean {
  return crop.sowSeason === season;
}

/** 收获产量。当前为简化模型，品质与多产留待后续版本。 */
export function getYield(): number {
  return 1;
}

// ---------------------------------------------------------------------------
// 内部辅助：刻意保持无副作用，便于独立验证
// ---------------------------------------------------------------------------

function countWateredDays(watered: ReadonlySet<number>, from: number, to: number): number {
  let n = 0;
  for (let day = from; day <= to; day += 1) {
    if (watered.has(day)) n += 1;
  }
  return n;
}

/** 从 today 往回数，连续未浇水的天数 */
function countTrailingDryDays(watered: ReadonlySet<number>, from: number, to: number): number {
  let n = 0;
  for (let day = to; day >= from; day -= 1) {
    if (watered.has(day)) break;
    n += 1;
  }
  return n;
}
