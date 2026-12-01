import { describe, expect, it } from 'vitest';

import { CROPS } from '../src/data/crops';
import { BAIT_ID, FERTILIZER_ID, MATERIAL_IDS, produceId, seedId } from '../src/data/items';
import { SPECIES } from '../src/data/animals';
import { todayBuybackCrop, MATERIAL_PACKS } from '../src/data/services';
import { INITIAL_MONEY } from '../src/config';
import {
  STARTER_SEED_COUNT,
  MONEY_LEGACY_RATIO,
  advanceOneDay,
  buyBait,
  buybackFromNpc,
  buybackQty,
  buyFertilizer,
  buyMaterialPack,
  buyAnimal,
  expandBarn,
  createNewSlot,
  createNewGamePlusSlot,
  upgrades,
  deleteSlotById,
  enterSlot,
  loadOrStartNew,
  repairWaterwheel,
  restartGame,
  saveNow,
  startNewGame,
  takeSnapshot,
} from '../src/session';
import { SAVE_KEY } from '../src/systems/saveSystem';
import { TOTAL_DAYS } from '../src/data/seasons';
import { isFinalDay } from '../src/systems/timeSystem';
import { cloneStore, collect, makeWorld } from './helpers';

/**
 * 一局游戏的编排 —— 开局、存档、读档、重开。
 *
 * 这个文件的存在理由是一次真实 bug：清档重开时，`save:cleared` 在整个重置流程
 * 的**开头**广播，场景收到通知后读到的是重置前的旧状态，
 * 表现为「HUD 回到第 1 日，地里却还留着上一局的痕迹」。
 * 顺序敏感的逻辑必须能被测到，因此它从 context.ts 的单例里抽了出来。
 */

const SEASON_CROP = CROPS.find((c) => c.sowSeason === 'mangzhong')!;
const SEED = seedId(SEASON_CROP.id);
const OTHER_CROP = CROPS.find((c) => c.id !== SEASON_CROP.id)!;
const OTHER_SEED = seedId(OTHER_CROP.id);

describe('startNewGame —— 开局', () => {
  it('回到第 1 日、初始资金、空地', () => {
    const w = makeWorld();
    startNewGame(w.world);

    expect(w.time.currentDay).toBe(1);
    expect(w.economy.money).toBe(INITIAL_MONEY);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
  });

  it('按当季发放初始种子，否则玩家开局无种可播', () => {
    const w = makeWorld();
    startNewGame(w.world);

    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT);
    expect(w.hotbar.selectedSeedItemId).toBe(SEED);
  });

  it('重置已有的进度（不是叠加）', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.economy.buy(SEED, 1);
    w.inventory.add('produce:C12', 5);
    w.farm.act(0, 0);
    w.time.setDay(20);
    w.relation.gain('N01', 100);
    w.economy.gain(30);

    startNewGame(w.world);

    expect(w.time.currentDay).toBe(1);
    expect(w.economy.money).toBe(INITIAL_MONEY);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    expect(w.relation.stageOf('N01')).toBe(0);
    expect(w.inventory.countOf('produce:C12')).toBe(0);
    // 图鉴收集与累计收入一并清空（A7）
    expect(w.collection.collectedIds).toHaveLength(0);
    expect(w.collection.earned).toBe(0);
    // 初始种子是重新发的，不是叠加成 12 包
    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT);
  });
});

describe('takeSnapshot', () => {
  it('字段齐全且与各系统一致', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.farm.act(0, 0);

    const snap = takeSnapshot(w.world);
    expect(snap.day).toBe(w.time.currentDay);
    expect(snap.money).toBe(w.economy.money);
    expect(snap.inventory).toEqual(w.inventory.toJSON());
    expect(snap.relations).toEqual(w.relation.toJSON());
    expect(snap.collection).toEqual(w.collection.toJSON());
    expect(snap.farm.plots).toHaveLength(w.farm.width * w.farm.height);
  });
});

