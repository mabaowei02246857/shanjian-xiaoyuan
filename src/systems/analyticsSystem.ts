import type { EventBus } from '../bus';
import type { KVStore } from './storage';

/**
 * 埋点系统：只订阅事件，玩法代码中不出现任何采集调用。
 *
 * 约束来源：立项文档 5.3「约束三」与《技术栈》§3.3、§4.3。
 * 这样做的两个收益：采集行为不侵入交互逻辑；新增指标不必改动既有模块
 * （对应风险 R6 的应对措施）。
 *
 * 第 2 周补齐的能力：**写入本地存储**（流程表第 2 周闸门 M2 的第三项要求）。
 * 此前记录只存在于内存，一旦刷新页面，可用性测试的行为数据就全丢了 ——
 * 而 D-2 明确「采集能力未就绪则无法取得行为数据，测试将失去一半价值」。
 * 因此落盘与核心循环同步完成，不留到后期补做。
 */

/** 一条埋点记录 */
export interface AnalyticsRecord {
  /** 事件名，与附录 D《埋点事件字典》一致 */
  name: string;
  /** 事件载荷 */
  payload: unknown;
  /** 记录时刻（毫秒时间戳） */
  ts: number;
}

/** 存储键 */
export const ANALYTICS_KEY = 'sjy.analytics.v1';

/** 最多保留的记录条数。超出后丢弃最旧的，避免 localStorage 配额被打满 */
export const ANALYTICS_LIMIT = 5000;

/** 写入去抖时长：连续操作时合并成一次写盘，避免每个事件都触发一次序列化 */
const FLUSH_DELAY_MS = 250;

export interface AnalyticsOptions {
  /** 最多保留的记录条数 */
  limit?: number;
  /** 写入去抖时长（毫秒）。设为 0 表示立即写 */
  flushDelayMs?: number;
  /** 是否从存储恢复历史记录。可用性测试期间应保持开启 */
  restore?: boolean;
}

