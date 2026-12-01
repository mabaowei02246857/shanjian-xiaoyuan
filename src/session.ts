import type { EventBus } from './bus';
import { CROPS } from './data/crops';
import { BAIT_ID, FERTILIZER_ID, MATERIAL_IDS, requireItem, seedId } from './data/items';
import { GIFT_GAIN, giftTaste } from './data/gifts';
import { passiveFactor } from './data/skills';
import type { GiftTaste } from './data/gifts';
import { requireNpc } from './data/npcs';
import { speciesDef, SPECIES, type SpeciesId } from './data/animals';
import { BAIT_PRICE, BUYBACK_LIMIT, BUYBACK_MULTIPLIER, buybackItemId, todayBuybackCrop, MATERIAL_PACKS, WATERWHEEL_COST, WATERWHEEL_WOOD } from './data/services';
import type { MaterialPackKind } from './data/services';
import type { ToolUpgrades } from './systems/craftSystem';
import type { AnalyticsSystem } from './systems/analyticsSystem';
import type { AnimalSystem } from './systems/animalSystem';
import type { CollectionSystem } from './systems/collectionSystem';
import type { DeliverySystem } from './systems/deliverySystem';
import type { EconomySystem } from './systems/economySystem';
import type { FacilitySystem } from './systems/facilitySystem';
import type { FarmSystem } from './systems/farmSystem';
import type { FeederSystem } from './systems/feederSystem';
import type { HotbarSystem } from './systems/hotbarSystem';
import type { InventorySystem } from './systems/inventorySystem';
import type { RelationSystem } from './systems/relationSystem';
import type { QuestSystem } from './systems/questSystem';
import type { WeatherSystem } from './systems/weatherSystem';
import type { SkillSystem } from './systems/skillSystem';
import type { StorySystem } from './systems/storySystem';
import type { NpcScheduleSystem } from './systems/npcScheduleSystem';
import type { NpcMemorySystem } from './systems/npcMemorySystem';
import type { FishJournalSystem } from './systems/fishJournalSystem';
import type { FestivalStateSystem } from './systems/festivalStateSystem';
import type { SaveSnapshot, SaveSystem } from './systems/saveSystem';
import type { TimeSystem } from './systems/timeSystem';
import { DEFAULT_SPEED_MINUTES } from './systems/timeSystem';
import type { TimeSpeedMinutes } from './systems/timeSystem';
import { isFinalDay } from './systems/timeSystem';

/**
 * 一局游戏的编排：开局、存档、读档、重开。
 *
 * 为什么这些函数不放进任何系统模块：它们要同时操作五个系统，
 * 属于装配职责；放进系统层会让系统之间互相认识，破坏单向依赖。
 *
 * 为什么做成接收 world 参数的普通函数，而不是直接写进 context.ts 的单例里：
 * 这段编排里有真实的**顺序敏感逻辑**（重置期间事件的先后会决定界面读到新状态还是旧状态），
 * 写在单例模块里就永远测不到。抽出来之后，单测用内存版 world 就能验证顺序，
 * 而 context.ts 只负责把单例绑上去。
 */

/** 编排所依赖的全部系统。与 context.ts 里装配出来的那份是同一个形状 */
export interface GameWorld {
  bus: EventBus;
  time: TimeSystem;
  inventory: InventorySystem;
  economy: EconomySystem;
  relation: RelationSystem;
  hotbar: HotbarSystem;
  farm: FarmSystem;
  save: SaveSystem;
  analytics: AnalyticsSystem;
  /** 东侧六处设施（果园/鸡舍/晒场/林间/渡口/矿洞）的每日次数 */
  facility: FacilitySystem;
  /** 图鉴收集集合与成就里程碑（A7） */
  collection: CollectionSystem;
  /** 门口出货箱：暂存待结算物品，换日统一入账（A6） */
  delivery: DeliverySystem;
  /** 村民委托 / 告示板：当日委托与交差状态（A5） */
  quest: QuestSystem;
  /** 当日天气（B1）：日期纯派生，广播 weather:changed */
  weather: WeatherSystem;
  /** 技能等级（B5）：四条线经验累计与升级判定 */
  skill: SkillSystem;
  /** 剧情篇章 / 节点 / 一次性事件（v2 StoryState） */
  story: StorySystem;
  /** NPC 日程解析（v2 NpcSchedule，纯派生不持久化） */
  npcSchedule: NpcScheduleSystem;
  /** 各 NPC 最近互动记忆（v2 NpcMemory） */
  npcMemory: NpcMemorySystem;
  /** 鱼图鉴：发现记录与最佳尺寸（v2 FishJournal） */
  fishJournal: FishJournalSystem;
  /** 节气活动 / 宴席邀请 / 菜品 / 结果（v2 FestivalState） */
  festivalState: FestivalStateSystem;
  /** 畜牧（B3）：鸡 / 猪 / 牛的心情、投喂与当日产出配额 */
  animal: AnimalSystem;
  /** 栏内食槽（B3 阶段 2）：存放草料 / 精饲料，牲口自行取食 */
  feeder: FeederSystem;
}

/** 开局赠送的种子包数。太少会让玩家一上来就被迫跑商店，太多则经济压力消失 */
export const STARTER_SEED_COUNT = 6;

/**
 * 二周目（NG+）开局：母局金钱按此比例结转到新局（向下取整）。
 * 种子与已造工具升级全额保留，其余进度不继承。比例集中在此处便于调整。
 */
export const MONEY_LEGACY_RATIO = 0.5;

