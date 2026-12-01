import type { CropConfig } from '../data/crops';
import type { Quality } from '../data/items';
import { seasonOf } from './timeSystem';
import type { CropStage, SeasonId } from '../types/game';

/** 连续多少天未浇水判定为枯萎 */
export const WILT_AFTER_DRY_DAYS = 3;

/**
 * 非适宜节气播种时，整个生长周期的成长折算系数。
 * 来源：立项文档《时间系统》——「玩家若在非适宜节气**播种**，
 * 作物生长速度降至 60%，但不会死亡」（流程表任务 3.4）。
 *
 * 关键语义：减速依据是**播种那一刻的节气**，而不是生长过程中经过的每一天。
 * 一旦在适播节气种下，整茬都按 100% 速度；在非适播节气种下则整茬 60%。
 * 这样「适播节气」=「最适合下种的窗口」，与作物生长周期长短无关
 * （否则 growDays 超过节气长度 5 天的作物永远无法满速成熟）。
 */
export const OFF_SEASON_GROWTH_FACTOR = 0.6;

/**
 * 推算作物当前所处的生长阶段 —— 本项目的核心纯函数。
 *
 * 约束来源：立项文档 5.3「约束二」与《技术栈》§3.2。
 * 函数内不含随机数、不含场景引用、不含渲染逻辑，因此：
 *   1. 可在 Node 环境下直接单元测试，不需要启动浏览器；
 *   2. H2 / H3 的对照实验只需替换参数，不必改写代码。
 *
 * 节气适配规则（任务 3.4）：以「播种当天的节气」判定是否适播，
 * 适播则每个有效浇水日记 1，非适播则记 OFF_SEASON_GROWTH_FACTOR。
 * 跨节气生长不中断、不死亡，只是整体变慢。
 *
 * @param crop        作物配置
 * @param plantedDay  播种时的游戏日
 * @param wateredDays 本茬次内已浇水的游戏日列表
 * @param today       当前游戏日
 * @param wiltTolerance 耕种技能额外宽容的断水天数（基准阈值之上再加；不增产、不改品质）
 */
export function getStage(
  crop: CropConfig,
  plantedDay: number,
  wateredDays: readonly number[],
  today: number,
  wiltTolerance = 0,
): CropStage {
  // 尚未播种的当天视为种子
  if (today < plantedDay) return 'seed';

  const watered = new Set(wateredDays);

  const effectiveDays = effectiveGrowthDays(crop, watered, plantedDay, today);

  // 成熟优先：已成熟的作物不再因断水而枯萎，避免「离开几天回来全枯光」的挫败。
  // 对应交互设计决策 D7「零惩罚失败」与假设 H3「降低时间焦虑」。
  // 加 epsilon 容差：非适播播种时有效日按 0.6 累加，浮点下「10 天×0.6」
  // 可能是 5.9999… 而不是 6，不加容差会导致本应成熟的作物永远差一丝。
  if (effectiveDays >= crop.growDays - 1e-9) return 'mature';

  // 未成熟时，连续断水达到阈值即判枯萎（耕种技能可放宽阈值）
  if (countTrailingDryDays(watered, plantedDay, today) >= WILT_AFTER_DRY_DAYS + wiltTolerance) {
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
  const effectiveDays = effectiveGrowthDays(crop, watered, plantedDay, today);
  return Math.min(1, effectiveDays / Math.max(1, crop.growDays));
}

/** 播种时的节气是否为该作物的适播节气（对应附录 D 的 seasonFit 载荷） */
export function isSeasonFit(crop: CropConfig, season: SeasonId): boolean {
  return crop.sowSeason === season || (crop.lateSeasons?.includes(season) ?? false);
}

/**
 * 各品质单茬收获份数（2026-11-29 完备化①）：普通 1 / 优质 2 / 极品 3。
 * 施肥、浇满整个生长周期已经体现在品质档位上，不在此重复加份；确定性无随机。
 */
export const YIELD_BY_QUALITY: Record<Quality, number> = {
  normal: 1,
  silver: 2,
  gold: 3,
};

/** 收获产量：按品质给份数（普通 1 / 优质 2 / 极品 3）。 */
export function getYield(quality: Quality): number {
  return YIELD_BY_QUALITY[quality];
}

/** 浇水覆盖度达到该比例方可评优质（银） */
const SILVER_COVERAGE = 0.7;

/**
 * 收获品质判定（A1）—— 与生长阶段同为纯函数：不含随机数、不读时钟、不碰场景。
 *
 * 星露谷的品质由运气与耕作等级抽概率；本项目无随机源、也尚无技能等级，
 * 因此改用**确定性可复现信号**：适播与否 + 本茬浇水覆盖度。同样的地块历史必然得到同一档品质。
 *
 * 档位（参照星露谷银 / 金，本项目不设铱金档）：
 *   - 适播 + 浇满整个生长周期 → 极品 gold
 *   - 浇水覆盖度 ≥ 70% → 优质 silver（非适播播种最高只到优质，不产极品）
 *   - 其余 → 普通 normal
 *
 * @param crop        作物配置
 * @param plantedDay  播种时的游戏日
 * @param wateredDays 本茬次内已浇水的游戏日列表
 * @param today       当前游戏日
 */
export function gradeCrop(
  crop: CropConfig,
  plantedDay: number,
  wateredDays: readonly number[],
  today: number,
  fertilized = false,
): Quality {
  const fit = isSeasonFit(crop, seasonOf(plantedDay).id);
  const watered = new Set(wateredDays);
  let waterCount = 0;
  for (let d = plantedDay; d <= today; d += 1) {
    if (watered.has(d)) waterCount += 1;
  }
  const coverage = Math.min(1, waterCount / Math.max(1, crop.growDays));

  let quality: Quality;
  if (coverage >= 1 - 1e-9) quality = fit ? 'gold' : 'silver';
  else if (coverage >= SILVER_COVERAGE) quality = 'silver';
  else quality = 'normal';

  // 施肥把这一茬品质提一档（普通→优质→极品，极品封顶）。提质只抬档位，不改浇水覆盖度判据。
  return fertilized ? upQuality(quality) : quality;
}

/** 品质向上提一档；极品封顶 */
function upQuality(q: Quality): Quality {
  return q === 'normal' ? 'silver' : q === 'silver' ? 'gold' : 'gold';
}

// ---------------------------------------------------------------------------
// 内部辅助：刻意保持无副作用，便于独立验证
// ---------------------------------------------------------------------------

/**
 * 累计「有效生长日」。
 * 减速系数由**播种当天**的节气一次判定：适播则每个浇水日记 1，
 * 非适播则记 OFF_SEASON_GROWTH_FACTOR。这是任务 3.4 的核心计算，也是纯函数。
 */
function effectiveGrowthDays(
  crop: CropConfig,
  watered: ReadonlySet<number>,
  plantedDay: number,
  today: number,
): number {
  const fit = isSeasonFit(crop, seasonOf(plantedDay).id);
  const factor = fit ? 1 : OFF_SEASON_GROWTH_FACTOR;

  let total = 0;
  for (let day = plantedDay; day <= today; day += 1) {
    if (watered.has(day)) total += factor;
  }
  return total;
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
