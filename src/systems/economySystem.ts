import type { EventBus } from '../bus';
import { INITIAL_MONEY } from '../config';
import { ITEM_BY_ID } from '../data/items';
import type { ItemConfig } from '../data/items';
import type { InventorySystem } from './inventorySystem';

/**
 * 经济系统 —— 流程表任务 2.2 六模块之一、任务 2.7 的事务实现。
 *
 * 完成标准：「出售后货币数值正确累加，种子成本正确扣除」。
 * 为此把买卖做成**原子事务**：先做完所有校验，再改任何状态。
 * 这样不会出现「钱扣了但种子没进背包」或「作物卖掉了但钱没到账」的中间态 ——
 * 这类 bug 在测试里极难复现，但一旦出现就是数据不可信，必须从结构上排除。
 *
 * 本模块不依赖 Phaser，可在 Node 环境下导入与单测。
 */

/** 一笔交易的结果 */
export type TradeResult =
  | { ok: true; item: ItemConfig; qty: number; total: number; money: number }
  | { ok: false; reason: string };

export class EconomySystem {
  private balance: number;

  constructor(
    private readonly bus: EventBus,
    private readonly inventory: InventorySystem,
    initialMoney: number = INITIAL_MONEY,
  ) {
    this.balance = initialMoney;
    this.emitChanged(0);
  }

  /** 当前持有货币（文） */
  get money(): number {
    return this.balance;
  }

  /** 能否买入：只看种子 */
  canBuy(itemId: string, qty = 1): TradeResult {
    const check = this.validate('seed', itemId, qty, '买');
    if (!check.ok) return check;
    const total = check.item.price * qty;
    if (this.balance < total) {
      return { ok: false, reason: `钱不够（需要 ${total} 文，只有 ${this.balance} 文）` };
    }
    return { ok: true, item: check.item, qty, total, money: this.balance };
  }

  /** 能否卖出：收成与制造物资都收（货郎的「卖」一列） */
  canSell(itemId: string, qty = 1): TradeResult {
    // 收成，或制造物资（纤维/石料/木料）都可卖。
    // 物资是清理杂物的产物（2026-10-01 起不再直接给钱），想换钱就拿到货郎这儿卖
    const check = this.validate('produce', itemId, qty, '卖');
    const item = check.ok
      ? check.item
      : this.validate('material', itemId, qty, '卖').ok
        ? (this.validate('material', itemId, qty, '卖') as { ok: true; item: ItemConfig }).item
        : null;
    if (!item) return { ok: false, reason: check.ok ? '' : check.reason };
    if (!this.inventory.has(itemId, qty)) {
      return {
        ok: false,
        reason: `${item.name}不够（现有 ${this.inventory.countOf(itemId)}，需要 ${qty}）`,
      };
    }
    return { ok: true, item, qty, total: item.price * qty, money: this.balance };
  }

  /** 买入种子：扣钱 → 入背包。任一环节不通过则整体不生效 */
  buy(itemId: string, qty = 1): TradeResult {
    const check = this.canBuy(itemId, qty);
    if (!check.ok) return check;

    // 先入背包：若背包满，此处失败，余额尚未变动
    const added = this.inventory.add(itemId, qty);
    if (!added.ok) return { ok: false, reason: added.reason };

    this.balance -= check.total;
    this.emitChanged(-check.total);
    this.bus.emit('trade:bought', {
      itemId,
      qty,
      unitPrice: check.item.price,
      total: check.total,
      money: this.balance,
    });
    return { ok: true, item: check.item, qty, total: check.total, money: this.balance };
  }

  /** 卖收成：出背包 → 加钱。任一环节不通过则整体不生效 */
  sell(itemId: string, qty = 1): TradeResult {
    const check = this.canSell(itemId, qty);
    if (!check.ok) return check;

    // 先出背包：若数量不足，此处失败，余额尚未变动
    const removed = this.inventory.remove(itemId, qty);
    if (!removed.ok) return { ok: false, reason: removed.reason };

    this.balance += check.total;
    this.emitChanged(check.total);
    this.bus.emit('trade:sold', {
      itemId,
      qty,
      unitPrice: check.item.price,
      total: check.total,
      money: this.balance,
    });
    return { ok: true, item: check.item, qty, total: check.total, money: this.balance };
  }

  /**
   * 直接收入一笔钱（清除杂物等非交易性收入）。
   * 与 sell 的区别：不经过背包、不校验物品 —— 杂物清除的奖励没有对应的物品实体，
   * 是「捡到即得」的即时小反馈。
   */
  gain(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.balance += amount;
    this.emitChanged(amount);
  }

  /**
   * 直接支付一笔钱（请邻居修水车这类服务性支出）。
   * 与 buy 的区别：没有对应的物品实体入包。调用方自行保证余额充足 ——
   * 余额不足时支出不生效并返回 false，让调用方给出提示。
   */
  spend(amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    if (this.balance < amount) return false;
    this.balance -= amount;
    this.emitChanged(-amount);
    return true;
  }

  /** 开局给一笔启动资金（重开一局时使用） */
  reset(initialMoney: number = INITIAL_MONEY): void {
    this.balance = initialMoney;
    this.emitChanged(0);
  }

  toJSON(): { money: number } {
    return { money: this.balance };
  }

  /** 反序列化。非法数值直接退回初始资金，不让脏存档把经济打穿 */
  load(data: { money?: number } | undefined): void {
    const money = data?.money;
    this.balance = typeof money === 'number' && Number.isFinite(money) && money >= 0 ? money : INITIAL_MONEY;
    this.emitChanged(0);
  }

  // -------------------------------------------------------------------------

  private validate(
    expectedKind: ItemConfig['kind'],
    itemId: string,
    qty: number,
    verb: string,
  ): { ok: true; item: ItemConfig } | { ok: false; reason: string } {
    if (!Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: '数量必须是正整数' };
    }
    const item = ITEM_BY_ID.get(itemId);
    if (!item) return { ok: false, reason: `未知物品：${itemId}` };
    if (item.kind !== expectedKind) {
      return {
        ok: false,
        reason: expectedKind === 'seed' ? `${item.name}不是种子，不能${verb}` : `${item.name}不是收成，不能${verb}`,
      };
    }
    return { ok: true, item };
  }

  private emitChanged(delta: number): void {
    this.bus.emit('money:changed', { money: this.balance, delta });
  }
}