/**
 * 角色出生点：自己屋里（大地图下方的房间区域，世界格坐标）。
 * 大地图上线后「初始设在房间内部，出房间换到小院」—— 立项里
 * 「一天从家里开始」的节奏感由出生点直接体现。
 *
 * ⚠️ 这个坐标必须落在 FarmScene 的屋内可走区内（ROOM_RECT）。
 * TILE 从 48 改到 32 时它漏改了，结果出生点落在墙里、人物一步都动不了 ——
 * 现在由 tests/worldRegions.test.ts 守住这条约束，改坐标体系时会立刻失败。
 */
export const PLAYER_SPAWN = { x: 16, y: 23 } as const;

/**
 * 角色当前的世界格坐标（格子 = TILE 像素）。
 * 由场景层在移动/传送时写入、快照读取 —— 位置必须随存档往返，
 * 否则刷新后角色回到屋里，而地里状态还在半路，体验是断裂的。
 */
export const playerPos: { x: number; y: number } = { x: PLAYER_SPAWN.x, y: PLAYER_SPAWN.y };

/** 开局（或重开）时把角色放回出生点 */
function resetPlayerPos(): void {
  playerPos.x = PLAYER_SPAWN.x;
  playerPos.y = PLAYER_SPAWN.y;
}

/** 修水车的费用（立项文档：500 文）。交给陈伯一次付清 —— 定义在 data/services.ts */

/**
 * 世界旗帜：一次性的世界状态（水车是否已修）。
 * 单独放而不是塞进某个系统 —— 它不属于任何一个系统，却影响多个表现
 * （终局判定、每日自动浇水、村里水车的画面）。
 */
export const flags = { waterwheel: false };

/**
 * 工具升级（需求 13 的制造产物之一：大号水壶）。
 * 与 flags 一样是「跨系统的一次性状态」，随存档往返。
 */
export const upgrades: ToolUpgrades = { watering: false, hoe: false, sickle: false, axe: false };

/**
 * 高价收购的原子编排：只收当天指定的紧俏作物，单次不超过限量上限，给 1.5 倍溢价。
 *
 * 与货郎「卖」的区别：货郎按牌价收任意收成/物资；这里只收一种当天指定的作物、给溢价。
 * 摊位与阿云对话两处入口共用这一份结算 —— 金额、限量、原子性只在这里定义一处。
 *
 * qty 为想卖出的份数；实际成交份数钳制到「持有量」与「单次限量 BUYBACK_LIMIT」之间。
 */
export function buybackQty(
  world: GameWorld,
  day: number,
  qty: number,
): {
  ok: boolean;
  reason?: string;
  itemId: string;
  cropName: string;
  unit: number;
  count: number;
  total: number;
} {
  const itemId = buybackItemId(day);
  const cropName = todayBuybackCrop(day).name;
  const item = requireItem(itemId);
  const unit = Math.round(item.price * BUYBACK_MULTIPLIER);
  const have = world.inventory.countOf(itemId);
  const empty = { ok: false, reason: `还没有${cropName}`, itemId, cropName, unit, count: 0, total: 0 };

  if (have <= 0) return empty;
  if (!Number.isInteger(qty) || qty <= 0) return empty;

  const settled = Math.min(qty, have, BUYBACK_LIMIT);
  const total = unit * settled;

  // 先出背包再入账，保持原子：不会「货没了钱没到」
  const removed = world.inventory.remove(itemId, settled);
  if (!removed.ok) return { ...empty, reason: removed.reason };

  world.economy.gain(total);
  saveNow(world);
  return { ok: true, itemId, cropName, unit, count: settled, total };
}

/**
 * 卖给阿云（高价收购）：只收**当天指定的紧俏作物**，限量、给 1.5 倍溢价。
 *
 * 与货郎「卖」的区别：货郎按牌价收任意收成/物资；阿云只收一种当天指定的作物，
 * 但给溢价。玩家因此有了一个「有策略地卖」的选择 —— 攒着某种菜、
 * 等它轮到紧俏那天再卖给阿云，比随手卖掉划算。
 *
 * 一次收满限量（BUYBACK_LIMIT）份；返回（份数, 总额）供对话界面反馈。
 */
export function buybackFromNpc(world: GameWorld, day: number): { count: number; total: number; cropName: string } {
  const r = buybackQty(world, day, BUYBACK_LIMIT);
  return { count: r.count, total: r.total, cropName: r.cropName };
}

/**
 * 请陈伯修水车（500 文 + 木料 20）：修好后每天自动浇灌所有已播种的地块 ——
 * 「维修」类服务的落地，也是终局条件之三的真实形态（钱要**花出去**修成实物，
 * 而不是攒着不动）。重复委托 / 钱不够 / 木料不够都会被拒绝。
 *
 * 为什么既要钱又要木料：钱衡量「请人干活的工钱」，木料是「修水车要的料」——
 * 木料只能靠清枯枝攒（没有别的来源），这让「收集循环」在终局里真正闭环，
 * 而不是一件「开局见过、之后再也用不上」的物资。
 */
export function repairWaterwheel(world: GameWorld): { ok: boolean; reason?: string } {
  if (flags.waterwheel) return { ok: false, reason: '水车已经修好了' };
  if (world.economy.money < WATERWHEEL_COST) {
    return { ok: false, reason: `钱不够（修水车要 ${WATERWHEEL_COST} 文）` };
  }
  if (world.inventory.countOf(MATERIAL_IDS.wood) < WATERWHEEL_WOOD) {
    return {
      ok: false,
      reason: `木料不够（修水车要 ${WATERWHEEL_WOOD} 份，现有 ${world.inventory.countOf(MATERIAL_IDS.wood)} 份）—— 清院子里的枯枝能攒木料`,
    };
  }

  world.economy.spend(WATERWHEEL_COST);
  world.inventory.remove(MATERIAL_IDS.wood, WATERWHEEL_WOOD);
  flags.waterwheel = true;
  world.farm.autoWater = true;
  world.bus.emit('waterwheel:repaired', {});
  saveNow(world);
  return { ok: true };
}

