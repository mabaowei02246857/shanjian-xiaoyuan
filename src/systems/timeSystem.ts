import type { EventBus } from '../bus';
import type { SeasonConfig } from '../data/seasons';
import { DAYS_PER_SEASON, SEASONS, TOTAL_DAYS } from '../data/seasons';

/**
 * 时间系统：节气推进、游戏日计时与时间流速（H3 的自变量）。
 *
 * 位于系统层，不含任何渲染调用。时间变化通过事件总线广播，
 * 场景层订阅后自行更新画面，两层之间没有直接引用（约束三）。
 *
 * 时间模型（立项文档《时间系统》）：
 *   一个游戏日 = 现实 N 分钟，N 可在 6 / 12 / 24 三档切换。
 * 因此时间**自动流转**，玩家不推进也会随现实时间进入下一天；
 * 同时保留手动「下一天」按钮作为立即推进的入口（与自动计时并存）。
 */

/** 现实分钟数 → 一个游戏日。对应假设 H3 的「时间流速可调」，取值 6 / 12 / 24。 */
export type TimeSpeedMinutes = 6 | 12 | 24;

/** 默认流速：一个游戏日 = 现实 12 分钟（立项文档《时间系统》） */
export const DEFAULT_SPEED_MINUTES: TimeSpeedMinutes = 12;

/** 可选的流速档位，升序 */
export const SPEED_OPTIONS: readonly TimeSpeedMinutes[] = [6, 12, 24];

export class TimeSystem {
  private day = 1;
  private speedMinutes: TimeSpeedMinutes = DEFAULT_SPEED_MINUTES;
  /** 当日发生的操作数，用于 day:end 载荷 */
  private actionsToday = 0;
  /**
   * 自动计时：已累计的现实毫秒数。
   * 不直接依赖 setInterval（那样无法在单测里推进时间），
   * 而是暴露 tick(ms) 供外部（场景层的 game loop）驱动，
   * 这样「一天到了」这个判定本身可以被精确单测。
   */
  private elapsedMs = 0;

  constructor(private readonly bus: EventBus) {
    this.emitChanged();
  }

  get currentDay(): number {
    return this.day;
  }

  get currentSeasonIndex(): number {
    return seasonIndexOf(this.day);
  }

  get currentSeason(): SeasonConfig {
    return SEASONS[this.currentSeasonIndex];
  }

  get speed(): TimeSpeedMinutes {
    return this.speedMinutes;
  }

  /** 当日已累计的现实毫秒（自动计时进度）。存档用。 */
  get dayElapsedMs(): number {
    return this.elapsedMs;
  }

  /**
   * 读档恢复时间状态（流速 + 当日累计进度）。
   * 与 setDay 分离：setDay 只改日期，本方法恢复计时器相关字段，
   * 读档时两者都需要、但语义不同，分开更清晰。
   */
  restoreTiming(speed: TimeSpeedMinutes, elapsedMs: number): void {
    this.speedMinutes = speed;
    this.elapsedMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
    // 恢复的累计若已经超过当前流速的一整天，就地推进（理论上不该发生，
    // 但存档被外部篡改时不能因此卡死）
    if (this.elapsedMs >= this.speedMinutes * 60_000) this.elapsedMs = 0;
  }

  /** 当前游戏日还差多少现实时间进入下一天（毫秒）。自动计时进度条用。 */
  get msUntilNextDay(): number {
    return this.speedMinutes * 60_000 - this.elapsedMs;
  }

  /** 当前游戏日已流逝的比例（0..1）。自动计时进度条用。 */
  get dayProgress(): number {
    return Math.min(1, this.elapsedMs / (this.speedMinutes * 60_000));
  }

  /** 修改时间流速（H3 的自变量） */
  setSpeed(minutes: TimeSpeedMinutes): void {
    if (this.speedMinutes === minutes) return;
    this.speedMinutes = minutes;
    this.bus.emit('time:speedChanged', { speed: minutes });
  }

  /**
   * 驱动自动计时：累计现实流逝时间，满了就自动进入下一天。
   *
   * 为什么把计时驱动放这里而不是放在场景层：它决定「何时进入下一天」，
   * 属于时间系统的职责；场景层只负责每帧调用 tick(delta)。
   * 放在这里之后，「6 分钟一到就推进」这个核心行为可以脱离浏览器单测。
   */
  tick(deltaMs: number): void {
    if (this.day >= TOTAL_DAYS) return;
    this.elapsedMs += deltaMs;
    const dayMs = this.speedMinutes * 60_000;
    while (this.elapsedMs >= dayMs && this.day < TOTAL_DAYS) {
      this.elapsedMs -= dayMs;
      this.advanceDay();
    }
  }

  /**
   * 手动「下一天」：推进一日，并放弃当天剩余的现实时间。
   * 与自动计时的区别就在「是否重置累计」——自动计时是扣减（tick 内部），
   * 手动是整体清零（否则手动点一下后、自动计时会立刻又推进一天）。
   */
  advanceDayManually(): void {
    if (this.day >= TOTAL_DAYS) return;
    this.advanceDay();
    this.elapsedMs = 0;
  }

  /**
   * 直接设定当前游戏日，供读档使用。
   * 会夹到 [1, TOTAL_DAYS] 区间：越界的 day 会让季节索引越界，
   * 读档时宁可夹紧也不要让后续取 season 取到 undefined。
   */
  setDay(day: number): void {
    if (!Number.isFinite(day)) return;
    const clamped = Math.min(TOTAL_DAYS, Math.max(1, Math.floor(day)));
    if (clamped === this.day) return;
    this.day = clamped;
    this.actionsToday = 0;
    this.emitChanged();
  }

  /** 重开一局 */
  reset(): void {
    this.day = 1;
    this.actionsToday = 0;
    this.elapsedMs = 0;
    this.emitChanged();
  }

  /** 记录一次玩法操作，供 day:end 统计 */
  countAction(): void {
    this.actionsToday += 1;
  }

  /** 推进一个游戏日（手动按钮与自动计时共用的底层推进） */
  advanceDay(): void {
    if (this.day >= TOTAL_DAYS) return;

    this.bus.emit('day:end', { day: this.day, actionsToday: this.actionsToday });
    this.actionsToday = 0;
    this.day += 1;
    this.emitChanged();
  }

  private emitChanged(): void {
    this.bus.emit('time:changed', {
      day: this.day,
      season: this.currentSeason.id,
      seasonIndex: this.currentSeasonIndex,
      isFinalDay: isFinalDay(this.day),
    });
  }
}

/** 游戏日 → 节气序号（0 起） */
export function seasonIndexOf(day: number): number {
  const index = Math.floor((day - 1) / DAYS_PER_SEASON);
  return Math.min(SEASONS.length - 1, Math.max(0, index));
}

/** 游戏日 → 节气配置 */
export function seasonOf(day: number): SeasonConfig {
  return SEASONS[seasonIndexOf(day)];
}

/** 是否为最后一个游戏日（秋分丰收宴的触发条件之一） */
export function isFinalDay(day: number): boolean {
  return day >= TOTAL_DAYS;
}
