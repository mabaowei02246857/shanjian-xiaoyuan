import type { EventBus } from '../bus';
import { ACHIEVEMENTS, type AchievementDef } from '../data/achievements';
import {
  collectionAllIds,
  collectionGroupOf,
  collectionTotalOf,
  type CollectionGroup,
} from '../data/items';

/** 单组收集进度 */
export interface GroupProgress {
  collected: number;
  total: number;
  done: boolean;
}

/** 一条成就的当前状态（供图鉴 / 成就面板读取） */
export interface AchievementStatus {
  id: string;
  label: string;
  done: boolean;
}

/** 存档片段：已收集物品 + 累计收入 */
export interface CollectionSave {
  collected?: string[];
  earned?: number;
}

const GROUPS: readonly CollectionGroup[] = ['crop', 'fish', 'forage', 'processed'];

/**
 * 图鉴与成就系统（A7）。
 *
 * 收集集合只增不减：卖出、消耗不影响图鉴。登记信号统一取 `inventory:changed`
 * 全量快照，把分组非 null 的物品并入集合。累计收入口径 B：监听 `money:changed`
 * 的正增量累加，开局启动资金不计入；支出（负增量）不计。
 *
 * 本系统只维护数据与判定、在首次达成时广播 `achievement:unlocked`；
 * 图鉴面板、成就 toast 归界面板块。
 */
export class CollectionSystem {
  private readonly collected = new Set<string>();
  private earnedTotal = 0;
  private readonly unlocked = new Set<string>();

  constructor(private readonly bus: EventBus) {
    bus.on('inventory:changed', (p) => this.observe(p.slots));
    bus.on('money:changed', (p) => {
      if (p.delta > 0) this.earnedTotal += p.delta;
      this.evaluate(true);
    });
  }

  /** 当前已收集物品 id（只读快照） */
  get collectedIds(): string[] {
    return [...this.collected];
  }

  /** 本局累计收入（文） */
  get earned(): number {
    return this.earnedTotal;
  }

  /** 各组收集进度 */
  progress(): Record<CollectionGroup, GroupProgress> {
    const out = {} as Record<CollectionGroup, GroupProgress>;
    for (const g of GROUPS) {
      const total = collectionTotalOf(g).length;
      const collected = collectionTotalOf(g).filter((id) => this.collected.has(id)).length;
      out[g] = { collected, total, done: total > 0 && collected === total };
    }
    return out;
  }

  /** 全部成就当前状态（按定义表顺序） */
  achievements(): AchievementStatus[] {
    return ACHIEVEMENTS.map((def) => ({
      id: def.id,
      label: def.label,
      done: this.isDone(def),
    }));
  }

  /** 存档片段 */
  toJSON(): CollectionSave {
    return { collected: [...this.collected], earned: this.earnedTotal };
  }

  /** 读档恢复；非法项容错过滤。恢复已达成的成就不重复弹 toast */
  load(data: CollectionSave | undefined): void {
    this.collected.clear();
    this.earnedTotal = 0;
    this.unlocked.clear();
    if (data && Array.isArray(data.collected)) {
      for (const id of data.collected) {
        if (typeof id === 'string' && collectionGroupOf(id) !== null) this.collected.add(id);
      }
    }
    if (typeof data?.earned === 'number' && Number.isFinite(data.earned) && data.earned >= 0) {
      this.earnedTotal = Math.floor(data.earned);
    }
    this.evaluate(false);
  }

  /** 新开局 / 切时空：清空收集与累计收入 */
  clear(): void {
    this.collected.clear();
    this.earnedTotal = 0;
    this.unlocked.clear();
  }

  // ---- 内部 ----

  private observe(slots: ReadonlyArray<{ itemId: string; count: number }>): void {
    let changed = false;
    for (const slot of slots) {
      if (collectionGroupOf(slot.itemId) !== null && !this.collected.has(slot.itemId)) {
        this.collected.add(slot.itemId);
        changed = true;
      }
    }
    if (changed) this.evaluate(true);
  }

  private isDone(def: AchievementDef): boolean {
    if (def.kind === 'earned') {
      return this.earnedTotal >= (def.earnedRequired ?? 0);
    }
    if (def.groupAll) {
      const target = def.group ? collectionTotalOf(def.group) : collectionAllIds();
      return target.every((id) => this.collected.has(id));
    }
    if (def.group) {
      return collectionTotalOf(def.group).some((id) => this.collected.has(id));
    }
    return false;
  }

  private evaluate(announce: boolean): void {
    for (const def of ACHIEVEMENTS) {
      if (this.isDone(def) && !this.unlocked.has(def.id)) {
        this.unlocked.add(def.id);
        if (announce) {
          this.bus.emit('achievement:unlocked', { achievementId: def.id, label: def.label });
        }
      }
    }
  }
}