/**
 * 向小满买鱼饵（钓鱼的消耗品）。鱼饵不走货郎（它属于钓鱼线而非种植线），
 * 由小满独家出售 —— 给「去邻居家」一个具体的理由。
 */
export function buyBait(world: GameWorld, qty = 1): { ok: boolean; reason?: string } {
  const cost = BAIT_PRICE * qty;
  if (world.economy.money < cost) {
    return { ok: false, reason: `钱不够（${qty} 包鱼饵要 ${cost} 文）` };
  }
  const added = world.inventory.add(BAIT_ID, qty);
  if (!added.ok) return { ok: false, reason: added.reason };

  world.economy.spend(cost);
  saveNow(world);
  return { ok: true };
}

/**
 * 买肥料（提质消耗品）。与鱼饵同属摊位可买的消耗品：不走 economy.buy 的种子校验，
 * 由本编排做「钱够 → 入包 → 扣款」的原子结算。
 */
export function buyFertilizer(world: GameWorld, qty = 1): { ok: boolean; reason?: string } {
  const item = requireItem(FERTILIZER_ID);
  const cost = item.price * qty;
  if (world.economy.money < cost) {
    return { ok: false, reason: `钱不够（${qty} 包肥料要 ${cost} 文）` };
  }
  const added = world.inventory.add(FERTILIZER_ID, qty);
  if (!added.ok) return { ok: false, reason: added.reason };

  world.economy.spend(cost);
  saveNow(world);
  return { ok: true };
}

/**
 * 买材料补给包（木料 / 石料）。与鱼饵、肥料同属摊位可买的消耗补给：
 * 不走 economy.buy 的种子校验，由本编排做「钱够 → 入包 → 扣款」的原子结算。
 */
export function buyMaterialPack(world: GameWorld, kind: MaterialPackKind): { ok: boolean; reason?: string } {
  const pack = MATERIAL_PACKS[kind];
  const item = requireItem(pack.itemId);
  if (world.economy.money < pack.price) {
    return { ok: false, reason: `钱不够（${item.name}要 ${pack.price} 文）` };
  }
  const added = world.inventory.add(pack.itemId, pack.qty);
  if (!added.ok) return { ok: false, reason: added.reason };

  world.economy.spend(pack.price);
  saveNow(world);
  return { ok: true };
}

export type GiftResult =
  | { ok: true; taste: Exclude<GiftTaste, 'rejected'>; gain: number; baseGain: number; leveledUp: boolean; stageName: string }
  | { ok: false; reason: string };

/**
 * 向邻居送一份收成（A4）。借鉴星露谷：送对最爱比闲聊更涨好感，
 * 普通礼物收益更低；种子 / 鱼饵 / 物资不可送。
 *
 * 编排放在 session 层：要同时读背包、扣物品、改关系、广播与存档，
 * 与修水车 / 买鱼饵同属跨系统装配职责。送礼本身不产生新的持久状态 ——
 * 物品消耗走背包存档，好感点数走关系存档，本函数无需自有字段。
 */
export function giftToNpc(world: GameWorld, npcId: string, itemId: string): GiftResult {
  requireNpc(npcId);
  const taste = giftTaste(npcId, itemId);
  if (taste === 'rejected') return { ok: false, reason: '这份东西不适合送人' };
  if (world.inventory.countOf(itemId) < 1) return { ok: false, reason: '背包里没有这份东西' };

  const removed = world.inventory.remove(itemId, 1);
  if (!removed.ok) return { ok: false, reason: removed.reason };

  // 社交等级被动加成（完备化②）：好感按等级系数小幅放大，四舍五入、保底 1 点；不碰定价与物品消耗
  const baseGain = GIFT_GAIN[taste];
  const factor = passiveFactor('social', world.skill.levelOf('social'));
  const gain = Math.max(1, Math.round(baseGain * factor));
  const rel = world.relation.gain(npcId, gain);
  world.bus.emit('npc:gifted', { npcId, itemId, taste, gain, baseGain, leveledUp: rel.leveledUp });
  saveNow(world);
  return { ok: true, taste, gain, baseGain, leveledUp: rel.leveledUp, stageName: rel.stageName };
}

/**
 * 往食槽放一份料（B3 阶段 2）。点一下食槽放一份：先消耗背包里的草料，草料空了
 * 再用精饲料。扣背包 → 入槽是原子的：入槽被拒时把刚扣的料放回，不让料凭空消失。
 * 牲口随后自己来槽边取食（见 feedAnimalsFromTrough）。
 */
export type TroughFillResult =
  | { ok: true; feedItemId: string; hay: number; feed: number }
  | { ok: false; reason: string };

/** 放料取用顺序：先便宜的基础草料，精饲料留着补救心情 */
const TROUGH_FILL_ORDER = [MATERIAL_IDS.hay, MATERIAL_IDS.feed];

export function addFeedToTrough(world: GameWorld): TroughFillResult {
  const itemId = TROUGH_FILL_ORDER.find((id) => world.inventory.countOf(id) > 0);
  if (!itemId) {
    return { ok: false, reason: '背包里没有草料或精饲料——按 C 用纤维搓草料，或玉米磨精饲料' };
  }

  const removed = world.inventory.remove(itemId, 1);
  if (!removed.ok) return { ok: false, reason: removed.reason };

  const added = world.feeder.add(itemId, 1);
  if (!added.ok) {
    world.inventory.add(itemId, 1);
    return { ok: false, reason: added.reason };
  }

  world.bus.emit('feeder:filled', { feedItemId: itemId, hay: added.hay, feed: added.feed });
  saveNow(world);
  return { ok: true, feedItemId: itemId, hay: added.hay, feed: added.feed };
}

