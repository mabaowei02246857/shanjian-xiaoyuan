import type { EventBus } from '../bus';
import { requireNpc } from '../data/npcs';

/**
 * NPC 记忆系统（v2 改造 N12 NpcMemory）。
 *
 * 为每位 NPC 保留最近几条互动记忆（行为 / 送礼 / 委托 / 共同事件），
 * 供后续对话回声、人物簿读取。超出上限裁剪最旧条目，避免记忆无限增长。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */

/** 记忆条目类别 */
export type MemoryKind = 'behavior' | 'gift' | 'quest' | 'event';

/** 合法类别白名单（读档容错用） */
const MEMORY_KINDS: readonly MemoryKind[] = ['behavior', 'gift', 'quest', 'event'];

/** 一条记忆 */
export interface MemoryEntry {
  kind: MemoryKind;
  /** 关联引用（如物品 id / 委托 id），可缺省 */
  ref?: string;
  /** 记录当天 */
  day: number;
  /** 记忆摘要文案 */
  text: string;
}

/** 存档片段里的一条记忆（kind 放宽为字符串，读档按白名单校验收窄） */
export interface MemorySaveEntry {
  kind: string;
  ref?: string;
  day: number;
  text: string;
}

/** 存档片段：npcId → 记忆条目列表 */
export type NpcMemorySave = Record<string, MemorySaveEntry[]>;

/** 每位 NPC 保留的最近记忆条数上限 */
export const MEMORY_LIMIT = 3;

export class NpcMemorySystem {
  private readonly memories = new Map<string, MemoryEntry[]>();

  constructor(private readonly bus: EventBus) {}

  /** 某 NPC 的记忆列表（只读快照，按时间先后） */
  memoriesOf(npcId: string): MemoryEntry[] {
    return [...(this.memories.get(npcId) ?? [])];
  }

  /**
   * 记录一条记忆，超出上限裁掉最旧的。
   * @returns 裁剪后的完整记忆列表（调用方可直接做反馈）
   */
  record(npcId: string, entry: { kind: MemoryKind; ref?: string; day: number; text: string }): MemoryEntry[] {
    requireNpc(npcId);
    const list = this.memories.get(npcId) ?? [];
    const next: MemoryEntry[] = [
      ...list,
      { kind: entry.kind, ref: entry.ref, day: entry.day, text: entry.text },
    ];
    const trimmed = next.slice(-MEMORY_LIMIT);
    this.memories.set(npcId, trimmed);
    this.bus.emit('npc:memoryAdded', { npcId, kind: entry.kind, text: entry.text });
    return this.memoriesOf(npcId);
  }

  /** 序列化记忆片段 */
  toJSON(): NpcMemorySave {
    const out: NpcMemorySave = {};
    for (const [npcId, list] of this.memories) {
      out[npcId] = list.map((e) => ({ ...e }));
    }
    return out;
  }

  /** 读档恢复；非法条目丢弃，类别不在白名单 / 文案非字符串 / 日期非法的条目跳过 */
  load(data: NpcMemorySave | undefined): void {
    this.memories.clear();
    if (!data || typeof data !== 'object') return;
    for (const [npcId, rawList] of Object.entries(data)) {
      if (!Array.isArray(rawList)) continue;
      const entries: MemoryEntry[] = [];
      for (const e of rawList) {
        if (!e || typeof e !== 'object') continue;
        if (!MEMORY_KINDS.includes(e.kind as MemoryKind)) continue;
        if (typeof e.text !== 'string' || e.text.length === 0) continue;
        if (typeof e.day !== 'number' || !Number.isFinite(e.day)) continue;
        entries.push({
          kind: e.kind as MemoryKind,
          ref: typeof e.ref === 'string' ? e.ref : undefined,
          day: Math.floor(e.day),
          text: e.text,
        });
      }
      if (entries.length > 0) this.memories.set(npcId, entries.slice(-MEMORY_LIMIT));
    }
  }

  /** 新开局：清空全部记忆 */
  reset(): void {
    this.memories.clear();
  }
}
