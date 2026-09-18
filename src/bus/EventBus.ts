import type { EventName, GameEventMap } from '../types/events';

/** 内部存储用的宽松处理器签名 */
type AnyHandler = (payload: never) => void;

/**
 * 事件总线 —— 层间通信的唯一通道（立项文档 5.2 / 《技术栈》§2.3）。
 *
 * 刻意不依赖 Phaser、不持有任何业务状态，因此可以在 Node 环境下
 * 单独实例化并测试（对应约束二所依赖的可测试性）。
 */
export class EventBus {
  private readonly handlers = new Map<EventName, Set<AnyHandler>>();

  /**
   * 订阅事件，返回取消订阅的函数。
   * 场景销毁时调用返回值即可解除订阅，避免重复注册。
   */
  on<K extends EventName>(name: K, fn: (payload: GameEventMap[K]) => void): () => void {
    let set = this.handlers.get(name);
    if (!set) {
      set = new Set();
      this.handlers.set(name, set);
    }
    set.add(fn as unknown as AnyHandler);
    return () => {
      set.delete(fn as unknown as AnyHandler);
    };
  }

  /** 取消订阅 */
  off<K extends EventName>(name: K, fn: (payload: GameEventMap[K]) => void): void {
    this.handlers.get(name)?.delete(fn as unknown as AnyHandler);
  }

  /** 发布事件 */
  emit<K extends EventName>(name: K, payload: GameEventMap[K]): void {
    const set = this.handlers.get(name);
    if (!set) return;
    for (const fn of set) {
      (fn as unknown as (p: GameEventMap[K]) => void)(payload);
    }
  }

  /** 某事件的订阅者数量，仅供测试与调试 */
  listenerCount(name: EventName): number {
    return this.handlers.get(name)?.size ?? 0;
  }
}
