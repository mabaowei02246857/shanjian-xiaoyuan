import { bus } from './bus';
import { AnalyticsSystem } from './systems/analyticsSystem';
import { TimeSystem } from './systems/timeSystem';

/**
 * 装配层：在模块加载时创建全局唯一的系统实例。
 *
 * 场景层从这里取得系统，避免各场景各自 new 出一份互不相通的状态。
 * 埋点系统的实例化本身就是「挂载」动作 —— 它只订阅事件，不需要
 * 玩法代码做任何配合（约束三）。
 */
export const time = new TimeSystem(bus);
export const analytics = new AnalyticsSystem(bus);

export { bus };