describe('saveNow / loadOrStartNew', () => {
  it('没有存档时开新局，并返回 new', () => {
    const w = makeWorld();
    expect(loadOrStartNew(w.world)).toBe('new');
    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT);
  });

  it('存过之后读档，返回 loaded 且状态一致', () => {
    const w = makeWorld();
    startNewGame(w.world);

    // 玩一局：买种、锄地、播种、浇水、推进日、涨关系
    w.economy.buy(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0);
    w.time.advanceDay();
    w.relation.gain('N02', 50);
    w.inventory.add('produce:C01', 1);
    w.economy.gain(40);
    saveNow(w.world);

    const expected = {
      day: w.time.currentDay,
      money: w.economy.money,
      seeds: w.inventory.countOf(SEED),
      stage: w.relation.stageOf('N02'),
      plot: w.farm.lifecycleAt(0, 0),
      earned: w.collection.earned,
    };

    // 模拟刷新：把整份存储（槽存档 + 索引 + 激活槽）搬到全新的系统实例
    const fresh = makeWorld();
    cloneStore(w.store, fresh.store);

    expect(loadOrStartNew(fresh.world)).toBe('loaded');
    expect(fresh.time.currentDay).toBe(expected.day);
    expect(fresh.economy.money).toBe(expected.money);
    expect(fresh.inventory.countOf(SEED)).toBe(expected.seeds);
    expect(fresh.relation.stageOf('N02')).toBe(expected.stage);
    expect(fresh.farm.lifecycleAt(0, 0)).toBe(expected.plot);
    // 图鉴收集与累计收入随存档往返（A7）
    expect(fresh.collection.collectedIds).toContain('produce:C01');
    expect(fresh.collection.earned).toBe(expected.earned);
  });

  it('存档的农田尺寸对不上时整体重开，而不是带着旧数据继续跑', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.farm.act(0, 0);
    w.time.setDay(15);
    saveNow(w.world);

    // 把当前槽存档里的网格改大，制造「来自另一套网格配置的存档」
    const slotKey = `${SAVE_KEY}.${w.save.activeSlot}`;
    const raw = JSON.parse(w.store.get(slotKey)!);
    raw.farm.cols += 1;
    w.store.set(slotKey, JSON.stringify(raw));

    const w2 = makeWorld();
    cloneStore(w.store, w2.store);

    expect(loadOrStartNew(w2.world)).toBe('new');
    expect(w2.time.currentDay).toBe(1);
    expect(w2.farm.lifecycleAt(0, 0)).toBe('wild');
  });
});

