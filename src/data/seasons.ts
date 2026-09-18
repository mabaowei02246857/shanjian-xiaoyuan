import type { SeasonId } from '../types/game';

/** 节气配置 */
export interface SeasonConfig {
  id: SeasonId;
  /** 节气名 */
  name: string;
  /** 公历区间，用于界面展示 */
  dateRange: string;
  /** 农谚提示 —— 用于场景提示文案与世界状态回声 */
  proverb: string;
  /** 视觉基调，供形象设计侧的节气色彩系统使用 */
  palette: string;
}

/**
 * 八个节气配置表。每季 5 个游戏日，合计 40 个游戏日。
 * 数据来源：立项文档《时间系统》一节与附录 C。
 */
export const SEASONS: readonly SeasonConfig[] = [
  { id: 'mangzhong', name: '芒种', dateRange: '6 月 5 日 — 20 日', proverb: '芒种不种，再种无用', palette: '新绿' },
  { id: 'xiazhi', name: '夏至', dateRange: '6 月 21 日 — 7 月 6 日', proverb: '夏至有雷三伏热', palette: '亮青' },
  { id: 'xiaoshu', name: '小暑', dateRange: '7 月 7 日 — 22 日', proverb: '小暑热得透，大暑凉飕飕', palette: '深绿' },
  { id: 'dashu', name: '大暑', dateRange: '7 月 23 日 — 8 月 7 日', proverb: '大暑不暑，五谷不鼓', palette: '浓绿转黄' },
  { id: 'liqiu', name: '立秋', dateRange: '8 月 8 日 — 22 日', proverb: '立秋十天遍地黄', palette: '黄绿' },
  { id: 'chushu', name: '处暑', dateRange: '8 月 23 日 — 9 月 7 日', proverb: '处暑不出头，割谷喂老牛', palette: '金绿' },
  { id: 'bailu', name: '白露', dateRange: '9 月 8 日 — 22 日', proverb: '白露白迷迷，秋分稻秀齐', palette: '银绿' },
  { id: 'qiufen', name: '秋分', dateRange: '9 月 23 日 — 10 月 8 日', proverb: '秋分不生田', palette: '金黄' },
];

/** 每个节气包含的游戏日数 */
export const DAYS_PER_SEASON = 5;

/** 一局游戏的总游戏日数（8 × 5 = 40） */
export const TOTAL_DAYS = SEASONS.length * DAYS_PER_SEASON;
