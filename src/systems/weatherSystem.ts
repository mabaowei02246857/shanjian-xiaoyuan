import type { EventBus } from '../bus';
import { weatherForDay, type WeatherType } from '../data/weather';
import type { TimeSystem } from './timeSystem';

/**
 * 天气系统（B1）。
 *
 * 天气是日期的纯派生（见 data/weather.ts），本系统只负责在日期变化时重算当日
 * 天气并广播 `weather:changed`，供场景层着色 / 氛围与音效层切换背景声。
 * 自身不持有需要存档的状态 —— 读档按当天重算即可。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */
export class WeatherSystem {
  private current: WeatherType;

  constructor(private readonly bus: EventBus, private readonly time: TimeSystem) {
    this.current = weatherForDay(time.currentDay);

    // 与设施重置、出货箱结算、委托刷新同一订阅口：自动计时与手动「下一天」
    // 都会广播 time:changed，一处订阅覆盖两条推进路径。
    bus.on('time:changed', (p) => {
      const weather = weatherForDay(p.day);
      if (weather !== this.current) {
        this.current = weather;
        this.bus.emit('weather:changed', { weather, day: p.day });
      }
    });
  }

  /** 当日天气 */
  get currentWeather(): WeatherType {
    return this.current;
  }

  /** 是否雨天 */
  get isRainy(): boolean {
    return this.current === 'rain';
  }

  /** 重开 / 读档后按当天对齐（天气纯派生，无需恢复字段） */
  reset(day = this.time.currentDay): void {
    this.current = weatherForDay(day);
  }
}
