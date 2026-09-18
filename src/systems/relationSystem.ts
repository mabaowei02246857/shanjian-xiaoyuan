import type { EventBus } from '../bus';
import { MAX_RELATION_LEVEL, NPCS, RELATION_THRESHOLDS, REQUIRED_FINAL_LEVEL, requireNpc } from '../data/npcs';

/**
 * 关系系统 —— 流程表任务 2.2 六模块之一（对应任务 4.2「好感五级与解锁内容」）。
 *
 * 关键设计：本模块**对外只暴露阶段，不暴露点数**。
 *
 * 《游戏设定》诊断星露谷的问题时指出：把好感做成可见的连续点数，
 * 会把「和人相处」退化成「刷数值」，玩家会为了涨点而做自己并不想做的互动。
 * 因此这里的实现是：点数只在内部累积，作为**阶段推进的阈值判据**，
 * 对界面、对话与存档之外的一切调用方都只提供 `stageOf()` 与 `stageNameOf()`。
 * 玩家感受到的是「陈伯开始愿意多聊两句了」，而不是「好感 +5」。
 *
 * 本模块不依赖 Phaser，可在 Node 环境下导入与单测。
 */

/** 一次互动的结果 */
export interface RelationGainResult {
  npcId: string;
  /** 互动前的阶段 */
  from: number;
  /** 互动后的阶段 */
  to: number;
  /** 本次互动是否发生了升阶 */
  leveledUp: boolean;
  /** 当前阶段名 */
  stageName: string;
}

/** 由累计点数推算阶段序号 */
export function levelForPoints(points: number): number {
  let level = 0;
  for (let i = 0; i < RELATION_THRESHOLDS.length; i += 1) {
    if (points >= RELATION_THRESHOLDS[i]) level = i;
    else break;
  }
  return Math.min(level, MAX_RELATION_LEVEL);
}

export class RelationSystem {
  /** 内部累计点数。刻意不提供公开的 getter，防止界面层绕过阶段制直接显示点数 */
  private readonly points = new Map<string, number>();

  constructor(private readonly bus: EventBus) {
    for (const npc of NPCS) this.points.set(npc.id, 0);
    this.emitAllChanged();
  }

  /** 某角色当前所处阶段（0 至 5） */
  stageOf(npcId: string): number {
    // 校验角色存在，与 gain / stageNameOf 保持一致：
    // 拼错编号应当立刻暴露，而不是悄悄返回 0 让调用方以为「关系很生疏」
    requireNpc(npcId);
    return levelForPoints(this.points.get(npcId) ?? 0);
  }

  /** 某角色当前阶段名，供对话与图鉴展示 */
  stageNameOf(npcId: string): string {
    const npc = requireNpc(npcId);
    return npc.stages[this.stageOf(npcId)].name;
  }

  /** 某角色在当前阶段解锁的对话与功能 */
  unlockOf(npcId: string): string {
    const npc = requireNpc(npcId);
    return npc.stages[this.stageOf(npcId)].unlock;
  }

  /**
   * 记录一次互动。
   * 之所以返回完整的前后阶段，是为了让调用方能直接出「升阶」反馈，
   * 而不必自己保存上一次的阶段再比对。
   */
  gain(npcId: string, points: number): RelationGainResult {
    const npc = requireNpc(npcId);
    if (!Number.isFinite(points) || points === 0) {
      const level = this.stageOf(npcId);
      return { npcId, from: level, to: level, leveledUp: false, stageName: npc.stages[level].name };
    }

    const from = this.stageOf(npcId);
    const next = Math.max(0, (this.points.get(npcId) ?? 0) + points);
    this.points.set(npcId, next);

    const to = this.stageOf(npcId);
    const leveledUp = to > from;

    // 只在跨阶段时广播：阶段内的点数变动玩家看不到，广播只会污染埋点数据
    if (leveledUp || to < from) {
      this.bus.emit('relation:stageChanged', {
        npcId,
        from,
        to,
        stageName: npc.stages[to].name,
      });
    }

    return { npcId, from, to, leveledUp, stageName: npc.stages[to].name };
  }

  /** 三人是否全部达到终局要求的阶段（立项文档：三人好感 ≥ 3 级） */
  meetsFinalCondition(): boolean {
    return NPCS.every((npc) => this.stageOf(npc.id) >= REQUIRED_FINAL_LEVEL);
  }

  /** 各角色阶段快照，供界面与存档使用 */
  snapshot(): Array<{ npcId: string; name: string; stage: number; stageName: string }> {
    return NPCS.map((npc) => ({
      npcId: npc.id,
      name: npc.name,
      stage: this.stageOf(npc.id),
      stageName: this.stageNameOf(npc.id),
    }));
  }

  /**
   * 序列化。
   * 存的是**点数**而非阶段 —— 阶段是点数的函数，存阶段会在调整阈值时
   * 让老存档的进度含义错乱；存点数则每次读档按新阈值重新解释，语义稳定。
   */
  toJSON(): Record<string, number> {
    return Object.fromEntries(this.points);
  }

  /** 反序列化。未知角色忽略、非法数值归零，避免脏存档让对话系统读到越界阶段 */
  load(data: Record<string, number> | undefined): void {
    for (const npc of NPCS) {
      const raw = data?.[npc.id];
      this.points.set(npc.id, typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0);
    }
    this.emitAllChanged();
  }

  /** 重开一局 */
  reset(): void {
    for (const npc of NPCS) this.points.set(npc.id, 0);
    this.emitAllChanged();
  }

  private emitAllChanged(): void {
    for (const npc of NPCS) {
      this.bus.emit('relation:stageChanged', {
        npcId: npc.id,
        from: 0,
        to: this.stageOf(npc.id),
        stageName: this.stageNameOf(npc.id),
      });
    }
  }
}