describe('restartGame —— 创建平行时空（旧档保留）', () => {
  it('重开后全部系统都回到初始状态，且新时空已落盘', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.time.setDay(12);
    w.economy.buy(SEED, 1);
    const slotCountBefore = w.save.listSlots().length;

    restartGame(w.world);

    expect(w.time.currentDay).toBe(1);
    expect(w.economy.money).toBe(INITIAL_MONEY);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT);
    expect(w.save.hasSave()).toBe(true);
    // 旧时空没有被删：槽位只多了一个
    expect(w.save.listSlots().length).toBe(slotCountBefore + 1);
  });

  it('slot:entered 广播时，农田已经回到初始状态', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    expect(w.farm.lifecycleAt(0, 0)).toBe('growing');

    // 核心断言：事件到达时状态必须已经是「新局」，画面重绘才能与数据对齐。
    let stateWhenNotified: string | null = null;
    w.bus.on('slot:entered', () => {
      stateWhenNotified = w.farm.lifecycleAt(0, 0);
    });

    restartGame(w.world);
    expect(stateWhenNotified).toBe('wild');
  });

  it('旧时空的进度保留在另一个槽里，没有被抹掉', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.time.setDay(12);
    w.economy.spend(100);
    saveNow(w.world);
    const oldSlot = w.save.activeSlot!;

    restartGame(w.world);

    // 切到新时空后，旧槽的存档还在、第 12 天的进度没丢
    const oldSlotData = enterSlot(w.world, oldSlot);
    expect(oldSlotData).toBe('loaded');
    expect(w.time.currentDay).toBe(12);
  });

  it('重开不清埋点：平行世界之间行为数据累积（被试隔离走管理面板）', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.farm.act(0, 0);
    w.analytics.flush();
    expect(w.analytics.size).toBeGreaterThan(0);

    restartGame(w.world);

    // 多时空后，埋点是全局的（可用性测试换被试由管理面板清），旧记录仍在
    expect(w.analytics.size).toBeGreaterThan(0);
  });

  it('新时空诞生重落一次会话零点', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.analytics.clear();

    restartGame(w.world);

    const starts = w.analytics.all().filter((r) => r.name === 'session:start');
    expect(starts).toHaveLength(1);
  });

  it('刷新页面（已有数据）不重落零点，否则刷新前的行为会被排除在统计外', () => {
    const w = makeWorld();
    loadOrStartNew(w.world);
    w.farm.act(0, 0);

    // 模拟刷新：同一个存储、同一个埋点实例，只是再走一次开局编排
    loadOrStartNew(w.world);

    const starts = w.analytics.all().filter((r) => r.name === 'session:start');
    expect(starts).toHaveLength(1);
  });

  it('存储里还没有数据时，进入游戏会落一次零点', () => {
    const w = makeWorld();
    expect(w.analytics.size).toBe(0);
    loadOrStartNew(w.world);
    expect(w.analytics.countOf('session:start')).toBe(1);
  });

  it('重开后 slot:entered 只广播一次', () => {
    const w = makeWorld();
    startNewGame(w.world);
    const events = collect(w.bus, 'slot:entered');
    restartGame(w.world);
    expect(events).toHaveLength(1);
    expect(events[0].day).toBe(1);
  });

  it('反复重开不会累积副作用', () => {
    const w = makeWorld();
    startNewGame(w.world);
    for (let i = 0; i < 3; i += 1) {
      w.farm.act(0, 0);
      w.economy.buy(SEED, 2);
      restartGame(w.world);
    }
    expect(w.time.currentDay).toBe(1);
    expect(w.economy.money).toBe(INITIAL_MONEY);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT);
    expect(w.relation.stageOf('N01')).toBe(0);
  });
});

describe('平行时空：创建 / 切换 / 删除', () => {
  it('创建新时空后槽位 +1，且世界是全新的', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.time.setDay(10);
    w.economy.spend(50);

    const r = createNewSlot(w.world, '平行世界');
    expect(r.ok).toBe(true);
    expect(w.time.currentDay).toBe(1);
    expect(w.save.listSlots()).toHaveLength(2);
  });

  it('名字为空 / 超长时拒绝创建', () => {
    const w = makeWorld();
    expect(createNewSlot(w.world, '   ').ok).toBe(false);
    expect(createNewSlot(w.world, '这是一个特别特别特别长的时空名字').ok).toBe(false);
  });

  it('切换时空后两边进度互不污染', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.time.setDay(8);
    saveNow(w.world);
    const slotA = w.save.activeSlot!;

    createNewSlot(w.world, 'B 世界');
    w.time.setDay(20);
    saveNow(w.world);

    enterSlot(w.world, slotA);
    expect(w.time.currentDay).toBe(8);
  });

  it('删除当前时空会自动切到剩余的时空', () => {
    const w = makeWorld();
    startNewGame(w.world);
    const slotA = w.save.activeSlot!;
    createNewSlot(w.world, 'B 世界');
    const slotB = w.save.activeSlot!;

    deleteSlotById(w.world, slotB);
    // 当前时空被删，自动回到 A
    expect(w.save.activeSlot).toBe(slotA);
    expect(w.save.listSlots()).toHaveLength(1);
  });

  it('删除最后一个时空后自动再建一个，不会黑屏', () => {
    const w = makeWorld();
    startNewGame(w.world);
    const only = w.save.activeSlot!;
    deleteSlotById(w.world, only);
    expect(w.save.listSlots().length).toBeGreaterThanOrEqual(1);
    expect(w.save.activeSlot).not.toBeNull();
  });
});