export class AnalyticsSystem {
  private records: AnalyticsRecord[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly limit: number;
  private readonly flushDelayMs: number;

  constructor(
    private readonly bus: EventBus,
    private readonly store: KVStore,
    options: AnalyticsOptions = {},
  ) {
    this.limit = options.limit ?? ANALYTICS_LIMIT;
    this.flushDelayMs = options.flushDelayMs ?? FLUSH_DELAY_MS;

    if (options.restore !== false) this.restoreFromStore();

    // 逐条显式订阅，而非遍历事件名 —— 换取完整类型推导
    //
    // 5.6 增补的一批：指标面板要判「四张任务卡做完了没有」，
    // 而此前只有种植线的事件被采集，制造 / 钓鱼 / 交谈 / 进门这些
    // 完成条件根本落不到盘上。补的都是**低频**事件，
    // 每一步都会响的 player:stepped 刻意不收 —— 它会把流水淹没，
    // 也会让「操作步数」这个指标失去分辨力。
    this.bus.on('session:start', (p) => this.record('session:start', p));
    this.bus.on('door:used', (p) => this.record('door:used', p));
    this.bus.on('debris:cleared', (p) => this.record('debris:cleared', p));
    this.bus.on('debris:regrown', (p) => this.record('debris:regrown', p));
    this.bus.on('npc:interact', (p) => this.record('npc:interact', p));
    this.bus.on('dialogue:opened', (p) => this.record('dialogue:opened', p));
    this.bus.on('dialogue:closed', (p) => this.record('dialogue:closed', p));
    this.bus.on('craft:done', (p) => this.record('craft:done', p));
    this.bus.on('fishing:cast', (p) => this.record('fishing:cast', p));
    this.bus.on('fishing:splash', (p) => this.record('fishing:splash', p));
    this.bus.on('fishing:bite', (p) => this.record('fishing:bite', p));
    this.bus.on('fishing:reel', (p) => this.record('fishing:reel', p));
    this.bus.on('waterwheel:repaired', (p) => this.record('waterwheel:repaired', p));
    this.bus.on('festival:begin', (p) => this.record('festival:begin', p));
    this.bus.on('tool:changed', (p) => this.record('tool:changed', p));
    this.bus.on('save:written', (p) => this.record('save:written', p));
    this.bus.on('save:loaded', (p) => this.record('save:loaded', p));
    this.bus.on('save:cleared', (p) => this.record('save:cleared', p));
    this.bus.on('game:restarted', (p) => this.record('game:restarted', p));

    this.bus.on('time:changed', (p) => this.record('time:changed', p));
    this.bus.on('time:speedChanged', (p) => this.record('time:speedChanged', p));
    this.bus.on('hint:shown', (p) => this.record('hint:shown', p));

    this.bus.on('plot:acted', (p) => this.record('plot:acted', p));
    this.bus.on('plot:stateChanged', (p) => this.record('plot:stateChanged', p));
    this.bus.on('plot:actionRejected', (p) => this.record('plot:actionRejected', p));

    this.bus.on('crop:planted', (p) => this.record('crop:planted', p));
    this.bus.on('crop:watered', (p) => this.record('crop:watered', p));
    this.bus.on('crop:harvested', (p) => this.record('crop:harvested', p));
    this.bus.on('crop:wilted', (p) => this.record('crop:wilted', p));

    this.bus.on('inventory:changed', (p) => this.record('inventory:changed', p));
    this.bus.on('selection:changed', (p) => this.record('selection:changed', p));

    this.bus.on('shop:opened', (p) => this.record('shop:opened', p));
    this.bus.on('shop:closed', (p) => this.record('shop:closed', p));
    this.bus.on('trade:bought', (p) => this.record('trade:bought', p));
    this.bus.on('trade:sold', (p) => this.record('trade:sold', p));

    this.bus.on('relation:stageChanged', (p) => this.record('relation:stageChanged', p));

    this.bus.on('ui:mistap', (p) => this.record('ui:mistap', p));
    this.bus.on('day:end', (p) => this.record('day:end', p));
    this.bus.on('money:changed', (p) => this.record('money:changed', p));
  }

  /** 内部：写入一条记录并安排落盘 */
  private record(name: string, payload: unknown): void {
    this.records.push({ name, payload, ts: Date.now() });
    if (this.records.length > this.limit) {
      this.records = this.records.slice(this.records.length - this.limit);
    }
    this.scheduleFlush();
  }

  /** 立即把当前记录写入存储 */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      this.store.set(ANALYTICS_KEY, JSON.stringify(this.records));
    } catch {
      // 配额满或存储不可用：记不住就算了，不能让游戏崩在落盘上
    }
  }

  /** 全部记录（供测试与埋点面板使用） */
  all(): readonly AnalyticsRecord[] {
    return this.records;
  }

  /** 按事件名计数 */
  countOf(name: string): number {
    return this.records.reduce((n, r) => (n + (r.name === name ? 1 : 0)), 0);
  }

  /** 记录总条数 */
  get size(): number {
    return this.records.length;
  }

  /** 清空记录并同步清盘 */
  clear(): void {
    this.records = [];
    this.flush();
  }

  /**
   * 导出为 JSON 字符串。
   * 对应交付物 D3《可用性测试数据集》—— 采集与导出都发生在系统层，
   * 场景层不参与。
   */
  toJSON(): string {
    return JSON.stringify(this.records, null, 2);
  }

  /** 从存储恢复历史记录（刷新页面后行为数据不丢） */
  private restoreFromStore(): void {
    let raw: string | null = null;
    try {
      raw = this.store.get(ANALYTICS_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.records = parsed
          .filter((r): r is AnalyticsRecord => !!r && typeof (r as AnalyticsRecord).name === 'string')
          .slice(-this.limit);
      }
    } catch {
      // 存档损坏：丢弃即可，行为数据不比其他数据更需要抢救
    }
  }

  private scheduleFlush(): void {
    if (this.flushDelayMs <= 0) {
      this.flush();
      return;
    }
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.flushDelayMs);
  }
}
