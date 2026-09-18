/**
 * 全局共享类型定义。
 * 位于分层结构中的「跨层」位置，供 data / systems / scenes 共同引用。
 */

/** 八个节气（芒种 → 秋分）。来源：立项文档《时间系统》 */
export type SeasonId =
  | 'mangzhong'
  | 'xiazhi'
  | 'xiaoshu'
  | 'dashu'
  | 'liqiu'
  | 'chushu'
  | 'bailu'
  | 'qiufen';

/** 作物生长阶段 */
export type CropStage = 'seed' | 'sprout' | 'growing' | 'mature' | 'wilted';

/** 地块上可执行的动作 */
export type PlotAction = 'till' | 'sow' | 'water' | 'harvest';

/**
 * 单块田地的状态。
 * 必须是可序列化的普通对象 —— 约束一（状态与渲染分离）要求存档
 * 只需对该对象做一次序列化，不得包含 Phaser 对象、DOM 节点或闭包。
 */
export interface PlotState {
  /** 是否已锄地；未锄地不可播种 */
  tilled: boolean;
  /** 所种作物编号（如 C01）；空地为 null */
  cropId: string | null;
  /** 播种时的游戏日 */
  plantedDay: number | null;
  /** 已浇水的游戏日列表。按茬次重置 —— 约束二 */
  wateredDays: number[];
}

/** 构造一块空地 */
export function createEmptyPlot(): PlotState {
  return { tilled: false, cropId: null, plantedDay: null, wateredDays: [] };
}
