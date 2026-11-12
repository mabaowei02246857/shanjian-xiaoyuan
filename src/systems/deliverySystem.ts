import type { EventBus } from '../bus';
import { ITEM_BY_ID } from '../data/items';
import type { ItemConfig } from '../data/items';
import type { EconomySystem } from './economySystem';
import type { InventorySystem } from './inventorySystem';
import type { TimeSystem } from './timeSystem';

/**
 * 门口出货箱（A6）。借鉴星露谷门口的出货箱：收成先放进箱里**不立即入账**，
 * 隔夜（换日）统一按牌价结算打钱。
 *
 * 与货郎「卖」的区别：货郎是当场点钱、当面成交；出货箱是夜里统一结账，
 * 玩家白天不必守着摊位，收完往里一放即可。两条路径复用同一套物品表牌价，
 * 不新建第二条定价或交易路径。
 *
 * 结算时机挂在 `time:changed`（与设施每日重置同一订阅口）：自动计时与手动
 * 「下一天」两条推进路径都会广播它，一处订阅覆盖两条。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */

/** 箱内一条待结算记录 */
export interface DeliveryEntry {
  itemId: string;
  qty: number;
  unitPrice: number;
  total: number;
}

/** 一次放入的结果，界面直接拿去显示 */
export type DepositResult =
  | { ok: true; itemId: string; qty: number }
  | { ok: false; reason: string };

export class DeliverySystem {
  /** 待结算的暂存：物品编号 → 份数。换日结算后清空 */
  private pending = new Map<string, number>();
  /** 这份暂存属于哪一天，用于换日检测与读档对齐 */
  private lastDay: number;

  constructor(
    private readonly bus: EventBus,
    private readonly time: TimeSystem,
    private readonly inventory: InventorySystem,
    private readonly economy: EconomySystem,
  ) {
    this.lastDay = time.currentDay;

    // 跨日即结算上一夜积存的物品。订阅 time:changed 而非交互时比对日期，
    // 与 FacilitySystem 的每日重置保持同一口径。
    bus.on('time:changed', (p) => {
      if (p.day !== this.lastDay) {
        this.lastDay = p.day;
        this.settle();
      }
    });
  }

  /** 可入箱口径与货郎可卖一致：收成或制造物资；种子 / 鱼饵不收 */
  private sellable(item: ItemConfig): boolean {
    return item.kind === 'produce' || item.kind === 'material';
  }

  /** 把一份（或几份）收成交付出货箱。校验全部通过后才动背包与暂存 */
  deposit(itemId: string, qty = 1): DepositResult {
    if (!Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: '数量必须是正整数' };
    }
    const item = ITEM_BY_ID.get(itemId);
    if (!item) return { ok: false, reason: `未知物品：${itemId}` };
    if (!this.sellable(item)) {
      return { ok: false, reason: `${item.name}不能放进出货箱` };
    }
    if (!this.inventory.has(itemId, qty)) {
      return { ok: false, reason: `${item.name}不够（现有 ${this.inventory.countOf(itemId)}）` };
    }

    const removed = this.inventory.remove(itemId, qty);
    if (!removed.ok) return { ok: false, reason: removed.reason };

    this.pending.set(itemId, (this.pending.get(itemId) ?? 0) + qty);
    this.bus.emit('delivery:deposited', { itemId, qty });
    return { ok: true, itemId, qty };
  }

  /** 箱内当前待结算清单（界面面板与结算播报用） */
  entries(): DeliveryEntry[] {
    return [...this.pending.entries()].map(([itemId, qty]) => {
      const unitPrice = ITEM_BY_ID.get(itemId)?.price ?? 0;
      return { itemId, qty, unitPrice, total: unitPrice * qty };
    });
  }

  /** 箱内待结算总份数 */
  pendingCount(): number {
    return [...this.pending.values()].reduce((n, c) => n + c, 0);
  }

  /** 箱内待结算按牌价预估的总额（未入账，仅供面板预览） */
  pendingTotal(): number {
    return this.entries().reduce((n, e) => n + e.total, 0);
  }

  /**
   * 隔夜结算：把暂存全部按牌价入账并清空箱子。
   * 空箱不广播、不入账。入账走 `economy.gain`（非交易性直接收入），
   * 物品已在箱内、不再经过背包与 sell 校验。
   */
  settle(): { entries: DeliveryEntry[]; total: number } {
    if (this.pending.size === 0) return { entries: [], total: 0 };

    const entries = this.entries();
    const total = entries.reduce((n, e) => n + e.total, 0);
    this.pending.clear();

    if (total > 0) this.economy.gain(total);
    this.bus.emit('delivery:settled', { entries, total, day: this.lastDay });
    return { entries, total };
  }

  /** 序列化暂存清单；换日结算后自然为空 */
  toJSON(): Record<string, number> {
    return Object.fromEntries(this.pending);
  }

  /** 读档：过滤未知物品、不可入箱种类与非正整数；读回后对齐到当天，避免立刻误结算 */
  load(data: Record<string, number> | undefined, today = this.time.currentDay): void {
    this.pending.clear();
    this.lastDay = today;
    if (!data) return;
    for (const [id, n] of Object.entries(data)) {
      const item = ITEM_BY_ID.get(id);
      if (item && this.sellable(item) && Number.isInteger(n) && n > 0) {
        this.pending.set(id, n);
      }
    }
  }

  /** 清档重开：箱子一并清空 */
  reset(day = this.time.currentDay): void {
    this.pending.clear();
    this.lastDay = day;
  }
}