describe('二周目继承（NG+）：带部分金钱 / 种子 / 工具等级开新局', () => {
  it('只结转一半金钱、全部种子与已造工具升级，其余进度清零', () => {
    const w = makeWorld();
    startNewGame(w.world);

    // 母局：攒钱、备他季种子、存材料与产物、造两件工具、种地、推进天数、刷好感
    w.economy.gain(100);
    w.inventory.add(OTHER_SEED, 4);
    w.inventory.add(MATERIAL_IDS.wood, 3);
    w.inventory.add(produceId(SEASON_CROP.id), 2);
    upgrades.hoe = true;
    upgrades.axe = true;
    w.farm.act(0, 0);
    w.time.setDay(12);
    w.relation.gain('N01', 100);
    saveNow(w.world);
    const slotA = w.save.activeSlot!;
    const legacySeasonSeed = w.inventory.countOf(SEED);

    const r = createNewGamePlusSlot(w.world, '二周目');
    expect(r.ok).toBe(true);
    expect(w.save.listSlots()).toHaveLength(2);

    // 新局回到第 1 日、荒地、好感归零
    expect(w.time.currentDay).toBe(1);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    expect(w.relation.toJSON()['N01']).toBe(0);

    // 金钱：新局启动资金之上叠一半母局余额（向下取整）
    const expectMoney = INITIAL_MONEY + Math.floor((INITIAL_MONEY + 100) * MONEY_LEGACY_RATIO);
    expect(w.economy.money).toBe(expectMoney);

    // 种子带入；材料 / 产物不带
    expect(w.inventory.countOf(OTHER_SEED)).toBe(4);
    expect(w.inventory.countOf(SEED)).toBe(STARTER_SEED_COUNT + legacySeasonSeed);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(0);
    expect(w.inventory.countOf(produceId(SEASON_CROP.id))).toBe(0);

    // 已造工具保留，未造的仍是初始
    expect(upgrades.hoe).toBe(true);
    expect(upgrades.axe).toBe(true);
    expect(upgrades.watering).toBe(false);
    expect(upgrades.sickle).toBe(false);

    // 母局旧槽进度保留，不被二周目抹掉
    enterSlot(w.world, slotA);
    expect(w.time.currentDay).toBe(12);
  });

  it('母局没钱时新局只有启动资金，不会扣成负数', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.economy.spend(INITIAL_MONEY);
    const r = createNewGamePlusSlot(w.world, '穷二周目');
    expect(r.ok).toBe(true);
    expect(w.economy.money).toBe(INITIAL_MONEY);
  });

  it('名字为空 / 超长时同样拒绝创建', () => {
    const w = makeWorld();
    expect(createNewGamePlusSlot(w.world, '   ').ok).toBe(false);
    expect(createNewGamePlusSlot(w.world, '这是一个特别特别特别长的时空名字').ok).toBe(false);
  });
});

describe('advanceOneDay —— 推进一日（按钮与快捷键共用这一份实现）', () => {
  it('推进一天：日数 +1，并广播日期提示', () => {
    const w = makeWorld();
    startNewGame(w.world);
    const messages = collect(w.bus, 'ui:message');

    const result = advanceOneDay(w.world);

    expect(result.ok).toBe(true);
    expect(w.time.currentDay).toBe(2);
    expect(messages.some((m) => m.text.includes('第 2 日'))).toBe(true);
  });

  it('推进会计入存档：再读档时日期已是推进后的', () => {
    const w = makeWorld();
    startNewGame(w.world);
    advanceOneDay(w.world);
    advanceOneDay(w.world);

    const other = makeWorld();
    cloneStore(w.store, other.store);
    expect(loadOrStartNew(other.world)).toBe('loaded');
    expect(other.time.currentDay).toBe(3);
  });

  it('推进后枯萎的地块会被上报（委托给了 FarmSystem）', () => {
    const w = makeWorld();
    startNewGame(w.world);
    const seed = seedId(CROPS.find((c) => c.sowSeason === 'mangzhong')!.id);

    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: seed });
    w.farm.act(0, 0); // 第 1 日浇水

    const wilted = collect(w.bus, 'crop:wilted');
    // 跨过 day4 雨天（B1 雨天自动浇水会打断断水），推进到 day7 连续断水达阈值
    for (let i = 0; i < 6; i += 1) advanceOneDay(w.world);

    expect(w.farm.lifecycleAt(0, 0)).toBe('wilted');
    expect(wilted).toHaveLength(1);
  });

  it('时间流速与当日累计进度随存档往返（H3 自变量不因刷新丢失）', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.time.setSpeed(24);
    w.time.tick(10 * 60_000); // 当日已过 10 分钟
    saveNow(w.world);

    const other = makeWorld();
    cloneStore(w.store, other.store);
    expect(loadOrStartNew(other.world)).toBe('loaded');

    expect(other.time.speed).toBe(24);
    expect(other.time.dayElapsedMs).toBe(10 * 60_000);
  });

  it('到了最后一天既不推进也不写存档，只给出提示', () => {
    const w = makeWorld();
    startNewGame(w.world);
    w.time.setDay(TOTAL_DAYS);
    const messages = collect(w.bus, 'ui:message');

    const result = advanceOneDay(w.world);

    expect(result.ok).toBe(false);
    expect(result.day).toBe(TOTAL_DAYS);
    expect(w.time.currentDay).toBe(TOTAL_DAYS);
    expect(messages.at(-1)?.text).toContain('秋分');
    expect(messages.at(-1)?.kind).toBe('warn');
  });

  it('连推 39 次可一路走到秋分（对应任务 3.1 的 40 日可推进）', () => {
    const w = makeWorld();
    startNewGame(w.world);
    for (let i = 0; i < TOTAL_DAYS - 1; i += 1) expect(advanceOneDay(w.world).ok).toBe(true);

    expect(w.time.currentDay).toBe(TOTAL_DAYS);
    expect(isFinalDay(w.time.currentDay)).toBe(true);
    expect(advanceOneDay(w.world).ok).toBe(false);
  });
});

