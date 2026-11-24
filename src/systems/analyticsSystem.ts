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
  /**
   * 这条记录属于**哪个平行时空**（2026-10-16）。
   *
   * null = 记录时还没有任何时空（单测、首次装配阶段），
   * 那些记录仍然保留 —— 丢掉真实行为数据比归类不明确更糟。
   *
   * 旧记录没有这个字段（读档回来是 undefined），过滤时按「属于当前时空」
   * 处理而不是直接丢弃：那批数据是真实发生过的行为。
   */
  slot?: string | null;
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
  /**
   * 取当前激活时空 id 的函数（2026-10-16）。
   * 不传 = 全部记录归到「无时空」，单测与旧调用点照常工作。
   */
  slotId?: () => string | null;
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
    /**
     * 取当前激活时空 id 的函数（2026-10-16，平行时空埋点隔离）。
     *
     * **注入而不是直接引用 SaveSystem**：否则 AnalyticsSystem 就耦合了存档，
     * 单测得先造一整套槽位才能测埋点。
     *
     * 放在 `options` 里而不是位置参数：加位置参数会一次性打断**所有**
     * 既有调用点（装配层 + 十几个单测），而它们大多与时空无关。
     */
    // 不注入 = `undefined`，表示**不做隔离**（单测与旧调用点保持原行为：
    // 看到全部记录）。而注入后返回 null 表示「确实没有时空」。
    // 两者必须区分：混成一个值会导致「没传参数的实例什么都看不到」——
    // 单测「刷新页面后能恢复历史记录」就是这么挂的。
    this.slotId = options.slotId;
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
    this.bus.on('npc:gifted', (p) => this.record('npc:gifted', p));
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
    this.bus.on('weather:changed', (p) => this.record('weather:changed', p));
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
    this.bus.on('delivery:deposited', (p) => this.record('delivery:deposited', p));
    this.bus.on('delivery:settled', (p) => this.record('delivery:settled', p));
    this.bus.on('quest:posted', (p) => this.record('quest:posted', p));
    this.bus.on('quest:fulfilled', (p) => this.record('quest:fulfilled', p));
    this.bus.on('quest:expired', (p) => this.record('quest:expired', p));

    this.bus.on('animal:fed', (p) => this.record('animal:fed', p));
    this.bus.on('animal:collected', (p) => this.record('animal:collected', p));
    this.bus.on('animal:sold', (p) => this.record('animal:sold', p));
    this.bus.on('feeder:filled', (p) => this.record('feeder:filled', p));

    this.bus.on('relation:stageChanged', (p) => this.record('relation:stageChanged', p));
    this.bus.on('skill:leveledUp', (p) => this.record('skill:leveledUp', p));

    this.bus.on('ui:mistap', (p) => this.record('ui:mistap', p));
    this.bus.on('day:end', (p) => this.record('day:end', p));
    this.bus.on('money:changed', (p) => this.record('money:changed', p));
  }

  /** 当前是哪个时空（存 id 不是下标 —— 下标会因删除而漂移） */
  private currentSlot(): string | null {
    return this.slotId?.() ?? null;
  }

  /**
   * 内部：写入一条记录并安排落盘。
   *
   * 🔴 记录里带 `slot`（2026-10-16）—— 平行时空之后埋点**必须按时空隔离**：
   *   · 多个时空的行为数据混在一个数组里，「3 号被试的首次播种耗时」
   *     会被另外几个人稀释成一个平均值
   *   · 清掉某个时空时，别的时空的数据也保不住
   *
   * 而这个错误**界面上完全看不出来**：游戏正常跑、指标面板正常显示，
   * 只是数字算错了 —— 埋点是 D3/D4 的产出来源，混了交付物就废。
   *
   * 为什么记在记录里而不是按槽拆存储键：拆键要重载数组（有延迟）、
   * 清空要遍历删除易漏；记在记录里则数组照旧、切槽零成本。
   */
  private readonly slotId?: () => string | null;

  private record(name: string, payload: unknown): void {
    this.records.push({ name, payload, ts: Date.now(), slot: this.currentSlot() });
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
  /**
   * 某一时空的全部记录（2026-10-16）。
   *
   * 这是「按时空隔离」的读出口：指标面板与 `computeMetrics` 都走它，
   * 于是**默认只看当前时空**，不需要改任何调用方。
   */
  ofSlot(slotId: string | null): AnalyticsRecord[] {
    return this.records.filter((r) => (r.slot ?? null) === (slotId ?? null));
  }

  /**
   * 清掉某一个时空的全部埋点（删时空时调用）。
   *
   * 与 `clear()`（全清，换被试时用）的区别：这个**只删那一个时空的**，
   * 别的时空的数据必须保住 —— 那正是多时空存在的意义。
   */
  clearSlot(slotId: string): void {
    this.records = this.records.filter((r) => (r.slot ?? null) !== slotId);
    this.flushNow();
  }

  /** 立刻落盘（clearSlot 里用：清完不落盘等于没清） */
  private flushNow(): void {
    try {
      this.store.set(ANALYTICS_KEY, JSON.stringify(this.records));
    } catch {
      // 配额满或存储不可用：与 flush() 同策略，不让游戏崩在落盘上
    }
  }

  /**
   * 全部记录 —— **默认只返回当前时空的**（2026-10-16）。
   *
   * 这是让「按时空隔离」真正生效的那一步：所有既有调用方
   * （`MetricsScene` 的 computeMetrics、countOf、导出…）都走这里，
   * 改成默认过滤之后**一个调用方都不用动**，指标就自动只看当前时空。
   *
   * 要看别的时空用 `ofSlot(id)`，要拿全部（含所有时空）用 `raw()`。
   *
   * ⚠️ 顺序很重要：先改 all() 再改别处。反过来做（先给所有调用方加参数）
   * 会有一段时间里某些调用点漏改，指标会静默变成「全时空混合」——
   * 那种错误在界面上看不出来。
   */
  all(): readonly AnalyticsRecord[] {
    // 没注入 slotId = 老行为：返回全部（单测与不关心时空的调用点）
    if (!this.slotId) return this.records;
    return this.ofSlot(this.currentSlot());
  }

  /** 全部时空的全部记录（导出/汇总用） */
  raw(): readonly AnalyticsRecord[] {
    return this.records;
  }

  /**
   * 按事件名计数 —— **只数当前时空**（2026-10-16）。
   *
   * 🔴 走 `all()` 而不是直接遍历 `this.records`：
   * 这里原来读的是全量数组，改完隔离之后它成了**漏网的那一个** ——
   * `all()` 已经过滤了、`countOf` 没有，于是同一个界面里
   * 「列表」和「计数」来自两个不同的数据集。
   * 单测当场抓出来（期望 1 得到 2）。
   *
   * 教训：隔离要**从唯一出口做**。凡是自己遍历 records 的方法都得改，
   * 漏一个就会出现这种「一半过滤一半不过滤」的状态。
   */
  countOf(name: string): number {
    return this.all().reduce((n, r) => (n + (r.name === name ? 1 : 0)), 0);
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

        // 🔴 旧记录迁移（2026-10-16）：平行时空之前写下的记录没有 `slot` 字段。
        // 直接按「归属未知」过滤会让它们**全部消失** —— 玩家的历史行为
        // 就白丢了（单测「刷新页面后能恢复历史记录」当场抓到这个）。
        //
        // 归到**当时激活的时空**：那正是它们真实发生的时空，
        // 而且只归一处、不会在多个时空里重复出现。
        //
        // ⚠️ 必须在**赋值之后**做：放在赋值之前遍历的是空数组，
        // 看起来改完了、实际一条都没迁移（我第一版就错在这里）。
        const fallbackSlot = this.currentSlot();
        for (const r of this.records) {
          if (r.slot === undefined) r.slot = fallbackSlot;
        }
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
