import { EventBus } from '../src/bus';
import { flags, upgrades } from '../src/session';
import { AnalyticsSystem } from '../src/systems/analyticsSystem';
import { AnimalSystem } from '../src/systems/animalSystem';
import { CollectionSystem } from '../src/systems/collectionSystem';
import { DeliverySystem } from '../src/systems/deliverySystem';
import { EconomySystem } from '../src/systems/economySystem';
import { FacilitySystem } from '../src/systems/facilitySystem';
import { FarmSystem } from '../src/systems/farmSystem';
import { FeederSystem } from '../src/systems/feederSystem';
import { HotbarSystem } from '../src/systems/hotbarSystem';
import { InventorySystem } from '../src/systems/inventorySystem';
import { RelationSystem } from '../src/systems/relationSystem';
import { QuestSystem } from '../src/systems/questSystem';
import { WeatherSystem } from '../src/systems/weatherSystem';
import { SkillSystem } from '../src/systems/skillSystem';
import { StorySystem } from '../src/systems/storySystem';
import { NpcScheduleSystem } from '../src/systems/npcScheduleSystem';
import { NpcMemorySystem } from '../src/systems/npcMemorySystem';
import { FishJournalSystem } from '../src/systems/fishJournalSystem';
import { FestivalStateSystem } from '../src/systems/festivalStateSystem';
import { SaveSystem } from '../src/systems/saveSystem';
import { createMemoryStore } from '../src/systems/storage';
import type { KVStore } from '../src/systems/storage';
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
  upgrades.watering = false;
  upgrades.hoe = false;
  upgrades.sickle = false;
  upgrades.axe = false;

  const time = new TimeSystem(bus);
  const inventory = new InventorySystem(bus);
  const economy = new EconomySystem(bus, inventory);
  const relation = new RelationSystem(bus);
  const hotbar = new HotbarSystem(bus);
  // 技能先于 farm/facility 创建：把只读视图注入二者，耕种宽容与觅食减次才能在单测世界里复现
  const skill = new SkillSystem(bus);
  const farm = new FarmSystem(bus, time, inventory, undefined, undefined, [], skill);
  const save = new SaveSystem(bus, store, () => 1_700_000_000_000);
  // 多平行时空：测试世界默认带一个「测试时空」槽并设为激活，
  // 这样 save()/load() 开箱即用，不必每个测试先建槽。
  save.createSlot('测试时空');
  // flushDelayMs = 0：每次记录立即写盘，测试不必等定时器
  //
  // slotId 必须注入（2026-10-16）：不注入的话所有记录都归到 null，
  // 「按时空隔离」在测试里等于没生效 —— 三条隔离用例全部失败，
  // 而问题不在被测代码，在 helper 少传了一个参数。
  // **helper 的装配必须与 src/context.ts 保持一致**，
  // 否则单测验的是另一个世界。
  const analytics = new AnalyticsSystem(bus, store, {
    flushDelayMs: 0,
    restore: false,
    slotId: () => save.activeSlot,
  });
  const facility = new FacilitySystem(bus, time, inventory, upgrades, skill);
  const collection = new CollectionSystem(bus);
  const delivery = new DeliverySystem(bus, time, inventory, economy);
  const quest = new QuestSystem(bus, time);
  const weather = new WeatherSystem(bus, time);
  const story = new StorySystem(bus);
  const npcSchedule = new NpcScheduleSystem(bus);
  const npcMemory = new NpcMemorySystem(bus);
  const fishJournal = new FishJournalSystem(bus);
  const festivalState = new FestivalStateSystem(bus);
  const animal = new AnimalSystem(bus, time);
  const feeder = new FeederSystem(bus);

  bus.on('inventory:changed', () => hotbar.ensureValid(inventory));

  // 与 src/context.ts 装配出来的形状一致，供 session.ts 的编排函数直接使用
  const world: GameWorld = {
    bus, time, inventory, economy, relation, hotbar, farm, save, analytics, facility, collection, delivery, quest, weather, skill,
    story, npcSchedule, npcMemory, fishJournal, festivalState, animal, feeder,
  };

  return { store, bus, time, inventory, economy, relation, hotbar, farm, save, analytics, facility, collection, delivery, quest, weather, skill, story, npcSchedule, npcMemory, fishJournal, festivalState, animal, feeder, world };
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

/**
 * 把一个 KVStore 的全部内容复制到另一个。
 *
 * 模拟「刷新页面」：存储里既有槽存档，也有多槽位改造后新加的槽索引、激活槽 key。
 * 只搬旧的存档 key 会让新世界读不到索引，等于玩家刚清空过存储。
 * createMemoryStore 内部是一个 Map，这里把它的 key 全部倒过去。
 */
export function cloneStore(src: KVStore, dst: KVStore): void {
  const keys = (src as unknown as { keys?: () => string[] }).keys;
  if (!keys) return;
  for (const key of keys()) {
    const v = src.get(key);
    if (v !== null) dst.set(key, v);
  }
}
