import type { EventBus } from '../bus';
import { ITEM_BY_ID } from '../data/items';
import type { ItemConfig } from '../data/items';

/**
 * 背包系统 —— 流程表任务 2.2 六模块之一、任务 2.6 的界面数据来源。
 *
 * 设计取舍：把「背包」直接等同于底部工具栏的若干格，而不是另做一套
 * 「工具栏 = 快捷栏 + 背包 = 仓库」的双层结构。理由是《游戏设定》要求
 * 操作尽量直觉化、少一层界面切换；八格上限对 12 种作物 × 2 类物品
 * 构成一个真实但温和的取舍压力，玩家需要决定这一茬屯什么。
 *
 * 本模块不依赖 Phaser，可在 Node 环境下导入与单测。
 */

/** 背包格数（等于工具栏格数，见上文设计取舍） */
export const INVENTORY_SLOTS = 8;

/** 一个木箱带来的额外格数（需求 13：制造木箱可扩容） */
export const CRATE_SLOTS = 8;

/** 单格堆叠上限 */
export const STACK_LIMIT = 99;

export interface InventorySlot {
  itemId: string;
  count: number;
}

/** 背包操作结果。失败时给出可直接展示给玩家的原因 */
export type InventoryResult =
  | { ok: true; item: ItemConfig; count: number }
  | { ok: false; reason: string };

/**
 * 背包：物品编号 → 数量。
 *
 * 用 Map 而非普通对象，是为了保住**插入顺序** —— 工具栏按获得顺序排列，
 * 比按编号排序更符合玩家「刚拿到的东西在顺手的位置」的预期。
 */
export class InventorySystem {
  private readonly counts = new Map<string, number>();

  constructor(private readonly bus: EventBus) {}

  /** 当前占用的格数 */
  /** 额外格数（木箱扩容）；容量 = 基础格 + 额外格 */
  private bonusSlots = 0;

  /** 当前容量（基础 8 格 + 木箱扩容） */
  get capacity(): number {
    return INVENTORY_SLOTS + this.bonusSlots;
  }

  /** 已用的额外格数（供存档读写） */
  get bonusSlotsUsed(): number {
    return this.bonusSlots;
  }

  /** 读档：恢复扩容格数 */
  restoreBonus(slots: number): void {
    this.bonusSlots = Number.isFinite(slots) && slots > 0 ? slots : 0;
  }

  /** 扩容（制造木箱后调用）。返回新的容量 */
  expand(extra = CRATE_SLOTS): number {
    this.bonusSlots += extra;
    this.bus.emit('inventory:changed', { slots: this.entries().map((e) => ({ ...e })) });
    return this.capacity;
  }

  get usedSlots(): number {
    return this.counts.size;
  }

  /** 某物品的数量 */
  countOf(itemId: string): number {
    return this.counts.get(itemId) ?? 0;
  }

  /** 是否至少持有 n 件 */
  has(itemId: string, n = 1): boolean {
    return this.countOf(itemId) >= n;
  }

  /** 全部格子的快照，按获得顺序 */
  entries(): InventorySlot[] {
    return [...this.counts.entries()].map(([itemId, count]) => ({ itemId, count }));
  }

  /** 仅种子类，按获得顺序 —— 播种选择器与工具栏使用 */
  seeds(): InventorySlot[] {
    return this.filterByKind('seed');
  }

  /** 仅收成类，按获得顺序 —— 货郎摊位的出售清单使用 */
  produces(): InventorySlot[] {
    return this.filterByKind('produce');
  }

  /** 仅制造物资类（纤维/石料/木料）—— 清理杂物的产物，可卖可做 */
  materials(): InventorySlot[] {
    return this.filterByKind('material');
  }

  /** 某作物的收成总件数。秋分丰收宴「交付 30 份作物」的判据 */
  produceTotalOf(cropId: string): number {
    return this.filterByKind('produce')
      .filter((s) => ITEM_BY_ID.get(s.itemId)?.cropId === cropId)
      .reduce((n, s) => n + s.count, 0);
  }

  /** 全部收成的总件数 */
  produceTotal(): number {
    return this.produces().reduce((n, s) => n + s.count, 0);
  }

  /**
   * 加入物品。
   * 先校验再改状态，保证操作是原子的：不会出现「扣了钱没拿到东西」这类中间态。
   */
  add(itemId: string, n = 1): InventoryResult {
    if (!Number.isInteger(n) || n <= 0) {
      return { ok: false, reason: '数量必须是正整数' };
    }
    const item = ITEM_BY_ID.get(itemId);
    if (!item) return { ok: false, reason: `未知物品：${itemId}` };

    const current = this.countOf(itemId);
    if (current === 0 && this.usedSlots >= this.capacity) {
      return { ok: false, reason: `背包满了（${this.capacity} 格）—— 去货郎那儿卖点东西吧` };
    }
    if (current + n > STACK_LIMIT) {
      return { ok: false, reason: `${item.name}最多堆叠 ${STACK_LIMIT} 份` };
    }

    const next = current + n;
    this.counts.set(itemId, next);
    this.emitChanged();
    return { ok: true, item, count: next };
  }

  /** 取出物品。数量不足时拒绝，不做部分取出 */
  remove(itemId: string, n = 1): InventoryResult {
    if (!Number.isInteger(n) || n <= 0) {
      return { ok: false, reason: '数量必须是正整数' };
    }
    const item = ITEM_BY_ID.get(itemId);
    if (!item) return { ok: false, reason: `未知物品：${itemId}` };

    const current = this.countOf(itemId);
    if (current < n) {
      return { ok: false, reason: `${item.name}不够（现有 ${current}，需要 ${n}）` };
    }

    const next = current - n;
    if (next === 0) this.counts.delete(itemId);
    else this.counts.set(itemId, next);
    this.emitChanged();
    return { ok: true, item, count: next };
  }

  /** 清空背包 */
  clear(): void {
    this.counts.clear();
    this.emitChanged();
  }

  /** 序列化：普通对象，可安全写入存档 */
  toJSON(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }

  /**
   * 反序列化。
   * 逐条校验而不是整体信任 —— 存档可能来自旧版本或被人为改动，
   * 遇到不认识的物品直接跳过，避免一份脏存档让游戏起不来。
   */
  load(data: Record<string, number> | undefined): void {
    this.counts.clear();
    if (!data) {
      this.emitChanged();
      return;
    }
    for (const [itemId, count] of Object.entries(data)) {
      if (!ITEM_BY_ID.has(itemId)) continue;
      if (!Number.isInteger(count) || count <= 0) continue;
      this.counts.set(itemId, Math.min(count, STACK_LIMIT));
    }
    this.emitChanged();
  }

  // -------------------------------------------------------------------------

  private filterByKind(kind: ItemConfig['kind']): InventorySlot[] {
    return this.entries().filter((s) => ITEM_BY_ID.get(s.itemId)?.kind === kind);
  }

  /** 背包变化只通过事件广播，界面层订阅后自行重绘（约束一） */
  private emitChanged(): void {
    this.bus.emit('inventory:changed', { slots: this.entries() });
  }
}
