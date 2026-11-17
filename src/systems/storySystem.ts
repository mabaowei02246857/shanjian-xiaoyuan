import type { EventBus } from '../bus';
import { FIRST_ACT_ID, actById } from '../data/story';

/**
 * 剧情状态系统（v2 改造 N12 StoryState）。
 *
 * 持有当前篇章、已完成的剧情节点、已触发的一次性事件三类持久状态。
 * 本模块只维护数据与幂等判定，不依赖 Phaser，可在 Node 下单测；
 * 对话演出、篇章解锁条件等表现与编排归后续场景层。
 *
 * 幂等约定：节点完成 / 事件触发重复调用返回 false，不重复登记、不重复广播，
 * 保证读档恢复的已触发事件不会在重读时重播。
 */

/** 存档片段：篇章 + 已完成节点 + 已触发一次性事件 */
export interface StorySave {
  act?: string;
  nodes?: string[];
  events?: string[];
}

export class StorySystem {
  private act: string = FIRST_ACT_ID;
  private readonly nodes = new Set<string>();
  private readonly events = new Set<string>();

  constructor(private readonly bus: EventBus) {}

  /** 当前篇章 id */
  currentAct(): string {
    return this.act;
  }

  /** 是否已完成某剧情节点 */
  hasNode(nodeId: string): boolean {
    return this.nodes.has(nodeId);
  }

  /** 是否已触发某一次性事件 */
  hasEvent(eventId: string): boolean {
    return this.events.has(eventId);
  }

  /** 已完成节点 id 列表（只读快照） */
  completedNodes(): string[] {
    return [...this.nodes];
  }

  /** 已触发事件 id 列表（只读快照） */
  triggeredEvents(): string[] {
    return [...this.events];
  }

  /**
   * 推进到指定篇章。非法篇章编号忽略；同一篇章重复设置不变化。
   * @returns 是否真的发生了篇章切换
   */
  setAct(actId: string): boolean {
    if (!actById(actId)) return false;
    if (this.act === actId) return false;
    const from = this.act;
    this.act = actId;
    this.bus.emit('story:actChanged', { from, to: actId });
    return true;
  }

  /** 完成一个剧情节点；幂等，已完成返回 false */
  completeNode(nodeId: string): boolean {
    if (this.nodes.has(nodeId)) return false;
    this.nodes.add(nodeId);
    return true;
  }

  /**
   * 触发一次性事件；幂等，已触发返回 false 且不重复广播。
   * @param day 触发当天（存档与回放定位用）
   */
  triggerEvent(eventId: string, day: number): boolean {
    if (this.events.has(eventId)) return false;
    this.events.add(eventId);
    this.bus.emit('story:eventTriggered', { eventId, day });
    return true;
  }

  /** 序列化剧情片段 */
  toJSON(): StorySave {
    return { act: this.act, nodes: [...this.nodes], events: [...this.events] };
  }

  /** 读档恢复；非法篇章回退首幕，列表项逐项过滤为字符串 */
  load(data: StorySave | undefined): void {
    this.nodes.clear();
    this.events.clear();
    this.act = FIRST_ACT_ID;
    if (!data || typeof data !== 'object') return;
    if (typeof data.act === 'string' && actById(data.act)) this.act = data.act;
    if (Array.isArray(data.nodes)) {
      for (const id of data.nodes) if (typeof id === 'string') this.nodes.add(id);
    }
    if (Array.isArray(data.events)) {
      for (const id of data.events) if (typeof id === 'string') this.events.add(id);
    }
  }

  /** 新开局：回到首幕，清空节点与事件 */
  reset(): void {
    this.act = FIRST_ACT_ID;
    this.nodes.clear();
    this.events.clear();
  }
}
