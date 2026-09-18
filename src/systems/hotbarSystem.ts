import type { EventBus } from '../bus';
import { ITEM_BY_ID } from '../data/items';
import type { InventorySystem } from './inventorySystem';

/**
 * 工具栏选中态。
 *
 * 为什么单独成一个模块：播种时必须知道「玩家现在想种哪一种」，
 * 而做出选择的是 UIScene 里的工具栏，执行播种的是 FarmScene。
 * 若把这个选中态放在任一场景里，两个场景就得互相引用，破坏
 * 「层间只走事件总线」的约束。放进系统层、经总线广播，是最省事且不违规的做法。
 *
 * 本模块不依赖 Phaser，可在 Node 环境下导入与单测。
 */
export class HotbarSystem {
  private seed: string | null = null;

  constructor(private readonly bus: EventBus) {}

  /** 当前选中的种子物品编号；未选中为 null */
  get selectedSeedItemId(): string | null {
    return this.seed;
  }

  /**
   * 选中一个种子。传入非种子物品或 null 时的处理：
   * 非种子一律拒绝（返回 false），null 表示清空选择。
   */
  select(itemId: string | null): boolean {
    if (itemId !== null) {
      const item = ITEM_BY_ID.get(itemId);
      if (!item || item.kind !== 'seed') return false;
    }
    if (itemId === this.seed) return true;
    this.seed = itemId;
    this.bus.emit('selection:changed', { seedItemId: this.seed });
    return true;
  }

  /**
   * 校正选中态：若当前选中的种子已用完或不在背包里，
   * 自动切到背包中第一个还有存货的种子。
   *
   * 每次背包变化后调用。这样玩家播完最后一包种子时，
   * 选中态会自己落到下一个有货的种子上，不会出现「选着一个空种子点不动」的卡壳感。
   */
  ensureValid(inventory: InventorySystem): void {
    if (this.seed !== null && inventory.countOf(this.seed) > 0) return;
    const next = inventory.seeds().find((s) => s.count > 0)?.itemId ?? null;
    if (next !== this.seed) {
      this.seed = next;
      this.bus.emit('selection:changed', { seedItemId: this.seed });
    }
  }

  reset(): void {
    this.seed = null;
    this.bus.emit('selection:changed', { seedItemId: null });
  }
}
