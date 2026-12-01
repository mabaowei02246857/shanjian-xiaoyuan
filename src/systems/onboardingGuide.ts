/**
 * 新手引导与目标追踪 —— 纯逻辑层（不依赖 Phaser，可在 Node 下单测）。
 *
 * ## 职责边界
 * 这里只回答两个问题：
 *   1. 新手阶段，玩家当前「下一步该做什么」；
 *   2. 农事循环跑通之后，终局（秋分丰收宴）还缺哪一项。
 *
 * 本模块不读时钟、不碰随机数、不直接操作界面；界面层（UIScene）把
 * 当前已达成的里程碑和终局判定结果传进来，取走一句给玩家看的指引文案。
 *
 * ## 里程碑
 * 里程碑按「该动作首次发生」置位，只在当前会话内存里维护，新开局 / 重开
 * 由调用方清空。它记录的是「引导走到哪一步了」，不是存档进度。
 */

/** 新手里程碑：按农事流程的先后顺序排列 */
export type Milestone =
  | 'leftHouse' // 首次走出房门到院子
  | 'tilled' // 首次锄地
  | 'planted' // 首次播种
  | 'watered' // 首次浇水
  | 'harvested' // 首次收获
  | 'upgradedTool'; // 首次打造任一农具升级（水壶 / 宽刃锄头 / 宽刃镰刀 / 锋利斧头）

/** 指引所处阶段：新手教学段 / 终局目标段 */
export type GuidePhase = 'newbie' | 'festival';

/** 给玩家看的一条当前指引 */
export interface GuideStep {
  phase: GuidePhase;
  /** 当前下一步指引文案，直接上屏 */
  text: string;
}

/** 终局判定的最小结构（与 festivalSystem.FestivalResult 结构对齐，避免反向依赖） */
export interface GuideFestival {
  won: boolean;
  requirements: Array<{ met: boolean; label: string; progress: string }>;
}

/**
 * 由已达成里程碑与终局判定，推出「当前下一步」指引。
 *
 * 新手段严格按 leftHouse → tilled → planted → watered → harvested 推进；
 * 收获之后转入终局目标段，逐项指向还没达成的丰收宴条件。
 */
export function currentGuide(
  milestones: ReadonlySet<Milestone>,
  festival: GuideFestival,
): GuideStep {
  if (!milestones.has('leftHouse')) {
    return { phase: 'newbie', text: '走出房门到院子（WASD 或方向键移动）' };
  }
  if (!milestones.has('tilled')) {
    return { phase: 'newbie', text: '切到锄头，在空地上锄松一块地' };
  }
  if (!milestones.has('planted')) {
    return { phase: 'newbie', text: '选一粒种子，点已锄松的土播种' };
  }
  if (!milestones.has('watered')) {
    return { phase: 'newbie', text: '给刚种下的作物浇水' };
  }
  if (!milestones.has('harvested')) {
    return { phase: 'newbie', text: '等作物成熟，成熟后收获' };
  }

  // 农事循环跑通 → 可选强化：还没打造过任何农具升级时，提示去制造面板改造农具；
  // 升级是可选增益（不影响丰收宴判定），造过任意一项后即转入终局目标段。
  if (!milestones.has('upgradedTool')) {
    return {
      phase: 'newbie',
      text: '可去制造面板升级农具：宽刃锄头、宽刃镰刀、锋利斧头更省力',
    };
  }

  // 农具升级过（或无需强化）→ 转向终局目标
  if (!festival.won) {
    const next = festival.requirements.find((r) => !r.met);
    if (next) {
      return { phase: 'festival', text: `下一步：${next.label}（${next.progress}）` };
    }
  }
  return { phase: 'festival', text: '丰收宴条件已就绪，等待秋分' };
}

/**
 * 某个里程碑首次达成时，给玩家的一句正向反馈（仅首次，由调用方判重后调用）。
 * 文案简短、肯定，并轻轻点出下一步，不喧宾夺主。
 */
export function firstActionReward(milestone: Milestone): string | null {
  switch (milestone) {
    case 'leftHouse':
      return '到了院子，先从锄地开始';
    case 'tilled':
      return '地锄好了，选一粒种子播下去';
    case 'planted':
      return '种子已入土，记得给它浇水';
    case 'watered':
      return '浇过水了，等它慢慢成熟';
    case 'harvested':
      return '第一茬收成到手，可以去货郎那儿卖掉换钱';
    case 'upgradedTool':
      return '农具升级好了，干活更顺手';
    default:
      return null;
  }
}