/**
 * 槽里有料时，让今日还没喂的在栏牲口依次来吃。每份料只喂一只；今日已喂的跳过，
 * 槽空即停。投喂由 AnimalSystem 校验，成功后才从槽里取走对应那份料。
 *
 * @returns 本轮实际喂了几只
 */
export function feedAnimalsFromTrough(world: GameWorld): { fed: number } {
  let fed = 0;
  for (const animal of world.animal.list()) {
    if (animal.fedToday) continue;
    const feedItemId = world.feeder.nextFeedItem();
    if (!feedItemId) break;
    const r = world.animal.feed(animal.id, feedItemId);
    if (r.ok) {
      world.feeder.take(feedItemId);
      fed += 1;
    }
  }
  return { fed };
}

/** 收走一只牲口当日挂账的产物并入包（B3 阶段 2）。先试入包再清配额，背包满时不丢产物 */
export type CollectAnimalResult =
  | { ok: true; animalId: string; itemId: string; qty: number }
  | { ok: false; reason: string };

export function collectAnimalProduct(world: GameWorld, animalId: string): CollectAnimalResult {
  const snap = world.animal.byId(animalId);
  if (!snap) return { ok: false, reason: '没有这只牲口' };
  if (snap.yield <= 0) return { ok: false, reason: '今天没有可收的产物' };

  // 先试入包：背包满 / 堆叠不足时 add 不改状态，配额保持不动，产物不会凭空消失
  const added = world.inventory.add(snap.productItemId, snap.yield);
  if (!added.ok) return { ok: false, reason: added.reason };

  const r = world.animal.collect(animalId);
  if (!r.ok) {
    world.inventory.remove(snap.productItemId, snap.yield);
    return { ok: false, reason: r.reason };
  }

  saveNow(world);
  return { ok: true, animalId, itemId: r.itemId, qty: r.qty };
}

/**
 * 院子西侧鸡棚的蛋窝与鸡群一一对应（B3 阶段 2 / 迁回院西；2026-11-29 完备化）。
 *
 * 蛋窝不再由 FacilitySystem 单独「每天生 N 个蛋」——那会和畜牧产出重复计一次。
 * 现在窝里的蛋就是对应那只鸡今天挂账的产物：鸡每天先下 1 枚基础蛋；
 * 昨日喂过且心情 ≥4，次日 2 枚。收窝即收走这只鸡今天的全部鸡蛋，走与右侧畜牧面板同一个 collect 入口。
 *
 * 窝位按**稳定序号**映射：窝位 i ↔ 鸡 `chicken-${i+1}`（0 起），长度取鸡封顶容量。
 * 卖掉某只鸡后对应窝位空出，其余窝位不重排；添购的新鸡顺延到下一个窝位，同样能在窝边收蛋。
 */
export const COOP_NEST_CHICKEN_IDS: readonly string[] = Array.from(
  { length: SPECIES.chicken.maxCapacity },
  (_, i) => `chicken-${i + 1}`,
);

export function coopNestChickenId(spotIndex: number): string | undefined {
  return COOP_NEST_CHICKEN_IDS[spotIndex];
}

/** 某个蛋窝今天有没有蛋（鸡已售出 / 没喂过 → 0） */
export function coopNestYield(world: GameWorld, spotIndex: number): number {
  const animalId = coopNestChickenId(spotIndex);
  if (!animalId) return 0;
  return world.animal.byId(animalId)?.yield ?? 0;
}

/** 今天一共有几窝有蛋（牌子上的「今日 N/窝数」读它；空窝 / 已售鸡不计） */
export function coopEggNestCount(world: GameWorld): number {
  return COOP_NEST_CHICKEN_IDS.reduce((n, _id, i) => n + (coopNestYield(world, i) > 0 ? 1 : 0), 0);
}

/** 鸡棚里还剩几只鸡（全卖光后蛋窝提示换文案） */
export function coopHenCount(world: GameWorld): number {
  return world.animal.list().filter((a) => a.species === 'chicken').length;
}

/** 收一个蛋窝：把对应鸡今天的全部鸡蛋入包；与畜牧面板共用同一条结算路径 */
export function collectCoopNestEgg(world: GameWorld, spotIndex: number): CollectAnimalResult {
  const animalId = coopNestChickenId(spotIndex);
  if (!animalId) return { ok: false, reason: '这个窝不对应任何一只鸡' };
  return collectAnimalProduct(world, animalId);
}

/**
 * 卖掉一只在栏牲口：AnimalSystem 标记售出 → 经济入账。售价取物种档案 sellPrice，
 * 不经过背包（牲口本身不是物品）。重复售卖由系统层拒绝。
 */
export type SellAnimalResult =
  | { ok: true; animalId: string; label: string; sellPrice: number; money: number }
  | { ok: false; reason: string };

export function sellAnimal(world: GameWorld, animalId: string): SellAnimalResult {
  const snap = world.animal.byId(animalId);
  if (!snap) return { ok: false, reason: '没有这只牲口' };

  const r = world.animal.sell(animalId);
  if (!r.ok) return { ok: false, reason: r.reason };

  world.economy.gain(r.sellPrice);
  saveNow(world);
  return { ok: true, animalId, label: r.label, sellPrice: r.sellPrice, money: world.economy.money };
}

/**
 * 添购一只牲口（阶段 3）：先校验钱与棚容量，AnimalSystem 入栏后当场扣款存档。
 * 买价取物种档案 buyPrice；容量不足由系统层拒绝，先扩舍再添。
 */
export type BuyAnimalResult =
  | { ok: true; animalId: string; species: SpeciesId; label: string; buyPrice: number; count: number; capacity: number; money: number }
  | { ok: false; reason: string };

