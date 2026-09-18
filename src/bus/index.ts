import { EventBus } from './EventBus';

/**
 * 全局唯一的事件总线实例（对应立项文档 5.2 的「事件总线」层）。
 *
 * 采用模块级单例而非挂在 window 上：既保证各层拿到的是同一个通道，
 * 又不污染全局命名空间，同时保持类型安全。
 */
export const bus = new EventBus();

export { EventBus };
