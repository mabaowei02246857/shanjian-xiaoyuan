import { CROP_BY_ID } from '../data/crops';
import { PLOT_LIFECYCLE_LABEL } from '../types/game';
import type { PlotAction, PlotLifecycle, PlotState } from '../types/game';
import { getStage } from './cropSystem';

/**
 * 地块状态机 —— 流程表任务 2.4。
 *
 * 完成标准要求「五种状态的非法迁移被明确拒绝」。这里的关键词是**明确**：
 * 非法迁移不返回 undefined、不静默忽略，而是返回一个带原因的拒绝结果，
 * 由调用方决定是提示玩家还是记一条埋点。这样规则只有一处定义，
 * 界面层不必再各写一份 if 判断。
 *
 * 本模块是纯函数，不持有状态、不依赖 Phaser，可在 Node 下逐条验证。
 */

/** 一次状态迁移的结果 */
export type TransitionResult =
  | { ok: true; next: PlotLifecycle }
  | { ok: false; reason: string };

/** 动作的中文名，同时用于拼拒绝原因与界面提示，避免文案分散在多处 */
const ACTION_LABEL: Record<PlotAction, string> = {
  till: '锄地',
  sow: '播种',
  water: '浇水',
  harvest: '收获',
  clear: '清理',
  wither: '枯萎',
};

/** 动作的中文名 */
export function actionLabel(action: PlotAction): string {
  return ACTION_LABEL[action];
}

/**
 * 合法迁移表。
 * 键为当前状态，值为「允许的动作 → 迁移后的状态」。
 *
 * 未出现在表里的组合一律非法 —— 这是「默认拒绝」而非「默认允许」：
 * 将来新增状态却忘记补表时，单测会立刻抓到，不会悄悄放行非法操作。
 */
const TRANSITIONS: Readonly<Record<PlotLifecycle, Partial<Record<PlotAction, PlotLifecycle>>>> = {
  // 荒地：只能锄地
  wild: { till: 'tilled' },
  // 已整地：只能播种
  tilled: { sow: 'growing' },
  // 生长中：可以浇水（自环，同一天重复浇水由上层做幂等处理）；时间推进可能使其枯萎
  growing: { water: 'growing', wither: 'wilted' },
  // 可收获：只能收获。收获后回到已整地（地已锄过，不必重锄）
  harvestable: { harvest: 'tilled' },
  // 已枯萎：只能清理。清理后回到已整地
  wilted: { clear: 'tilled' },
};

/** 某状态下的合法动作列表，供界面提示与测试使用 */
export function legalActionsFrom(state: PlotLifecycle): readonly PlotAction[] {
  return Object.keys(TRANSITIONS[state]) as PlotAction[];
}

/**
 * 状态迁移。非法迁移返回带原因的拒绝结果，而不是抛错 ——
 * 玩家的误操作是正常输入，不该走异常通道。
 *
 * @param from   当前地块状态
 * @param action 尝试执行的动作
 */
export function transition(from: PlotLifecycle, action: PlotAction): TransitionResult {
  const next = TRANSITIONS[from]?.[action];
  if (!next) {
    return {
      ok: false,
      reason: `${PLOT_LIFECYCLE_LABEL[from]}不能${ACTION_LABEL[action]}`,
    };
  }
  return { ok: true, next };
}

/**
 * 由地块的可序列化状态推算它当前处于五种状态中的哪一种。
 *
 * 这是「状态」与「规则」之间的唯一转换点：地块只存 tilled / cropId /
 * plantedDay / wateredDays 四个原始字段，状态是算出来的，不额外存储 ——
 * 避免出现「存下来的状态」与「实际生长情况」不一致这种最难排查的 bug。
 */
export function plotLifecycle(plot: PlotState, today: number, wiltTolerance = 0): PlotLifecycle {
  if (!plot.tilled) return 'wild';
  if (plot.cropId === null || plot.plantedDay === null) return 'tilled';

  const crop = CROP_BY_ID.get(plot.cropId);
  // 作物编号无法识别时按空地处理而不抛错 —— 存档损坏不应导致游戏无法启动
  if (!crop) return 'tilled';

  const stage = getStage(crop, plot.plantedDay, plot.wateredDays, today, wiltTolerance);
  if (stage === 'wilted') return 'wilted';
  if (stage === 'mature') return 'harvestable';
  return 'growing';
}
