import type { PlotAction } from '../types/game';

/**
 * 工具系统 —— 「干不同的活用不同的工具」。
 *
 * 设计取向（与交互设计决策的衔接）：完整的工具栏会推翻「一键式操作」
 * 的低门槛设计（H1 的基础），因此在用户明确要求「设置完整的工具栏」后，
 * 交互模型升级为「先选工具、再操作」—— 与星露谷的工具逻辑一致：
 * 工具不对，活就干不了，界面会提示该用哪一件。
 *
 * 工具与动作的对应关系只在本文件定义一处，系统层与界面层都从这里读，
 * 避免出现两份对应表各改各的。
 */

export type ToolId = 'hoe' | 'can' | 'pouch' | 'basket' | 'sickle' | 'axe' | 'rod';

export interface ToolConfig {
  id: ToolId;
  name: string;
  /** 一句话说明用途，切换工具时提示给玩家 */
  desc: string;
}

/**
 * 七件农具。顺序即快捷键顺序（1–7）与底部工具条的排列顺序。
 * 锄头放第一位：它是玩家拿到的第一件工具、也是开局第一件事（锄地）。
 * 斧头放在镰刀之后：砍树是「清院子不够用」时的第二来源（2026-10-04），
 * 而鱼竿放最后 —— 它属于「第二条收入线」，是玩家推进到河边后才用上的。
 */
export const TOOLS: readonly ToolConfig[] = [
  { id: 'hoe', name: '锄头', desc: '翻地、搬石头' },
  { id: 'can', name: '水壶', desc: '给作物浇水' },
  { id: 'pouch', name: '种子袋', desc: '把选好的种子播下去' },
  { id: 'basket', name: '篮子', desc: '收获成熟的作物' },
  { id: 'sickle', name: '镰刀', desc: '割除杂草与枯苗' },
  { id: 'axe', name: '斧头', desc: '砍树得木料（村子东边的树林）' },
  { id: 'rod', name: '鱼竿', desc: '在河边钓鱼（需要鱼饵）' },
];

export const TOOLS_BY_ID: ReadonlyMap<ToolId, ToolConfig> = new Map(TOOLS.map((t) => [t.id, t]));

/** 每件工具在工具条上的快捷键（1 起数），供界面提示与测试对齐 */
export function toolHotkey(id: ToolId): number {
  return TOOLS.findIndex((t) => t.id === id) + 1;
}

/**
 * 地块动作 → 需要的工具。
 * 枯萎（wither）永远由时间推进触发、不该由玩家发起，映射到镰刀只为查表完整。
 */
export function toolForAction(action: PlotAction): ToolId {
  switch (action) {
    case 'till':
      return 'hoe';
    case 'sow':
      return 'pouch';
    case 'water':
      return 'can';
    case 'harvest':
      return 'basket';
    case 'clear':
    case 'wither':
      return 'sickle';
  }
}

/** 钓鱼需要的工具（钓鱼不走地块状态机，单独给常量供场景层判定） */
export const FISHING_TOOL: ToolId = 'rod';
