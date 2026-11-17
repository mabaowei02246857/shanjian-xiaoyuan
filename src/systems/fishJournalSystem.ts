import type { EventBus } from '../bus';

/**
 * 鱼图鉴系统（v2 改造 N12 FishJournal）。
 *
 * 记录已发现的鱼种与每种鱼的最佳尺寸。图鉴集合只增不减：放走 / 消耗不影响发现记录。
 * 本模块只维护数据与首次发现广播，图鉴面板归界面层。不依赖 Phaser，可 Node 单测。
 */

/** 存档片段：已发现鱼种 + 各鱼种最佳尺寸 */
export interface FishJournalSave {
  discovered?: string[];
  sizes?: Record<string, number>;
}

export class FishJournalSystem {
  private readonly discovered = new Set<string>();
  private readonly sizes = new Map<string, number>();

  constructor(private readonly bus: EventBus) {}

  /** 是否已发现某鱼种 */
  has(fishId: string): boolean {
    return this.discovered.has(fishId);
  }

  /** 某鱼种最佳尺寸；未记录返回 null */
  sizeOf(fishId: string): number | null {
    return this.sizes.get(fishId) ?? null;
  }

  /** 已发现鱼种 id 列表（只读快照） */
  discoveredIds(): string[] {
    return [...this.discovered];
  }

  /**
   * 记录一次渔获。新发现时广播 `fish:discovered`；尺寸取历史最大值。
   * @returns discovered=true 表示本次是首次发现该鱼种
   */
  recordCatch(fishId: string, size: number): { discovered: boolean } {
    const isNew = !this.discovered.has(fishId);
    this.discovered.add(fishId);
    if (typeof size === 'number' && Number.isFinite(size) && size >= 0) {
      this.sizes.set(fishId, Math.max(this.sizes.get(fishId) ?? 0, Math.round(size)));
    }
    if (isNew) this.bus.emit('fish:discovered', { fishId });
    return { discovered: isNew };
  }

  /** 序列化图鉴片段 */
  toJSON(): FishJournalSave {
    return {
      discovered: [...this.discovered],
      sizes: Object.fromEntries(this.sizes),
    };
  }

  /** 读档恢复；列表项过滤为字符串，尺寸只保留非负有限数 */
  load(data: FishJournalSave | undefined): void {
    this.discovered.clear();
    this.sizes.clear();
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.discovered)) {
      for (const id of data.discovered) if (typeof id === 'string') this.discovered.add(id);
    }
    if (data.sizes && typeof data.sizes === 'object') {
      for (const [id, n] of Object.entries(data.sizes)) {
        if (typeof n === 'number' && Number.isFinite(n) && n >= 0) {
          this.sizes.set(id, Math.round(n));
        }
      }
    }
  }

  /** 新开局：清空图鉴与尺寸记录 */
  reset(): void {
    this.discovered.clear();
    this.sizes.clear();
  }
}
