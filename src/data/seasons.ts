import type { SeasonId } from '../types/game';

/**
 * 节气色彩系统 —— 场景的环境基调色。
 *
 * 来源于《游戏设定》形象设计章的主张「视觉签名 + 节气色彩系统」：
 * 玩家不读日期栏也能从画面色温感知「现在是什么时节」。
 *
 * 边界（重要）：**只有环境色随节气变，作物状态色不变**。
 * 成熟=金黄 / 枯萎=枯棕是状态冗余编码（交互设计 D 组决策），
 * 若跟着季节变，玩家在秋天会认不出「这块地成熟了」。
 */
export interface SeasonColors {
  /** 场景背景（远山/天空基调），暗色系内做色相偏移而非亮度跳变 */
  sky: number;
  /** 荒地土壤 */
  soilRaw: number;
  /** 已整地土壤 */
  soilTilled: number;
  /** 浇水后土壤 */
  soilWet: number;
}

/** 节气配置 */
export interface SeasonConfig {
  id: SeasonId;
  /** 节气名 */
  name: string;
  /** 公历区间，用于界面展示 */
  dateRange: string;
  /** 农谚提示 —— 用于场景提示文案与世界状态回声 */
  proverb: string;
  /** 视觉基调的文字名（界面展示用），对应 colors */
  palette: string;
  /** 节气色彩系统的具体色值 */
  colors: SeasonColors;
}

/**
 * 八个节气配置表。每季 5 个游戏日，合计 40 个游戏日。
 * 数据来源：立项文档《时间系统》一节与附录 C；
 * 色值沿 palette 的文字基调展开：夏（绿）→ 秋（金）的渐进偏移，
 * 相邻节气刻意不同（否则换季时看不出变化，系统等于没做）。
 */
export const SEASONS: readonly SeasonConfig[] = [
  {
    id: 'mangzhong', name: '芒种', dateRange: '6 月 5 日 — 20 日', proverb: '芒种不种，再种无用', palette: '新绿',
    colors: { sky: 0x24391f, soilRaw: 0x6b5b3e, soilTilled: 0x8a7350, soilWet: 0x5c4a30 },
  },
  {
    id: 'xiazhi', name: '夏至', dateRange: '6 月 21 日 — 7 月 6 日', proverb: '夏至有雷三伏热', palette: '亮青',
    colors: { sky: 0x1f3826, soilRaw: 0x6f6041, soilTilled: 0x8e7754, soilWet: 0x5f4d32 },
  },
  {
    id: 'xiaoshu', name: '小暑', dateRange: '7 月 7 日 — 22 日', proverb: '小暑热得透，大暑凉飕飕', palette: '深绿',
    colors: { sky: 0x1d3322, soilRaw: 0x726344, soilTilled: 0x917a56, soilWet: 0x614f34 },
  },
  {
    id: 'dashu', name: '大暑', dateRange: '7 月 23 日 — 8 月 7 日', proverb: '大暑不暑，五谷不鼓', palette: '浓绿转黄',
    colors: { sky: 0x233620, soilRaw: 0x756546, soilTilled: 0x937c58, soilWet: 0x635135 },
  },
  {
    id: 'liqiu', name: '立秋', dateRange: '8 月 8 日 — 22 日', proverb: '立秋十天遍地黄', palette: '黄绿',
    colors: { sky: 0x2b3418, soilRaw: 0x7a6743, soilTilled: 0x967d55, soilWet: 0x665436 },
  },
  {
    id: 'chushu', name: '处暑', dateRange: '8 月 23 日 — 9 月 7 日', proverb: '处暑不出头，割谷喂老牛', palette: '金绿',
    colors: { sky: 0x303014, soilRaw: 0x7d6a45, soilTilled: 0x998058, soilWet: 0x685537 },
  },
  {
    id: 'bailu', name: '白露', dateRange: '9 月 8 日 — 22 日', proverb: '白露白迷迷，秋分稻秀齐', palette: '银绿',
    colors: { sky: 0x26301f, soilRaw: 0x7c6b4a, soilTilled: 0x98825c, soilWet: 0x675639 },
  },
  {
    id: 'qiufen', name: '秋分', dateRange: '9 月 23 日 — 10 月 8 日', proverb: '秋分不生田', palette: '金黄',
    colors: { sky: 0x363012, soilRaw: 0x806c46, soilTilled: 0x9c8359, soilWet: 0x6a5738 },
  },
];

/** 每个节气包含的游戏日数 */
export const DAYS_PER_SEASON = 5;

/** 一局游戏的总游戏日数（8 × 5 = 40） */
export const TOTAL_DAYS = SEASONS.length * DAYS_PER_SEASON;
