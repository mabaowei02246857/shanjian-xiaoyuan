import type { SeasonId } from './game';

/**
 * 事件总线的载荷表：键为事件名，值为载荷类型。
 *
 * 事件名沿用立项文档附录 D 的《埋点事件字典》，保持命名一致，
 * 使埋点系统只需订阅、无需在玩法代码里插入任何采集调用（约束三）。
 */
export interface GameEventMap {
  /** 时间推进后广播 */
  'time:changed': {
    day: number;
    season: SeasonId;
    seasonIndex: number;
    isFinalDay: boolean;
  };
  /** 场景提示出现（用于验证 H1，见附录 D） */
  'hint:shown': { hintId: string; x: number; y: number; day: number };
  /** 地块被操作（锄地 / 播种 / 浇水 / 收获前的通用动作） */
  'plot:acted': { x: number; y: number; action: 'till' | 'water' | 'harvest' };
  /** 播种成功 */
  'crop:planted': {
    cropId: string;
    x: number;
    y: number;
    day: number;
    /** 播种时的节气是否为该作物的适播节气 */
    seasonFit: boolean;
  };
  /** 浇水 */
  'crop:watered': { x: number; y: number; day: number };
  /** 收获 */
  'crop:harvested': { cropId: string; yield: number; day: number };
  /** 作物枯萎 */
  'crop:wilted': { cropId: string; daysSincePlanted: number };
  /** 无效点击（用于验证 H1） */
  'ui:mistap': { x: number; y: number };
  /** 一天结束 */
  'day:end': { day: number; actionsToday: number };
  /** 货币变化 */
  'money:changed': { money: number; delta: number };
  /** 界面提示：操作反馈与场景化引导共用（对应交互设计决策 D1） */
  'ui:message': { text: string; kind: 'info' | 'success' | 'warn' };
}

/** 全部合法事件名 */
export type EventName = keyof GameEventMap;
