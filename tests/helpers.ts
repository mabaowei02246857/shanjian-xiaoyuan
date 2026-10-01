import { EventBus } from '../src/bus';
import { flags } from '../src/session';
import { AnalyticsSystem } from '../src/systems/analyticsSystem';
import { EconomySystem } from '../src/systems/economySystem';
import { FacilitySystem } from '../src/systems/facilitySystem';
import { FarmSystem } from '../src/systems/farmSystem';
import { HotbarSystem } from '../src/systems/hotbarSystem';
import { InventorySystem } from '../src/systems/inventorySystem';
import { RelationSystem } from '../src/systems/relationSystem';
import { SaveSystem } from '../src/systems/saveSystem';
import { createMemoryStore } from '../src/systems/storage';
import { TimeSystem } from '../src/systems/timeSystem';
import type { GameWorld } from '../src/session';
import type { EventName, GameEventMap } from '../src/types/events';

/**
 * 测试用的「一局游戏」装配。
 *
 * 刻意复用与 src/context.ts 相同的装配顺序，但全部换成内存存储与可注入时钟，
 * 使单测既不需要浏览器，也不需要真实时间。
 * 注意这里**不**导入 src/context.ts —— 那个模块在加载时就会创建全局单例，
 * 测试之间会互相污染。
 */
export function makeWorld() {
  const store = createMemoryStore();
  const bus = new EventBus();

  // flags 是 session 的模块级单例（测试进程内共享），每个测试世界都要归零，
  // 否则「上一个测试修了水车」会泄漏到下一个测试
  flags.waterwheel = false;

  const time = new TimeSystem(bus);
  const inventory = new InventorySystem(bus);
  const economy = new EconomySystem(bus, inventory);
  const relation = new RelationSystem(bus);
  const hotbar = new HotbarSystem(bus);
  const farm = new FarmSystem(bus, time, inventory);
  const save = new SaveSystem(bus, store, () => 1_700_000_000_000);
  // flushDelayMs = 0：每次记录立即写盘，测试不必等定时器
  const analytics = new AnalyticsSystem(bus, store, { flushDelayMs: 0, restore: false });
  const facility = new FacilitySystem(bus, time, inventory, economy);

  bus.on('inventory:changed', () => hotbar.ensureValid(inventory));

  // 与 src/context.ts 装配出来的形状一致，供 session.ts 的编排函数直接使用
  const world: GameWorld = {
    bus, time, inventory, economy, relation, hotbar, farm, save, analytics, facility,
  };

  return { store, bus, time, inventory, economy, relation, hotbar, farm, save, analytics, facility, world };
}

export type World = ReturnType<typeof makeWorld>;

/** 生成 [from, to] 的闭区间整数数组 */
export function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i <= to; i += 1) out.push(i);
  return out;
}

/** 从广播里收集某个事件的载荷，用于断言「事件确实发出来了」 */
export function collect<K extends EventName>(bus: EventBus, name: K): GameEventMap[K][] {
  const seen: GameEventMap[K][] = [];
  bus.on(name, (payload) => {
    seen.push(payload);
  });
  return seen;
}
