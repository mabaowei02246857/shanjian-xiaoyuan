import type { EventBus } from '../bus';

/** 一条埋点记录 */
export interface AnalyticsRecord {
  /** 事件名，与附录 D《埋点事件字典》一致 */
  name: string;
  /** 事件载荷 */
  payload: unknown;
  /** 记录时刻（毫秒时间戳） */
  ts: number;
}

/**
 * 埋点系统：只订阅事件，玩法代码中不出现任何采集调用。
 *
 * 约束来源：立项文档 5.3「约束三」与《技术栈》§3.3、§4.3。
 * 这样做的两个收益：采集行为不侵入交互逻辑；新增指标不必改动既有模块
 * （对应风险 R6 的应对措施）。
 */
export class AnalyticsSystem {
  private readonly records: AnalyticsRecord[] = [];

  constructor(private readonly bus: EventBus) {
    // 逐条显式订阅，而非遍历事件名 —— 换取完整类型推导
    this.bus.on('time:changed', (p) => this.record('time:changed', p));
    this.bus.on('hint:shown', (p) => this.record('hint:shown', p));
    this.bus.on('plot:acted', (p) => this.record('plot:acted', p));
    this.bus.on('crop:planted', (p) => this.record('crop:planted', p));
    this.bus.on('crop:watered', (p) => this.record('crop:watered', p));
    this.bus.on('crop:harvested', (p) => this.record('crop:harvested', p));
    this.bus.on('crop:wilted', (p) => this.record('crop:wilted', p));
    this.bus.on('ui:mistap', (p) => this.record('ui:mistap', p));
    this.bus.on('day:end', (p) => this.record('day:end', p));
  }

  /** 内部：写入一条记录 */
  private record(name: string, payload: unknown): void {
    this.records.push({ name, payload, ts: Date.now() });
  }

  /** 全部记录（供测试与埋点面板使用） */
  all(): readonly AnalyticsRecord[] {
    return this.records;
  }

  /** 按事件名计数 */
  countOf(name: string): number {
    return this.records.reduce((n, r) => (r.name === name ? n + 1 : n), 0);
  }

  /**
   * 导出为 JSON 字符串。
   * 对应交付物 D3《可用性测试数据集》—— 采集与导出都发生在系统层，
   * 场景层不参与。
   */
  toJSON(): string {
    return JSON.stringify(this.records, null, 2);
  }
}
