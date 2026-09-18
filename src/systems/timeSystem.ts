import type { EventBus } from '../bus';
import type { SeasonConfig } from '../data/seasons';
import { DAYS_PER_SEASON, SEASONS, TOTAL_DAYS } from '../data/seasons';

/**
 * 时间系统：节气推进与游戏日计时。
 *
 * 位于系统层，不含任何渲染调用。时间变化通过事件总线广播，
 * 场景层订阅后自行更新画面，两层之间没有直接引用（约束三）。
 */

/** 现实分钟数 → 一个游戏日。对应假设 H3 的「时间流速可调」，取值 6 / 12 / 24。 */
export type TimeSpeedMinutes = 6 | 12 | 24;

/** 默认流速：一个游戏日 = 现实 12 分钟（立项文档《时间系统》） */
export const DEFAULT_SPEED_MINUTES: TimeSpeedMinutes = 12;

export class TimeSystem {
  private day = 1;
  private speedMinutes: TimeSpeedMinutes = DEFAULT_SPEED_MINUTES;
  /** 当日发生的操作数，用于 day:end 载荷 */
  private actionsToday = 0;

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

  /** 修改时间流速（H3 的自变量）。后续版本接入自动计时后生效。 */
  setSpeed(minutes: TimeSpeedMinutes): void {
    this.speedMinutes = minutes;
  }

  /** 记录一次玩法操作，供 day:end 统计 */
  countAction(): void {
    this.actionsToday += 1;
  }

  /** 推进一个游戏日 */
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