export function buyAnimal(world: GameWorld, species: SpeciesId): BuyAnimalResult {
  const def = speciesDef(species);
  if (world.animal.countOf(species) >= world.animal.capacityOf(species)) {
    return { ok: false, reason: `棚里已满（${world.animal.countOf(species)}/${world.animal.capacityOf(species)}），先扩舍再添` };
  }
  if (world.economy.money < def.buyPrice) {
    return { ok: false, reason: `钱不够（需 ${def.buyPrice} 文）` };
  }

  const r = world.animal.buyAnimal(species);
  if (!r.ok) return { ok: false, reason: r.reason };

  world.economy.spend(def.buyPrice);
  saveNow(world);
  return { ok: true, animalId: r.animalId, species, label: r.label, buyPrice: def.buyPrice, count: r.count, capacity: r.capacity, money: world.economy.money };
}

/**
 * 扩舍（阶段 3）：提升某物种棚容量一档，按档案 expandCost 扣款存档；到封顶拒绝。
 */
export type ExpandBarnResult =
  | { ok: true; species: SpeciesId; label: string; expandCost: number; capacity: number; maxCapacity: number; money: number }
  | { ok: false; reason: string };

export function expandBarn(world: GameWorld, species: SpeciesId): ExpandBarnResult {
  const def = speciesDef(species);
  if (!world.animal.canExpand(species)) {
    return { ok: false, reason: `${def.label}棚已到最大容量 ${def.maxCapacity}，不能再扩` };
  }
  if (world.economy.money < def.expandCost) {
    return { ok: false, reason: `钱不够（需 ${def.expandCost} 文）` };
  }

  const r = world.animal.expandBarn(species);
  if (!r.ok) return { ok: false, reason: r.reason };

  world.economy.spend(def.expandCost);
  saveNow(world);
  return { ok: true, species, label: r.label, expandCost: def.expandCost, capacity: r.capacity, maxCapacity: r.maxCapacity, money: world.economy.money };
}

/** 委托交差结果：成功带报酬 / 好感 / 是否升阶；失败带界面可展示的原因 */
export type QuestResult =
  | {
      ok: true;
      questId: string;
      npcId: string;
      itemId: string;
      qty: number;
      rewardMoney: number;
      rewardRelation: number;
      leveledUp: boolean;
      stageName: string;
    }
  | { ok: false; reason: string };

/**
 * 交差一条当日委托（A5）。与送礼同属跨系统编排：校验背包 → 扣物品 → 发报酬 →
 * 加该邻居好感 → 标记完成 → 广播存档。委托状态由 quest 系统持有，本函数不另存字段。
 *
 * 报酬是「牌价之上的跑腿溢价」，每日一条；好感为辅。重复交差被拒绝（已完成的委托
 * 不再出现在 active 里）。
 */
export function fulfillQuest(world: GameWorld, npcId: string): QuestResult {
  const active = world.quest.active();
  if (!active) return { ok: false, reason: '今天没有待办的委托' };

  const t = active.template;
  // 主人拍板：告示板只读，必须走到发布委托的邻居跟前交差。
  if (npcId !== t.npcId) {
    return { ok: false, reason: `这份委托要交给${requireNpc(t.npcId).name}` };
  }
  const have = world.inventory.countOf(t.itemId);
  if (have < t.qty) {
    const item = requireItem(t.itemId);
    return { ok: false, reason: `${item.name}不够（现有 ${have}，要 ${t.qty}）` };
  }

  const removed = world.inventory.remove(t.itemId, t.qty);
  if (!removed.ok) return { ok: false, reason: removed.reason };

  world.economy.gain(t.rewardMoney);
  const rel = world.relation.gain(t.npcId, t.rewardRelation);
  world.quest.markFulfilled();
  world.bus.emit('quest:fulfilled', {
    questId: t.id,
    npcId: t.npcId,
    itemId: t.itemId,
    qty: t.qty,
    rewardMoney: t.rewardMoney,
    rewardRelation: t.rewardRelation,
    leveledUp: rel.leveledUp,
  });
  saveNow(world);
  return {
    ok: true,
    questId: t.id,
    npcId: t.npcId,
    itemId: t.itemId,
    qty: t.qty,
    rewardMoney: t.rewardMoney,
    rewardRelation: t.rewardRelation,
    leveledUp: rel.leveledUp,
    stageName: rel.stageName,
  };
}

/**
 * 开始新的一局。
 * 按当前节气发放一批适播种子 —— 否则玩家开局无种可播，
 * 只能先去货郎那儿买，第一分钟就被卡在界面之外。
 */
export function startNewGame(world: GameWorld): void {
  world.time.reset();
  world.inventory.clear();
  world.economy.reset();
  world.relation.reset();
  world.hotbar.reset();
  world.farm.reset();
  world.facility.reset(world.time.currentDay);
  world.collection.clear();
  world.delivery.reset();
  world.quest.reset();
  world.skill.clear();
  world.story.reset();
  world.npcSchedule.reset();
  world.npcMemory.reset();
  world.fishJournal.reset();
  world.festivalState.reset();
  world.animal.reset();
  world.feeder.reset();
  resetPlayerPos();
  flags.waterwheel = false;
  world.farm.autoWater = false;
  world.inventory.restoreBonus(0);
  upgrades.watering = false;
  upgrades.hoe = false;
  upgrades.sickle = false;
  upgrades.axe = false;

  const starter = CROPS.find((c) => c.sowSeason === world.time.currentSeason.id);
  if (starter) world.inventory.add(seedId(starter.id), STARTER_SEED_COUNT);
  world.hotbar.ensureValid(world.inventory);
}

