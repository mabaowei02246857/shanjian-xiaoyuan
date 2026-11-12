import { describe, expect, it } from 'vitest';

import { CROPS } from '../src/data/crops';
import { seedId } from '../src/data/items';
import { isRainy, weatherForDay, WEATHER_SEQUENCE, WEATHER_LABEL } from '../src/data/weather';
import { collect, makeWorld } from './helpers';

/** 开局芒种适播作物，整地播种用 */
const SEASON_CROP = CROPS.find((c) => c.sowSeason === 'mangzhong')!;
const SEED = seedId(SEASON_CROP.id);

describe('B1 天气派生（weatherForDay 确定性轮换）', () => {
  it('按 8 天固定序列映射，绕一圈回到开头，不抽随机', () => {
    for (let day = 1; day <= WEATHER_SEQUENCE.length; day += 1) {
      expect(weatherForDay(day)).toBe(WEATHER_SEQUENCE[(day - 1) % WEATHER_SEQUENCE.length]);
    }
    expect(weatherForDay(WEATHER_SEQUENCE.length + 1)).toBe(WEATHER_SEQUENCE[0]);
  });

  it('非法日期回退晴天，不让脏日期把生成打穿', () => {
    expect(weatherForDay(0)).toBe('sunny');
    expect(weatherForDay(-3)).toBe('sunny');
    expect(weatherForDay(NaN)).toBe('sunny');
  });

  it('三态都有中文标签，雨天判据一致', () => {
    for (const w of ['sunny', 'cloudy', 'rain'] as const) {
      expect(WEATHER_LABEL[w]).toBeTruthy();
    }
    expect(isRainy(4)).toBe(true);
    expect(isRainy(1)).toBe(false);
  });
});

describe('B1 天气系统（WeatherSystem 广播）', () => {
  it('构造对齐当日天气；天气变化才广播，同态不重复 emit', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'weather:changed');

    expect(w.weather.currentWeather).toBe(weatherForDay(1));
    expect(w.weather.isRainy).toBe(false);

    w.time.advanceDay(); // day2 阴
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ weather: 'cloudy', day: 2 });

    w.time.advanceDay(); // day3 晴
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ weather: 'sunny', day: 3 });

    w.time.advanceDay(); // day4 雨
    expect(events).toHaveLength(3);
    expect(events[2]).toMatchObject({ weather: 'rain', day: 4 });
    expect(w.weather.isRainy).toBe(true);
  });

  it('reset 按指定日期重新对齐，不残留旧天气', () => {
    const w = makeWorld();
    w.weather.reset(4);
    expect(w.weather.currentWeather).toBe('rain');
    w.weather.reset(1);
    expect(w.weather.currentWeather).toBe('sunny');
  });
});

describe('B1 雨天自动浇水', () => {
  it('雨天无需水车也给在田地块自动浇上，并广播 crop:watered', () => {
    const w = makeWorld();
    const watered = collect(w.bus, 'crop:watered');

    w.inventory.add(SEED, 1);
    w.farm.act(0, 0, { seedItemId: SEED }); // 整地
    w.farm.act(0, 0, { seedItemId: SEED }); // 播种（day1）
    w.farm.act(0, 0, { seedItemId: SEED }); // 手动浇 day1

    // day2 阴、day3 晴：都不自动浇；day4 雨：自动浇
    w.time.advanceDay();
    w.time.advanceDay();
    expect(w.farm.plotAt(0, 0).wateredDays).toEqual([1]);

    w.time.advanceDay(); // day4 雨
    const plot = w.farm.plotAt(0, 0);
    expect(plot.wateredDays).toContain(4);
    expect(watered.some((e) => e.day === 4)).toBe(true);
  });

  it('晴天/阴天不自动浇水，仍需手动或水车', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0, { seedItemId: SEED }); // day1 手动浇

    w.time.advanceDay(); // day2 阴
    expect(w.farm.plotAt(0, 0).wateredDays).toEqual([1]);
  });
});
