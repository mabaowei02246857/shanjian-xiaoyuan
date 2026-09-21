import type { SeasonId } from '../types/game';

/** 作物配置 */
export interface CropConfig {
  /** 编号，如 C01 */
  id: string;
  name: string;
  /** 适播节气 */
  sowSeason: SeasonId;
  /** 成熟所需的「有效生长日」数（即被浇过水的天数） */
  growDays: number;
  /** 基础售价（文） */
  basePrice: number;
  /** 设计要点，来源：立项文档《作物系统》 */
  note: string;
  /**
   * 果实主色（成熟期）。用于作物纹理绘制 —— 12 种作物共用生长逻辑，
   * 但外观必须有区分度，果实色是最直观的一层。
   */
  fruitColor: number;
  /**
   * 外观形状模板。四类骨架覆盖全部作物：
   *   vine 藤蔓（细藤垂果）/ bush 灌木（丛生圆果）/
   *   tall 高杆（立杆顶穗）/ root 根茎（贴地大叶）
   */
  shape: 'vine' | 'bush' | 'tall' | 'root';
}

/**
 * 十二种作物。数据来源：立项文档《作物系统》与附录 C《节气—作物对照表》。
 * 平衡性调整只改本表，不动代码 —— 这是数据层存在的意义。
 */
export const CROPS: readonly CropConfig[] = [
  { id: 'C01', name: '黄瓜', sowSeason: 'xiazhi', growDays: 6, basePrice: 12, note: '成熟最快，用于制造首次成功体验', fruitColor: 0x5fae4a, shape: 'vine' },
  { id: 'C02', name: '番茄', sowSeason: 'xiazhi', growDays: 8, basePrice: 20, note: '可连续采收，示范持续收益', fruitColor: 0xd94f3d, shape: 'bush' },
  { id: 'C03', name: '黄豆', sowSeason: 'mangzhong', growDays: 9, basePrice: 16, note: '可加工为豆腐，引入加工链', fruitColor: 0xc9a54a, shape: 'bush' },
  { id: 'C04', name: '玉米', sowSeason: 'mangzhong', growDays: 11, basePrice: 28, note: '高价值长周期，制造取舍', fruitColor: 0xf2c14e, shape: 'tall' },
  { id: 'C05', name: '茄子', sowSeason: 'xiaoshu', growDays: 10, basePrice: 24, note: '需每日浇水，惩罚断档', fruitColor: 0x7b4fa8, shape: 'bush' },
  { id: 'C06', name: '辣椒', sowSeason: 'xiaoshu', growDays: 9, basePrice: 22, note: '可晒为干辣椒，延长储存', fruitColor: 0xd45b2a, shape: 'bush' },
  { id: 'C07', name: '南瓜', sowSeason: 'dashu', growDays: 12, basePrice: 36, note: '占地 2×2，引入空间规划', fruitColor: 0xe08a2e, shape: 'root' },
  { id: 'C08', name: '丝瓜', sowSeason: 'dashu', growDays: 8, basePrice: 20, note: '需搭架，作为工具升级触发点', fruitColor: 0x8aa84a, shape: 'vine' },
  { id: 'C09', name: '花生', sowSeason: 'liqiu', growDays: 11, basePrice: 30, note: '地下结果，收获时提供视觉惊喜', fruitColor: 0xc9b06a, shape: 'root' },
  { id: 'C10', name: '甘薯', sowSeason: 'liqiu', growDays: 13, basePrice: 40, note: '单季最高价，同时风险最高', fruitColor: 0xb5654a, shape: 'root' },
  { id: 'C11', name: '萝卜', sowSeason: 'chushu', growDays: 7, basePrice: 18, note: '耐寒，后期品质提升', fruitColor: 0xe8e2f0, shape: 'root' },
  { id: 'C12', name: '白菜', sowSeason: 'chushu', growDays: 8, basePrice: 22, note: '丰收宴必需材料', fruitColor: 0xaed680, shape: 'root' },
];

/** 按编号索引，避免每次查找都遍历数组 */
export const CROP_BY_ID: ReadonlyMap<string, CropConfig> = new Map(CROPS.map((c) => [c.id, c]));