/** 汇总当前全部状态为一份可存档快照 */
export function takeSnapshot(world: GameWorld): SaveSnapshot {
  return {
    day: world.time.currentDay,
    money: world.economy.money,
    speed: world.time.speed,
    dayElapsedMs: world.time.dayElapsedMs,
    inventory: world.inventory.toJSON(),
    relations: world.relation.toJSON(),
    farm: world.farm.toJSON(),
    player: { x: playerPos.x, y: playerPos.y },
    waterwheel: flags.waterwheel,
    bagSlots: world.inventory.bonusSlotsUsed,
    wateringCan: upgrades.watering,
    hoeCan: upgrades.hoe,
    sickleCan: upgrades.sickle,
    axeCan: upgrades.axe,
    facility: world.facility.toJSON(),
    collection: world.collection.toJSON(),
    delivery: world.delivery.toJSON(),
    quest: world.quest.toJSON() ?? undefined,
    skills: world.skill.toJSON(),
    story: world.story.toJSON(),
    memories: world.npcMemory.toJSON(),
    fishJournal: world.fishJournal.toJSON(),
    festival: world.festivalState.toJSON(),
    animals: world.animal.toJSON(),
    feeder: world.feeder.toJSON(),
  };
}

/** 立即存档，并把埋点一并落盘 */
export function saveNow(world: GameWorld): boolean {
  const ok = world.save.save(takeSnapshot(world));
  world.analytics.flush();
  return ok;
}

/**
 * 读档；没有可用存档则开新局，并广播一次 `session:start`。
 *
 * 为什么要包一层：会话起点的广播必须在**开局状态全部就位之后**。
 * 若放在重启流程的开头，埋点里那条 session:start 会早于农田重置，
 * 与 `save:cleared` 曾经踩过的坑是同一类 —— 收到通知的一方读到的还是旧世界。
 * 这里等内层全部返回再发，零点与状态天然对齐。
 *
 * @returns 'loaded' 表示这次是接着上次玩，'new' 表示是新开的一局
 */
export function loadOrStartNew(world: GameWorld): 'loaded' | 'new' {
  // 「有没有行为数据」必须在开局**之前**问。
  // startNewGame 本身就会触发一批系统广播（货币重置、背包清空……），
  // 等到之后再问，答案永远是「有数据」，零点就再也不会落了。
  const freshMachine = world.analytics.size === 0;

  const mode = loadOrStartNewInner(world);

  // 只在「本机还没有任何行为数据」时落零点。
  //
  // 为什么要加这个条件：刷新页面时 loadOrStartNew 会被再调一次，
  // 若无条件广播，零点就跟着往后挪到刷新那一刻，
  // 于是**刷新前那一整段行为会被排除在统计之外** —— 完成率掉回 0、
  // 首次播种耗时变 null，而画面上一切正常，看不出哪里出了错。
  // 中途刷新是同一场会话的继续，不是新会话的开始。
  //
  // 真正的「新会话」有两个明确的起点：首次进入（存储里还什么都没有），
  // 以及清档重开 / 面板上的「清空数据」——它们都会显式广播。
  if (freshMachine) emitSessionStart(world.bus, mode === 'new');
  return mode;
}

/**
 * 广播一次会话起点。
 *
 * 不写成 loadOrStartNew 的内联代码，是因为它有第二个调用方：
 * 指标面板上的「清空数据」—— 主持人换被试之前清干净之后，
 * 新被试的零点必须重新落一次，否则他的「首次播种耗时」会从
 * 上一位被试的开局算起，凭空多出几分钟。
 */
export function emitSessionStart(bus: EventBus, firstVisit: boolean): void {
  bus.emit('session:start', { at: Date.now(), firstVisit, viewport: readViewport() });
}

/** 视口尺寸。Node 环境下 innerWidth 不存在，返回 0 而不是 NaN */
function readViewport(): { w: number; h: number } {
  const w = (globalThis as { innerWidth?: unknown }).innerWidth;
  const h = (globalThis as { innerHeight?: unknown }).innerHeight;
  return {
    w: typeof w === 'number' && Number.isFinite(w) ? w : 0,
    h: typeof h === 'number' && Number.isFinite(h) ? h : 0,
  };
}

/** 真正的读档 / 开局逻辑 */
function loadOrStartNewInner(world: GameWorld): 'loaded' | 'new' {
  const data = world.save.load();
  if (!data) {
    startNewGame(world);
    return 'new';
  }

  world.time.setDay(data.day);
  world.time.restoreTiming(
    (data.speed ?? DEFAULT_SPEED_MINUTES) as TimeSpeedMinutes,
    data.dayElapsedMs ?? 0,
  );
  world.economy.load({ money: data.money });
  world.inventory.load(data.inventory);
  world.relation.load(data.relations);
  const farmOk = world.farm.load(data.farm);

  // 农田尺寸对不上说明存档来自另一个网格配置，此时 farm.load 内部已退回新局；
  // 但其余系统仍带着旧数据，继续玩会出现「第 20 日却一块地都没锄」的错位，
  // 因此整体重开。
  if (!farmOk) {
    startNewGame(world);
    return 'new';
  }

  world.hotbar.ensureValid(world.inventory);

  // 恢复角色位置。旧存档没有 player 字段（迁移）或数值非法 → 回出生点
  if (
    data.player &&
    Number.isFinite(data.player.x) &&
    Number.isFinite(data.player.y)
  ) {
    playerPos.x = data.player.x;
    playerPos.y = data.player.y;
  } else {
    resetPlayerPos();
  }

  // 恢复水车旗帜（旧存档无此字段 = 未修）
  flags.waterwheel = data.waterwheel === true;
  world.farm.autoWater = flags.waterwheel;

  // 恢复制造成果：背包扩容与工具升级（需求 13）
  world.inventory.restoreBonus(data.bagSlots ?? 0);
  upgrades.watering = data.wateringCan === true;
  upgrades.hoe = data.hoeCan === true;
  upgrades.sickle = data.sickleCan === true;
  upgrades.axe = data.axeCan === true;

  // 恢复设施当日次数。**必须传当天的日期**：存档里的 day 与当前日不一致时
  // 说明这份计数属于上一天，直接按「今天还没用过」处理
  world.facility.load(data.facility, world.time.currentDay);
  // 恢复图鉴收集与累计收入（旧档缺省 = 空图鉴、0 收入）
  world.collection.load(data.collection);
  // 恢复出货箱暂存（旧档缺省 = 空箱）
  world.delivery.load(data.delivery?.pending);
  // 恢复当日委托；日期对不上则按当天重新挂出（旧档缺省 = 新刷一条）
  world.quest.load(data.quest, world.time.currentDay);
  // 恢复四条技能线累计经验（旧档缺省 = 全 0 级）
  world.skill.load(data.skills);
  // 恢复剧情篇章 / 节点 / 事件（旧档缺省 = 首幕、空节点空事件）
  world.story.load(data.story);
  // 恢复各 NPC 记忆（旧档缺省 = 空记忆）
  world.npcMemory.load(data.memories);
  // 恢复鱼图鉴（旧档缺省 = 空图鉴）
  world.fishJournal.load(data.fishJournal);
  // 恢复节气活动 / 宴席状态（旧档缺省 = 空）
  world.festivalState.load(data.festival);
  // 恢复畜牧状态（旧档缺省 = 按初始档案重建；日期对不上按当天重算）
  world.animal.load(data.animals, world.time.currentDay);
  // 恢复食槽存量（旧档缺省 = 空槽）
  world.feeder.load(data.feeder);
  return 'loaded';
}

