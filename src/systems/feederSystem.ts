import type { EventBus } from '../bus';
import { isFeedItem } from '../data/animals';
import { MATERIAL_IDS } from '../data/items';

/**
 * 食槽系统（B3 阶段 2）：栏内共用的料槽，玩家把草料 / 精饲料放进槽里，
 * 还没喂的牲口自己过来取一份。
 *
 * 边界（与 AnimalSystem 同一套路）：本系统只记槽内存了几份料，**不碰背包与钱** ——
 * 放料时从背包扣减、取料后记投喂，都由 session 编排层完成；本模块不依赖 Phaser，
 * 可在 Node 下单测。
 *
 * 规则（原型口径 2026-11-22）：
 *  - 槽内草料与精饲料分开记份数；料隔夜保留，不随跨日清空；
 *  - 取料先消耗草料（便宜的基础口粮），草料空了再用精饲料；
 *  - 每份料只够喂一只牲口一次；当日重复投喂由 AnimalSystem 拒绝。
 */

/** 料槽可存的两种喂养物编号 → 槽内字段 */
const STOCK_KEYS = {
  [MATERIAL_IDS.hay]: 'hay',
  [MATERIAL_IDS.feed]: 'feed',
} as const;

type StockKey = keyof typeof STOCK_KEYS;

/** 槽内存量快照（界面与编排层取用） */
export interface FeederSnapshot {
  hay: number;
  feed: number;
  total: number;
}

export type FeederResult = { ok: true; hay: number; feed: number } | { ok: false; reason: string };

export class FeederSystem {
  private stock = { hay: 0, feed: 0 };

  constructor(private readonly bus: EventBus) {}

  /** 槽内某份料的现有份数 */
  countOf(itemId: string): number {
    const key = STOCK_KEYS[itemId as StockKey];
    return key ? this.stock[key] : 0;
  }

  /** 槽内现存总份数 */
  get total(): number {
    return this.stock.hay + this.stock.feed;
  }

  /** 快照（含合计） */
  snapshot(): FeederSnapshot {
    return { hay: this.stock.hay, feed: this.stock.feed, total: this.total };
  }

  /** 放一份（或几份）料进槽；只接收合法喂养物，份数必须是正整数 */
  add(itemId: string, qty = 1): FeederResult {
    if (!isFeedItem(itemId)) return { ok: false, reason: '这东西不能喂牲口' };
    if (!Number.isInteger(qty) || qty <= 0) return { ok: false, reason: '数量必须是正整数' };
    const key = STOCK_KEYS[itemId as StockKey];
    if (!key) return { ok: false, reason: '这东西不能喂牲口' };

    this.stock[key] += qty;
    this.bus.emit('feeder:changed', { hay: this.stock.hay, feed: this.stock.feed, total: this.total });
    return { ok: true, hay: this.stock.hay, feed: this.stock.feed };
  }

  /**
   * 下一份该取哪种料：先草料后精饲料；槽空返回 null。
   * 不在这里扣减 —— 编排层先拿这个编号去 AnimalSystem 投喂，成功后再 take，
   * 保证「投喂被拒」时槽里的料不会白白少掉。
   */
  nextFeedItem(): string | null {
    if (this.stock.hay > 0) return MATERIAL_IDS.hay;
    if (this.stock.feed > 0) return MATERIAL_IDS.feed;
    return null;
  }

  /** 从槽里取走一份料；编号不匹配或存量不足返回 false */
  take(itemId: string): boolean {
    const key = STOCK_KEYS[itemId as StockKey];
    if (!key || this.stock[key] <= 0) return false;
    this.stock[key] -= 1;
    this.bus.emit('feeder:changed', { hay: this.stock.hay, feed: this.stock.feed, total: this.total });
    return true;
  }

  /** 序列化；空槽不存字段由编排层判空 */
  toJSON(): { hay: number; feed: number } {
    return { ...this.stock };
  }

  /** 读档：逐条容错恢复份数；非法条目回落 0 */
  load(data: { hay?: number; feed?: number } | undefined): void {
    this.reset();
    if (!data || typeof data !== 'object') return;
    const clean = (n: unknown): number =>
      typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0;
    this.stock.hay = clean(data.hay);
    this.stock.feed = clean(data.feed);
  }

  /** 清槽（重开一局） */
  reset(): void {
    this.stock.hay = 0;
    this.stock.feed = 0;
  }
}
