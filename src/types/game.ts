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

/**
 * 地块的生命周期状态 —— 地块状态机（流程表任务 2.4）的五种状态。
 *
 * 与 `CropStage` 的区别：`CropStage` 描述「作物长成什么样」，本类型描述
 * 「这块地现在允许做什么」。前者是作物的属性，后者是地块的属性 ——
 * 空地没有作物，但地块本身仍有状态（荒地 / 已整地）。
 */
export type PlotLifecycle = 'wild' | 'tilled' | 'growing' | 'harvestable' | 'wilted';

/** 五种地块状态的中文名，供界面与拒绝文案复用，避免文案分散 */
export const PLOT_LIFECYCLE_LABEL: Record<PlotLifecycle, string> = {
  wild: '荒地',
  tilled: '已整地',
  growing: '生长中',
  harvestable: '可收获',
  wilted: '已枯萎',
};

/**
 * 地块上可执行的动作。
 * `clear` 与 `wither` 不来自玩家点击：前者是清理枯苗，后者由时间推进触发。
 * 把它们一并纳入状态机，是为了让「枯萎」这条时间驱动的迁移
 * 与玩家动作走同一套合法性判定，不留规则缝隙。
 */
export type PlotAction = 'till' | 'sow' | 'water' | 'harvest' | 'clear' | 'wither';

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
  /** 这一茬是否已施过肥料；收获/清茬后重置。施肥使收成品质提一档 */
  fertilized: boolean;
}

/** 构造一块空地 */
export function createEmptyPlot(): PlotState {
  return { tilled: false, cropId: null, plantedDay: null, wateredDays: [], fertilized: false };
}

/**
 * 地块上的杂物种类。
 *
 * 放在这里（跨层的 types/）而不是 farmSystem 里，是为了让 data/regrow.ts 的
 * **再生周期表**能引用它而不用反向去 import 系统层。
 * `farmSystem` 仍把它重新导出，历史引用（saveSystem、FarmScene）一行都不用改。
 */
export type DebrisKind = 'weed' | 'rock' | 'branch';