/**
 * 推进一个游戏日。
 *
 * 放在这里而不是放在场景里，是因为它现在有**两个入口**：底部工具栏的「下一天」按钮
 * 与（历史遗留的）快捷键。若逻辑留在 FarmScene，界面层的按钮就得反向指挥场景层，
 * 变成「UI 让场景干活」这种别扭的依赖。收进编排层后，两处入口共用同一份实现，
 * 提示文案也只有一处，不会出现两边说法不一致。
 *
 * @returns ok=false 表示已经到最后一天，本次未推进
 */
export function advanceOneDay(world: GameWorld): { ok: boolean; day: number } {
  if (isFinalDay(world.time.currentDay)) {
    world.bus.emit('ui:message', { text: '已到秋分，本年结束', kind: 'warn' });
    return { ok: false, day: world.time.currentDay };
  }

  const prevSeason = world.time.currentSeason;
  world.time.advanceDayManually();
  // 枯萎检测由 FarmSystem 订阅 time:changed 自动完成（见 farmSystem 构造），
  // 手动与自动计时两条推进路径行为一致，这里不再显式调用。
  saveNow(world);

  const season = world.time.currentSeason;
  if (season.id !== prevSeason.id) {
    // 换季提示带上农谚 —— 世界状态回声（D 组决策）：
    // 让「时间在流动」由画面色温与这句话共同说明，而不是只靠日期数字。
    world.bus.emit('ui:message', {
      text: `${season.name}到了 · ${season.proverb}`,
      kind: 'success',
    });
  } else {
    world.bus.emit('ui:message', {
      text: `第 ${world.time.currentDay} 日 · ${season.name}`,
      kind: 'info',
    });
  }

  if (isFinalDay(world.time.currentDay)) {
    // 到秋分：弹出丰收宴结算。用独立事件而不是直接在这里开界面，
    // 让「到了终局」这个判定留在编排层（可单测），开界面是界面层的事。
    world.bus.emit('festival:begin', {});
  }

  return { ok: true, day: world.time.currentDay };
}

/**
 * 清档并重开（2026-10-09 语义变更）。
 *
 * 原来是「把旧档整个删掉、世界归零重来」。现在改为**另开一个平行时空**：
 * 旧时空的进度全部保留，玩家等于在平行世界里再玩一局。
 * 这正是用户要的「取消清档重开、改成多平行时空存档」。
 *
 * 命名由 UI（时空管理面板）收集；这里给一个默认名兜底，确保从节日结算
 * 点「明年再来」这类无 UI 的路径进来也不会因为没名字而失败。
 *
 * 注意最后广播 `slot:entered`（而不是旧的 `game:restarted`）：
 * 它在全部系统重置完毕后才发，画面重绘与新数据对齐。
 */
export function restartGame(world: GameWorld): void {
  const r = createNewSlot(world, defaultSlotName(world));
  if (!r.ok) {
    world.bus.emit('ui:message', { text: r.reason, kind: 'warn' });
  }
}

/** 新时空的默认名：「小院 N」，N 随现有时空数递增；玩家可在管理里改名 */
function defaultSlotName(world: GameWorld): string {
  return `小院 ${world.save.listSlots().length + 1}`;
}

/**
 * 启动决策（FarmScene.create 入口）：进游戏时以哪份数据跑起来。
 *
 * - 一个时空都没有 → 自动建第一个「初来小院」并开新局（避免黑屏无世界可画）
 * - 有时空 → 进入上次激活的那个；没有激活记录就进第一个
 *
 * 「是否再弹时空选择列表」由 UI 决定（时空数 ≥ 2 才弹），不在此函数里。
 */
export function startupBoot(world: GameWorld): 'loaded' | 'new' {
  const slots = world.save.listSlots();
  if (slots.length === 0) {
    const r = world.save.createSlot('初来小院');
    if (!r.ok) return loadOrStartNew(world);
    startNewGame(world);
    saveNow(world);
    // 首次打开：埋点机器是空的，落会话零点
    emitSessionStart(world.bus, true);
    return 'new';
  }
  const target = world.save.activeSlot ?? slots[0].id;
  return enterSlot(world, target);
}