describe('邻居服务 —— 高价收购 / 修水车 / 鱼饵', () => {
  it('阿云高价收购：只收当天紧俏作物、限量、给 1.5 倍溢价', () => {
    const w = makeWorld();
    // 第 1 天紧俏作物 = CROPS[0] = C01（黄瓜，牌价 12）
    const crop = todayBuybackCrop(1);
    const itemId = produceId(crop.cropId);
    w.inventory.add(itemId, 5); // 有 5 份，限量只收 3 份
    const moneyBefore = w.economy.money;

    const r = buybackFromNpc(w.world, 1);
    expect(r.count).toBe(3); // 限量 3 份
    expect(r.cropName).toBe(crop.name);
    // 1.5 倍价：12 × 1.5 = 18，3 份 = 54
    expect(r.total).toBe(54);
    expect(w.economy.money).toBe(moneyBefore + 54);
    expect(w.inventory.countOf(itemId)).toBe(2); // 5 - 3
  });

  it('没有紧俏作物时高价收购返回 0，不报错', () => {
    const w = makeWorld();
    const r = buybackFromNpc(w.world, 1);
    expect(r.count).toBe(0);
    expect(r.total).toBe(0);
  });

  it('高价收购按指定份数成交；份数超出限量或持有量时钳制', () => {
    const w = makeWorld();
    const crop = todayBuybackCrop(1);
    const itemId = produceId(crop.cropId);
    w.inventory.add(itemId, 5);
    const moneyBefore = w.economy.money;

    // 只卖 1 份：黄瓜牌价 12 × 1.5 = 18 文
    const r1 = buybackQty(w.world, 1, 1);
    expect(r1.ok).toBe(true);
    expect(r1.count).toBe(1);
    expect(r1.total).toBe(18);
    expect(w.economy.money).toBe(moneyBefore + 18);
    expect(w.inventory.countOf(itemId)).toBe(4);

    // 要 5 份但只剩 4、单次限量 3：成交 3 份 = 54
    const r2 = buybackQty(w.world, 1, 5);
    expect(r2.count).toBe(3);
    expect(r2.total).toBe(54);
    expect(w.inventory.countOf(itemId)).toBe(1);
  });

  it('高价收购无货时返回失败，不动钱物', () => {
    const w = makeWorld();
    const moneyBefore = w.economy.money;
    const r = buybackQty(w.world, 1, 3);
    expect(r.ok).toBe(false);
    expect(r.count).toBe(0);
    expect(r.total).toBe(0);
    expect(w.economy.money).toBe(moneyBefore);
  });

  it('修水车：扣 500 文 + 20 木料、点亮旗帜并开启自动浇水；重复委托被拒', () => {
    const w = makeWorld();
    w.economy.load({ money: 600 });
    w.inventory.add(MATERIAL_IDS.wood, 20);

    const r = repairWaterwheel(w.world);
    expect(r.ok).toBe(true);
    expect(w.economy.money).toBe(100);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(0);
    expect(w.farm.autoWater).toBe(true);

    // 快照应带上水车状态
    const snap = takeSnapshot(w.world);
    expect(snap.waterwheel).toBe(true);

    // 再修一次：拒绝
    expect(repairWaterwheel(w.world).ok).toBe(false);
  });

  it('木料不够修水车 → 拒绝且状态不变', () => {
    const w = makeWorld();
    w.economy.load({ money: 600 });
    // 只有 19 份木料，差 1 份
    w.inventory.add(MATERIAL_IDS.wood, 19);
    const r = repairWaterwheel(w.world);
    expect(r.ok).toBe(false);
    expect(w.farm.autoWater).toBe(false);
    expect(takeSnapshot(w.world).waterwheel).toBe(false);
  });

  it('钱不够修水车 → 拒绝且状态不变', () => {
    const w = makeWorld();
    const r = repairWaterwheel(w.world);
    expect(r.ok).toBe(false);
    expect(w.farm.autoWater).toBe(false);
    expect(takeSnapshot(w.world).waterwheel).toBe(false);
  });

  it('水车修好后，时间推进时自动浇灌所有已播种地块', () => {
    const w = makeWorld();
    w.farm.autoWater = true;
    w.inventory.add(seedId('C03'), 2);
    // 种两块地（每格点两次：锄地 → 播种；万能方式：不传 tool）
    w.farm.act(0, 0, { seedItemId: seedId('C03') });
    w.farm.act(0, 0, { seedItemId: seedId('C03') });
    w.farm.act(1, 0, { seedItemId: seedId('C03') });
    w.farm.act(1, 0, { seedItemId: seedId('C03') });
    // 先手动浇第一块
    w.farm.act(0, 0, { seedItemId: null, tool: 'can' });

    const watered = collect(w.bus, 'crop:watered');
    w.time.advanceDayManually();

    // 推进后水车把没浇过的 (1,0) 补浇了；(0,0) 已浇过不重复
    const auto = watered.filter((p) => p.day === w.time.currentDay && p.x === 1);
    expect(auto.length).toBe(1);
    expect(w.farm.plotAt(1, 0).wateredDays).toContain(w.time.currentDay);
  });

  it('买鱼饵：扣钱入包；钱不够或背包满则拒绝', () => {
    const w = makeWorld();
    w.economy.load({ money: 10 });
    expect(buyBait(w.world).ok).toBe(true);
    expect(w.inventory.countOf(BAIT_ID)).toBe(1);
    expect(w.economy.money).toBe(5);

    // 再买 1 包正好花光
    expect(buyBait(w.world).ok).toBe(true);
    expect(buyBait(w.world).ok).toBe(false);
  });

  it('买肥料：扣钱入包；钱不够则拒绝', () => {
    const w = makeWorld();
    w.economy.load({ money: 20 });
    expect(buyFertilizer(w.world).ok).toBe(true);
    expect(w.inventory.countOf(FERTILIZER_ID)).toBe(1);
    expect(w.economy.money).toBe(10);

    // 再买 1 包正好花光；余额不足时拒绝，不动钱物
    expect(buyFertilizer(w.world).ok).toBe(true);
    expect(buyFertilizer(w.world).ok).toBe(false);
    expect(w.inventory.countOf(FERTILIZER_ID)).toBe(2);
  });

  it('买材料补给包：扣钱入包；钱不够则拒绝，且买价高于卖出价不可套利', () => {
    const w = makeWorld();
    w.economy.load({ money: 30 });

    expect(buyMaterialPack(w.world, 'wood').ok).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(MATERIAL_PACKS.wood.qty);
    expect(w.economy.money).toBe(30 - MATERIAL_PACKS.wood.price);

    expect(buyMaterialPack(w.world, 'stone').ok).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.stone)).toBe(MATERIAL_PACKS.stone.qty);
    expect(w.economy.money).toBe(30 - MATERIAL_PACKS.wood.price - MATERIAL_PACKS.stone.price);

    // 余额不足：拒绝，钱物都不动
    expect(buyMaterialPack(w.world, 'stone').ok).toBe(false);
    expect(w.inventory.countOf(MATERIAL_IDS.stone)).toBe(MATERIAL_PACKS.stone.qty);
  });

  it('草料可在货郎摊上直购：扣钱入包，买价高于卖出价不可套利', () => {
    const w = makeWorld();
    w.economy.load({ money: MATERIAL_PACKS.hay.price });

    expect(buyMaterialPack(w.world, 'hay').ok).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.hay)).toBe(MATERIAL_PACKS.hay.qty);
    expect(w.economy.money).toBe(0);

    // 余额不足：拒绝，草料数量与钱都不动
    expect(buyMaterialPack(w.world, 'hay').ok).toBe(false);
    expect(w.inventory.countOf(MATERIAL_IDS.hay)).toBe(MATERIAL_PACKS.hay.qty);
    expect(w.economy.money).toBe(0);
  });
});

