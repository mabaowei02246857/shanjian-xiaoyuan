import { bus } from './bus';
import { AnalyticsSystem } from './systems/analyticsSystem';
import { AnimalSystem } from './systems/animalSystem';
import { EconomySystem } from './systems/economySystem';
import { FacilitySystem } from './systems/facilitySystem';
import { FarmSystem, FARM_COLS, FARM_ROWS } from './systems/farmSystem';
import { DOOR_PORTALS } from './data/portals';
import { STORY_ACTS, actForSeason } from './data/story';
import { HotbarSystem } from './systems/hotbarSystem';
import { InventorySystem } from './systems/inventorySystem';
import { RelationSystem } from './systems/relationSystem';
import { QuestSystem } from './systems/questSystem';
import { WeatherSystem } from './systems/weatherSystem';
import { SkillSystem } from './systems/skillSystem';
import { StorySystem } from './systems/storySystem';
import { NpcScheduleSystem } from './systems/npcScheduleSystem';
import { NpcMemorySystem } from './systems/npcMemorySystem';
import { FishJournalSystem } from './systems/fishJournalSystem';
import { FestivalStateSystem } from './systems/festivalStateSystem';
import { SaveSystem } from './systems/saveSystem';
import { createDefaultStore } from './systems/storage';
import { TimeSystem } from './systems/timeSystem';
import {
  advanceOneDay as sessionAdvanceOneDay,
  buyAnimal as sessionBuyAnimal,
  buyBait as sessionBuyBait,
  buybackFromNpc as sessionBuyback,
  buybackQty as sessionBuybackQty,
  buyFertilizer as sessionBuyFertilizer,
  buyMaterialPack as sessionBuyMaterialPack,
  collectAnimalProduct as sessionCollectAnimal,
  createNewGamePlusSlot as sessionCreateNewPlusSlot,
  createNewSlot as sessionCreateNewSlot,
  deleteSlotById as sessionDeleteSlot,
  enterSlot as sessionEnterSlot,
  expandBarn as sessionExpandBarn,
  feedAnimalsFromTrough as sessionFeedFromTrough,
  fulfillQuest as sessionFulfillQuest,
  giftToNpc as sessionGift,
  loadOrStartNew as sessionLoadOrStartNew,
  renameSlotById as sessionRenameSlot,
  repairWaterwheel as sessionRepairWaterwheel,
  restartGame as sessionRestartGame,
  sellAnimal as sessionSellAnimal,
  saveNow as sessionSaveNow,
  startupBoot as sessionStartupBoot,
  startNewGame as sessionStartNewGame,
  addFeedToTrough as sessionAddFeedToTrough,
  takeSnapshot,
} from './session';
import { AudioSettings } from './systems/audioSettings';
import { CollectionSystem } from './systems/collectionSystem';
import { CraftSystem } from './systems/craftSystem';
import { DeliverySystem } from './systems/deliverySystem';
import { FeederSystem } from './systems/feederSystem';
import { flags, upgrades } from './session';
import type { GameWorld, GiftResult, QuestResult } from './session';
import type { SpeciesId } from './data/animals';
import type { MaterialPackKind } from './data/services';

/**
 * 装配层：在模块加载时创建全局唯一的系统实例。
 *
 * 场景层从这里取得系统，避免各场景各自 new 出一份互不相通的状态。
 * 埋点系统的实例化本身就是「挂载」动作 —— 它只订阅事件，不需要
 * 玩法代码做任何配合（约束三）。
 *
 * 流程表 2.2 要求的六个系统模块在这里全部就位：
 *   时间 timeSystem · 作物 cropSystem（纯函数，无实例）· 背包 inventorySystem
 *   经济 economySystem · 关系 relationSystem · 存档 saveSystem
 * 另有三个辅助模块（农田 farmSystem / 工具栏选中态 hotbarSystem / 埋点 analyticsSystem），
 * 它们同样位于系统层、同样不依赖 Phaser。
 *
 * 开局与存读档的编排放在 `session.ts`：那部分逻辑顺序敏感、需要单测，
 * 本文件只负责把单例绑上去。
 */

/** 存储：浏览器用 localStorage，Node 或隐私模式自动退回内存实现 */
const store = createDefaultStore();

