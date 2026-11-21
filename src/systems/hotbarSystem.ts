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
  private fertilizer: string | null = null;

  constructor(private readonly bus: EventBus) {}

  /** 当前选中的种子物品编号；未选中为 null */
  get selectedSeedItemId(): string | null {
    return this.seed;
  }

  /** 当前选中的肥料物品编号；未选中为 null */
  get selectedFertilizerItemId(): string | null {
    return this.fertilizer;
  }

  /**
   * 选中一个种子。传入非种子物品或 null 时的处理：
   * 非种子一律拒绝（返回 false），null 表示清空选择。
   * 选种子会清掉肥料选择 —— 待播与待施肥互斥。
   */
  select(itemId: string | null): boolean {
    if (itemId !== null) {
      const item = ITEM_BY_ID.get(itemId);
      if (!item || item.kind !== 'seed') return false;
    }
    if (itemId === this.seed) return true;
    this.seed = itemId;
    this.fertilizer = null;
    this.emitChanged();
    return true;
  }

  /**
   * 选中一包肥料用于施肥。非肥料一律拒绝；选肥料会清掉待播种子。
   */
  selectFertilizer(itemId: string | null): boolean {
    if (itemId !== null) {
      const item = ITEM_BY_ID.get(itemId);
      if (!item || item.kind !== 'fertilizer') return false;
    }
    if (itemId === this.fertilizer) return true;
    this.fertilizer = itemId;
    this.seed = null;
    this.emitChanged();
    return true;
  }

  /**
   * 校正选中态：若当前选中的种子/肥料已用完或不在背包里，
   * 自动落到下一个有货的同类物品。
   *
   * 每次背包变化后调用。这样玩家播完最后一包种子（或施完最后一包肥）时，
   * 选中态会自己落到下一个有货的同类上，不会出现「选着一个空物品点不动」的卡壳感。
   */
  ensureValid(inventory: InventorySystem): void {
    // 种子：未选中或已用完时，落到背包里第一个有货的种子（开局自动带上一包）。
    if (this.seed === null || inventory.countOf(this.seed) <= 0) {
      this.seed = inventory.seeds().find((s) => s.count > 0)?.itemId ?? null;
    }
    // 肥料：仅在已选中且用完时校正；没有待施肥物品时保持 null，不自动占用选中态。
    if (this.fertilizer !== null && inventory.countOf(this.fertilizer) <= 0) {
      this.fertilizer = inventory
        .entries()
        .find((s) => ITEM_BY_ID.get(s.itemId)?.kind === 'fertilizer' && s.count > 0)?.itemId ?? null;
    }
    this.emitChanged();
  }

  reset(): void {
    this.seed = null;
    this.fertilizer = null;
    this.emitChanged();
  }

  private emitChanged(): void {
    this.bus.emit('selection:changed', { seedItemId: this.seed, fertilizerItemId: this.fertilizer });
  }
}