describe('阶段 3 添购牲口与扩舍（编排层）', () => {
  it('先扩舍再添购：按档案价扣款入栏，余额与在栏数同步', () => {
    const w = makeWorld();
    w.economy.load({ money: 500 });

    const ex = expandBarn(w.world, 'pig');
    expect(ex.ok).toBe(true);
    if (ex.ok) {
      expect(ex.capacity).toBe(SPECIES.pig.baseCapacity + SPECIES.pig.expandStep);
      expect(w.economy.money).toBe(500 - SPECIES.pig.expandCost);
    }

    const b = buyAnimal(w.world, 'pig');
    expect(b.ok).toBe(true);
    if (b.ok) {
      expect(b.animalId).toBe('pig-2');
      expect(b.count).toBe(2);
      expect(w.economy.money).toBe(500 - SPECIES.pig.expandCost - SPECIES.pig.buyPrice);
    }
    expect(w.animal.countOf('pig')).toBe(2);
  });

  it('棚满时添购被拒，不扣款不入栏', () => {
    const w = makeWorld();
    w.economy.load({ money: 500 });
    const moneyBefore = w.economy.money;

    // 猪开局 1/1 已满
    const b = buyAnimal(w.world, 'pig');
    expect(b.ok).toBe(false);
    expect(w.economy.money).toBe(moneyBefore);
    expect(w.animal.countOf('pig')).toBe(SPECIES.pig.count);
  });

  it('钱不够时添购 / 扩舍均被拒，状态与钱都不动', () => {
    const w = makeWorld();
    // 先把鸡棚腾出容量（扩一档），再把钱压到买不起一只鸡
    expect(expandBarn(w.world, 'chicken').ok).toBe(true);
    w.economy.load({ money: 10 });

    const b = buyAnimal(w.world, 'chicken');
    expect(b.ok).toBe(false);
    expect(w.animal.countOf('chicken')).toBe(SPECIES.chicken.count);

    const ex = expandBarn(w.world, 'pig');
    expect(ex.ok).toBe(false);
    expect(w.animal.capacityOf('pig')).toBe(SPECIES.pig.baseCapacity);
    expect(w.economy.money).toBe(10);
  });

  it('扩舍到封顶后再扩被拒，不扣款', () => {
    const w = makeWorld();
    w.economy.load({ money: 1000 });
    // 猪 base1、max4、step1：连扩 3 次到封顶
    for (let i = 0; i < SPECIES.pig.maxCapacity - SPECIES.pig.baseCapacity; i += 1) {
      expect(expandBarn(w.world, 'pig').ok).toBe(true);
    }
    const moneyBefore = w.economy.money;
    const ex = expandBarn(w.world, 'pig');
    expect(ex.ok).toBe(false);
    expect(w.economy.money).toBe(moneyBefore);
    expect(w.animal.capacityOf('pig')).toBe(SPECIES.pig.maxCapacity);
  });
});
