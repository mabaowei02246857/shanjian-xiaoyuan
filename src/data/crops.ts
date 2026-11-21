import type { SeasonId } from '../types/game';

/** 作物配置 */
export interface CropConfig {
  /** 编号，如 C01 */
  id: string;
  name: string;
  /** 适播节气 */
  sowSeason: SeasonId;
  /**
   * 晚售节气：这些节气里商店仍照卖该作物种子，且种下按适播满速生长。
   * 用于处暑晚熟的萝卜/白菜在白露补种，避免终局必需材料断种；
   * 不改 growDays，只是把可下种与可购买的窗口往后顺延一档。秋分不再挂卖（剩余天数不足以成熟）。
   */
  lateSeasons?: readonly SeasonId[];
  /** 成熟所需的「有效生长日」数（即被浇过水的天数） */
  growDays: number;
  /** 基础售价（文） */
  basePrice: number;
  /** 设计要点，来源：立项文档《作物系统》 */
  note: string;
  /**
   * 果实主色（成熟期）。用于作物纹理绘制 —— 全部作物共用生长逻辑，
   * 但外观必须有区分度，果实色是最直观的一层。
   */
  fruitColor: number;
  /**
   * 外观形状模板。四类骨架覆盖全部作物：
   *   vine 藤蔓（细藤垂果）/ bush 灌木（丛生圆果）/
   *   tall 高杆（立杆顶穗）/ root 根茎（贴地大叶）
   */
  shape: 'vine' | 'bush' | 'tall' | 'root';
  /**
   * 大田作物标记（2026-11-21）。
   * true = 玉米/小麦/高粱这类谷物，只能种在「农田」屏的田里；
   * 缺省 = 蔬菜与经济作物，只能种在院子的菜畦里。
   * 由 FarmSystem 在播种时校验，两处都种不下去会给明确提示。
   */
  fieldCrop?: boolean;
}

/**
 * 作物表。数据来源：立项文档《作物系统》与附录 C《节气—作物对照表》，
 * 后续按 A3 拓展补充立秋高秆与秋分收尾茬。
 * 平衡性调整只改本表，不动代码 —— 这是数据层存在的意义。
 */
export const CROPS: readonly CropConfig[] = [
  { id: 'C01', name: '黄瓜', sowSeason: 'xiazhi', growDays: 6, basePrice: 12, note: '成熟最快，用于制造首次成功体验', fruitColor: 0x5fae4a, shape: 'vine' },
  { id: 'C02', name: '番茄', sowSeason: 'xiazhi', growDays: 8, basePrice: 20, note: '可连续采收，示范持续收益', fruitColor: 0xd94f3d, shape: 'bush' },
  { id: 'C03', name: '黄豆', sowSeason: 'mangzhong', growDays: 9, basePrice: 16, note: '可加工为豆腐，引入加工链', fruitColor: 0xc9a54a, shape: 'bush' },
  { id: 'C04', name: '玉米', sowSeason: 'mangzhong', growDays: 11, basePrice: 28, note: '高价值长周期，制造取舍', fruitColor: 0xf2c14e, shape: 'tall', fieldCrop: true },
  { id: 'C05', name: '茄子', sowSeason: 'xiaoshu', growDays: 10, basePrice: 24, note: '需每日浇水，惩罚断档', fruitColor: 0x7b4fa8, shape: 'bush' },
  { id: 'C06', name: '辣椒', sowSeason: 'xiaoshu', growDays: 9, basePrice: 22, note: '可晒为干辣椒，延长储存', fruitColor: 0xd45b2a, shape: 'bush' },
  { id: 'C07', name: '南瓜', sowSeason: 'dashu', growDays: 12, basePrice: 36, note: '占地 2×2，引入空间规划', fruitColor: 0xe08a2e, shape: 'root' },
  { id: 'C08', name: '丝瓜', sowSeason: 'dashu', growDays: 8, basePrice: 20, note: '需搭架，作为工具升级触发点', fruitColor: 0x8aa84a, shape: 'vine' },
  { id: 'C09', name: '花生', sowSeason: 'liqiu', growDays: 11, basePrice: 30, note: '地下结果，收获时提供视觉惊喜', fruitColor: 0xc9b06a, shape: 'root' },
  { id: 'C10', name: '甘薯', sowSeason: 'liqiu', growDays: 13, basePrice: 40, note: '单季最高价，同时风险最高', fruitColor: 0xb5654a, shape: 'root' },
  { id: 'C11', name: '萝卜', sowSeason: 'chushu', lateSeasons: ['bailu'], growDays: 7, basePrice: 18, note: '耐寒，后期品质提升', fruitColor: 0xe8e2f0, shape: 'root' },
  { id: 'C12', name: '白菜', sowSeason: 'chushu', lateSeasons: ['bailu'], growDays: 8, basePrice: 22, note: '丰收宴必需材料', fruitColor: 0xaed680, shape: 'root' },
  { id: 'C13', name: '高粱', sowSeason: 'liqiu', growDays: 10, basePrice: 26, note: '秋收高秆，补高杆类外观与中等周期收益', fruitColor: 0xd98a3a, shape: 'tall', fieldCrop: true },
  { id: 'C14', name: '菠菜', sowSeason: 'qiufen', growDays: 5, basePrice: 14, note: '秋分收尾短茬耐寒叶菜，填补末节气空窗', fruitColor: 0x7fb05a, shape: 'root' },
  { id: 'C15', name: '小麦', sowSeason: 'mangzhong', lateSeasons: ['xiazhi'], growDays: 9, basePrice: 24, note: '大田夏收主粮，与玉米同期但更短，早收早换钱', fruitColor: 0xd9b45a, shape: 'tall', fieldCrop: true },
];

/** 按编号索引，避免每次查找都遍历数组 */
export const CROP_BY_ID: ReadonlyMap<string, CropConfig> = new Map(CROPS.map((c) => [c.id, c]));
