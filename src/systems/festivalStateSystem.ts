import type { EventBus } from '../bus';

/**
 * 节气活动 / 宴席状态系统（v2 改造 N12 FestivalState）。
 *
 * 注意与现有 `festivalSystem.ts` 的分工：后者是终局三条件的**纯判定函数**，
 * 本模块是随局持久的**状态**——已完成的节气活动、被邀请的村民、宴席提交的
 * 菜品与最终结果。两者不混在一处。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */

/** 存档片段：完成活动 + 邀请村民 + 提交菜品 + 最终结果 */
export interface FestivalStateSave {
  events?: string[];
  invited?: string[];
  dishes?: Record<string, number>;
  result?: string;
}

export class FestivalStateSystem {
  private readonly events = new Set<string>();
  private readonly invited = new Set<string>();
  private readonly dishes = new Map<string, number>();
  private result: string | null = null;

  constructor(private readonly bus: EventBus) {}

  /** 已完成的节气活动 id 列表（只读快照） */
  completedEvents(): string[] {
    return [...this.events];
  }

  /** 已被邀请的村民 id 列表（只读快照） */
  invitedNpcs(): string[] {
    return [...this.invited];
  }

  /** 已提交菜品及其份数（只读快照） */
  submittedDishes(): Record<string, number> {
    return Object.fromEntries(this.dishes);
  }

  /** 宴席最终结果；未结算为 null */
  currentResult(): string | null {
    return this.result;
  }

  /** 标记一个节气活动已完成；幂等，重复登记返回 false */
  markEvent(eventId: string): boolean {
    if (this.events.has(eventId)) return false;
    this.events.add(eventId);
    return true;
  }

  /** 邀请一位村民入席；幂等，重复邀请返回 false */
  invite(npcId: string): boolean {
    if (this.invited.has(npcId)) return false;
    this.invited.add(npcId);
    this.bus.emit('festival:invited', { npcId });
    return true;
  }

  /** 提交一份宴席菜品；非正整数份忽略 */
  submitDish(itemId: string, qty: number): void {
    const q = Math.floor(qty);
    if (q <= 0) return;
    this.dishes.set(itemId, (this.dishes.get(itemId) ?? 0) + q);
    this.bus.emit('festival:dishSubmitted', { itemId, qty: q });
  }

  /** 记录宴席最终结果（结算后调用） */
  setResult(result: string): void {
    this.result = result;
    this.bus.emit('festival:result', { result });
  }

  /** 序列化宴席状态片段 */
  toJSON(): FestivalStateSave {
    return {
      events: [...this.events],
      invited: [...this.invited],
      dishes: Object.fromEntries(this.dishes),
      result: this.result ?? undefined,
    };
  }

  /** 读档恢复；列表项过滤为字符串，菜品份数只保留正整数，结果必须为字符串 */
  load(data: FestivalStateSave | undefined): void {
    this.events.clear();
    this.invited.clear();
    this.dishes.clear();
    this.result = null;
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.events)) {
      for (const id of data.events) if (typeof id === 'string') this.events.add(id);
    }
    if (Array.isArray(data.invited)) {
      for (const id of data.invited) if (typeof id === 'string') this.invited.add(id);
    }
    if (data.dishes && typeof data.dishes === 'object') {
      for (const [id, n] of Object.entries(data.dishes)) {
        if (typeof n === 'number' && Number.isInteger(n) && n > 0) this.dishes.set(id, n);
      }
    }
    if (typeof data.result === 'string') this.result = data.result;
  }

  /** 新开局：清空活动、邀请、菜品与结果 */
  reset(): void {
    this.events.clear();
    this.invited.clear();
    this.dishes.clear();
    this.result = null;
  }
}