const time = new TimeSystem(bus);
const inventory = new InventorySystem(bus);
const economy = new EconomySystem(bus, inventory);
const relation = new RelationSystem(bus);
const hotbar = new HotbarSystem(bus);
/** 门洞那一格 + 门正下方那一格：门扇画在这两格上，杂物不能长上去（不然一丛草糊在门中间，看不出门开没开） */
const DOOR_FRONT_CELLS = DOOR_PORTALS.filter((p) => p.kind === 'door').flatMap((p) => [p.cell, p.front]);

/** 技能（B5）：监听既有玩法事件累计耕种/觅食/钓鱼/社交经验，跨档广播升级。先于 farm/facility 创建，便于把只读视图注入二者做被动提效 */
const skill = new SkillSystem(bus);

const farm = new FarmSystem(bus, time, inventory, FARM_COLS, FARM_ROWS, DOOR_FRONT_CELLS, skill);
const save = new SaveSystem(bus, store);

/**
 * 埋点最后创建。
 * 它只订阅事件，创建时机决定它从哪一刻开始采集 ——
 * 放在最后意味着不会把各系统构造时的初始广播也记进去，
 * 数据集里留下的才是真正的玩法行为。
 */
// slotId 注入：埋点按平行时空隔离（2026-10-16）。
// 必须在 save 之后 —— 这里只取函数引用，实际调用发生在运行时。
const analytics = new AnalyticsSystem(bus, store, {
  slotId: () => save.activeSlot,
});

// 背包一变就校正选中态：避免出现「选中了一个已经用完的种子，点不动地」的卡壳感
bus.on('inventory:changed', () => hotbar.ensureValid(inventory));

/** 全局唯一的系统集合 */
/** 音量设置（需求 9）：跨场景持久，界面与播放器都读它 */
const audio = new AudioSettings(bus, store);

/** 制造系统（需求 13）：材料校验 + 原子结算，界面只调它的 check/craft */
const craft = new CraftSystem({ bus, inventory, upgrades });

/**
 * 设施系统（2026-10-01）：东侧六处新地块的结算。
 * 与其他系统一样在装配层创建，场景层只从这里取用。
 */
const facility = new FacilitySystem(bus, time, inventory, upgrades, skill);

/** 图鉴与成就（A7）：只订阅背包/金钱事件，收集集合与累计收入随存档往返 */
const collection = new CollectionSystem(bus);

/** 出货箱（A6）：收成暂存隔夜结算，复用背包/经济/时间系统 */
const delivery = new DeliverySystem(bus, time, inventory, economy);

/** 村民委托（A5）：当日确定性委托与交差状态，跨日自动刷新 */
const quest = new QuestSystem(bus, time);

/** 天气（B1）：日期纯派生晴/阴/雨，广播 weather:changed；雨天自动浇水由农田系统判 */
const weather = new WeatherSystem(bus, time);

/** 剧情篇章 / 节点 / 一次性事件（v2 StoryState） */
const story = new StorySystem(bus);
/** NPC 日程解析（v2 NpcSchedule，纯派生不持久化） */
const npcSchedule = new NpcScheduleSystem(bus);
/** 各 NPC 最近互动记忆（v2 NpcMemory） */
const npcMemory = new NpcMemorySystem(bus);
/** 鱼图鉴：发现记录与最佳尺寸（v2 FishJournal） */
const fishJournal = new FishJournalSystem(bus);
/** 节气活动 / 宴席状态（v2 FestivalState） */
const festivalState = new FestivalStateSystem(bus);
/** 畜牧（B3）：鸡 / 猪 / 牛的心情、投喂与当日产出配额 */
const animal = new AnimalSystem(bus, time);
/** 栏内食槽（B3 阶段 2）：存放草料 / 精饲料，牲口自行取食 */
const feeder = new FeederSystem(bus);

const world: GameWorld = { bus, time, inventory, economy, relation, hotbar, farm, save, analytics, facility, collection, delivery, quest, weather, skill, story, npcSchedule, npcMemory, fishJournal, festivalState, animal, feeder };

// 篇章按节气自动推进（完备化⑤）：跨日进入新节气落到对应篇章；只向前不回退，
// 同篇重复 setAct 由 StorySystem 幂等忽略。过渡台词由场景监听 story:actChanged 播出。
bus.on('time:changed', (p) => {
  const nextAct = actForSeason(p.season);
  const curIdx = STORY_ACTS.findIndex((a) => a.id === story.currentAct());
  const nextIdx = STORY_ACTS.findIndex((a) => a.id === nextAct);
  if (nextIdx > curIdx) story.setAct(nextAct);
});