/**
 * 进入指定时空：设为激活槽，按它的存档读档或新开，然后广播 `slot:entered`
 * 让画面（地块/杂物/角色位置/节气色）整体重绘到新时空的状态。
 *
 * 切到「已存在的时空」不重落会话零点 —— 那是玩家自己的另一条进度线，
 * 不是新被试。新时空诞生时的零点落在 createNewSlot 里。
 */
export function enterSlot(world: GameWorld, slotId: string): 'loaded' | 'new' {
  if (!world.save.setActiveSlot(slotId)) {
    const rest = world.save.listSlots();
    if (rest.length === 0) return startupBoot(world);
    world.save.setActiveSlot(rest[0].id);
    slotId = rest[0].id;
  }
  const mode = loadOrStartNewInner(world);
  world.bus.emit('slot:entered', { slotId, day: world.time.currentDay });
  return mode;
}

/**
 * 创建一个新平行时空并立刻进入它。
 * 名字为空 / 超长 / 槽位已满时失败，原因直接给界面展示。
 */
export function createNewSlot(
  world: GameWorld,
  name: string,
): { ok: true; slotId: string } | { ok: false; reason: string } {
  const r = world.save.createSlot(name);
  if (!r.ok) return r;
  startNewGame(world);
  saveNow(world);
  // 新时空 = 新的一局：重落会话零点，否则「首次播种耗时」会从上一条时空算起
  emitSessionStart(world.bus, true);
  world.bus.emit('slot:entered', { slotId: r.slot.id, day: world.time.currentDay });
  return { ok: true, slotId: r.slot.id };
}

/**
 * 二周目继承开局（NG+）：在全新平行时空的基础上，从当前母局带走三样东西 ——
 *  ① 一半金钱（向下取整，叠在新局启动资金之上）；
 *  ② 背包里全部种子（与新局赠送的当季种子叠加）；
 *  ③ 已制造的工具升级（大号水壶 / 宽刃锄头 / 宽刃镰刀 / 锋利斧头）。
 *
 * 其余一律不继承：地块与作物、动物、设施当日次数与再生状态、图鉴成就、技能经验、
 * 剧情 / NPC 记忆 / 鱼图鉴、宴席状态、关系好感、出货箱暂存、委托、食槽存量、水车旗帜、
 * 背包扩容格数、非种子存货、角色位置，全部回到新局初始态。
 *
 * 母局进度保留在原槽，不被抹掉；新槽是普通存档，不记录母局引用。
 */
export function createNewGamePlusSlot(
  world: GameWorld,
  name: string,
): { ok: true; slotId: string } | { ok: false; reason: string } {
  // 必须在重置之前采集母局遗产：startNewGame 一清空背包 / 金钱 / 升级，就什么都带不走
  const legacy = {
    money: world.economy.money,
    seeds: world.inventory.seeds().map((s) => ({ ...s })),
    upgrades: { ...upgrades },
  };

  const r = world.save.createSlot(name);
  if (!r.ok) return r;

  startNewGame(world);

  // ① 一半金钱；不足 1 文则不带（gain 本身也只收正数）
  const legacyMoney = Math.floor(legacy.money * MONEY_LEGACY_RATIO);
  if (legacyMoney > 0) world.economy.gain(legacyMoney);

  // ② 母局种子逐条带入；背包满 / 堆叠上限失败就跳过该条，不阻塞开局
  for (const seed of legacy.seeds) {
    world.inventory.add(seed.itemId, seed.count);
  }

  // ③ 已造的工具升级保留（startNewGame 已把四项全置 false，这里按母局覆盖回来）
  upgrades.watering = legacy.upgrades.watering;
  upgrades.hoe = legacy.upgrades.hoe;
  upgrades.sickle = legacy.upgrades.sickle;
  upgrades.axe = legacy.upgrades.axe;

  world.hotbar.ensureValid(world.inventory);
  saveNow(world);
  // 与 createNewSlot 同一口径：新时空诞生重落会话零点
  emitSessionStart(world.bus, true);
  world.bus.emit('slot:entered', { slotId: r.slot.id, day: world.time.currentDay });
  return { ok: true, slotId: r.slot.id };
}

/**
 * 删除一个时空（连同它的进度一起抹掉）。
 * 若删的正是当前在玩的时空：内存里的世界状态已经不属于任何存档，
 * 必须立刻切走 —— 有剩余时空就进第一个，删空了就再建一个，绝不留黑屏。
 */
export function deleteSlotById(world: GameWorld, slotId: string): void {
  const wasActive = world.save.activeSlot === slotId;
  // 🔴 埋点要在**删除之前**清（2026-10-16）。
  //
  // 先删再清会漏：`deleteSlot` 之后紧接着 `enterSlot` 会 `startNewGame`，
  // 那一串重置广播（money:changed / inventory:changed …）产生的记录
  // 会被打上「当时还残留的 activeSlot」—— 也就是刚被删掉的那个 id。
  // 于是 clearSlot 在它们之前跑完了，这十几条新记录反而留下来，
  // 变成挂在**已删除时空**名下的脏数据（实测 11 条）。
  // 放在最前面：先清干净，再删槽、再进下一个时空，新记录自然归到新时空。
  world.analytics.clearSlot(slotId);
  world.save.deleteSlot(slotId);
  if (!wasActive) return;

  const rest = world.save.listSlots();
  if (rest.length === 0) {
    createNewSlot(world, '初来小院');
  } else {
    enterSlot(world, rest[0].id);
  }
}

/** 重命名一个时空（改名不影响进度） */
export function renameSlotById(world: GameWorld, slotId: string, name: string): boolean {
  return world.save.renameSlot(slotId, name);
}
