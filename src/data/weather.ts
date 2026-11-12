/**
 * 天气（B1）：晴 / 阴 / 雨三态。
 *
 * 生成口径与紧俏作物、委托一致 —— **确定性可复现**：第几天就取固定序列里的
 * 第几条（按天数取模循环），不使用随机数。同一天读档 / 重开天气完全一致，便于
 * 单测与复现；日后若要接随机天气，也只替换本文件的派生函数，不动系统层。
 *
 * 天气是日期的纯派生，不另存持久状态：读档 setDay 后按当天重算即可。
 */

export type WeatherType = 'sunny' | 'cloudy' | 'rain';

/** 天气中文标签，面板与播报直接取用 */
export const WEATHER_LABEL: Readonly<Record<WeatherType, string>> = {
  sunny: '晴',
  cloudy: '阴',
  rain: '雨',
};

/**
 * 天气轮换序列（8 天一循环）。雨天占 2/8：既给「下雨自动浇水」留出稳定出现的
 * 节奏，又不至于天天落雨压住手动浇水的玩法。顺序刻意错开两场雨，避免连阴雨。
 */
export const WEATHER_SEQUENCE: readonly WeatherType[] = [
  'sunny',
  'cloudy',
  'sunny',
  'rain',
  'sunny',
  'sunny',
  'cloudy',
  'rain',
];

/**
 * 第 day 天的天气。day 从 1 起数；非法日期回退晴天，不让脏日期把生成打穿。
 */
export function weatherForDay(day: number): WeatherType {
  if (!Number.isInteger(day) || day <= 0) return 'sunny';
  return WEATHER_SEQUENCE[(day - 1) % WEATHER_SEQUENCE.length];
}

/** 是否为雨天（自动浇水的判据） */
export function isRainy(day: number): boolean {
  return weatherForDay(day) === 'rain';
}