export { analytics, audio, bus, collection, craft, delivery, economy, facility, farm, flags, feeder, hotbar, inventory, quest, relation, save, store, time, upgrades, weather, skill, world, story, npcSchedule, npcMemory, fishJournal, festivalState, animal };

/** 开始新的一局（发放初始种子） */
export const startNewGame = (): void => sessionStartNewGame(world);

/** 立即存档 */
export const saveNow = (): boolean => sessionSaveNow(world);

/** 读档；没有存档则开新局（按当前激活槽） */
export const loadOrStartNew = (): 'loaded' | 'new' => sessionLoadOrStartNew(world);

/** 启动决策：没有时空就建第一个，否则进入上次激活的时空 */
export const startupBoot = (): 'loaded' | 'new' => sessionStartupBoot(world);

/** 推进一个游戏日（界面按钮与快捷键共用这一份实现） */
export const advanceOneDay = (): { ok: boolean; day: number } => sessionAdvanceOneDay(world);

/** 另开一个平行时空（旧时空全部保留，默认命名，可后续改名） */
export const restartGame = (): void => sessionRestartGame(world);

/** 切换到指定时空并重绘世界 */
export const enterSlot = (slotId: string): 'loaded' | 'new' => sessionEnterSlot(world, slotId);

/** 创建新时空并进入；失败返回原因 */
export const createNewSlot = (name: string) => sessionCreateNewSlot(world, name);

/** 二周目继承开局：带一半金钱、全部种子与已造工具升级开一个新时空；失败返回原因 */
export const createNewGamePlusSlot = (name: string) => sessionCreateNewPlusSlot(world, name);

/** 删除指定时空；删的是当前时空会自动切走 */
export const deleteSlotById = (slotId: string): void => sessionDeleteSlot(world, slotId);

/** 重命名时空 */
export const renameSlotById = (slotId: string, name: string): boolean => sessionRenameSlot(world, slotId, name);

/** 邻居服务：卖给阿云（高价收购当天紧俏作物） */
export const buybackFromNpc = () => sessionBuyback(world, world.time.currentDay);

/** 摊位高价收购：按指定份数卖给阿云（紧俏作物、1.5 倍溢价、单次限量） */
export const buybackQty = (qty: number) => sessionBuybackQty(world, world.time.currentDay, qty);

/** 邻居服务：请陈伯修水车（终局条件之三） */
export const repairWaterwheel = () => sessionRepairWaterwheel(world);

/** 邻居服务：向小满买鱼饵 */
export const buyBait = (qty = 1) => sessionBuyBait(world, qty);

/** 摊位服务：买肥料（提质消耗品） */
export const buyFertilizer = (qty = 1) => sessionBuyFertilizer(world, qty);

/** 摊位服务：买木料 / 石料补给包 / 草料 */
export const buyMaterialPack = (kind: MaterialPackKind) => sessionBuyMaterialPack(world, kind);

/** 畜牧（阶段 3）：添购一只牲口 */
export const buyAnimal = (species: SpeciesId) => sessionBuyAnimal(world, species);
/** 畜牧（阶段 3）：扩某一物种棚舍容量 */
export const expandBarn = (species: SpeciesId) => sessionExpandBarn(world, species);

/** 邻居服务：向某位 NPC 送一份收成（A4） */
export const giftToNpc = (npcId: string, itemId: string): GiftResult => sessionGift(world, npcId, itemId);

/** 畜牧（B3 阶段 2）：往食槽放一份料（先草料后精饲料） */
export const addFeedToTrough = () => sessionAddFeedToTrough(world);
/** 畜牧：槽里有料时让今日未喂的在栏牲口依次来吃 */
export const feedAnimalsFromTrough = () => sessionFeedFromTrough(world);
/** 畜牧：收一只牲口当日产物入包 */
export const collectAnimalProduct = (animalId: string) => sessionCollectAnimal(world, animalId);
/** 畜牧：卖掉一只在栏牲口并入账 */
export const sellAnimal = (animalId: string) => sessionSellAnimal(world, animalId);

/** 告示板：走到发布委托的邻居跟前交差（A5） */
export const fulfillQuest = (npcId: string): QuestResult => sessionFulfillQuest(world, npcId);

/** 当前状态的可存档快照（供调试面板与导出使用） */
export const snapshot = () => takeSnapshot(world);
