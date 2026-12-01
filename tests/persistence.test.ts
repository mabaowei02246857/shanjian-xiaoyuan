import { describe, expect, it } from 'vitest';

import { CROPS, CROP_BY_ID } from '../src/data/crops';
import { produceId, seedId } from '../src/data/items';
import { AnalyticsSystem } from '../src/systems/analyticsSystem';
import { SaveSystem, SAVE_KEY, SAVE_VERSION, MAX_SLOT_NAME_LEN } from '../src/systems/saveSystem';
import type { SaveSnapshot } from '../src/systems/saveSystem';
import { createDefaultStore, createMemoryStore } from '../src/systems/storage';
import { deleteSlotById } from '../src/session';
import { cloneStore, collect, makeWorld } from './helpers';

/**
 * 存档与埋点落盘 —— 流程表任务 2.9 与第 2 周闸门 M2 的第三项
 * （「埋点已写入本地存储」）。
 */

const SEASON_CROP = CROPS.find((c) => c.sowSeason === 'mangzhong')!;
const SEED = seedId(SEASON_CROP.id);

/** 与 src/context.ts 中同名函数等价的一份快照构造，测试里刻意本地复刻 */
function snapshotOf(w: ReturnType<typeof makeWorld>): SaveSnapshot {
  return {
    day: w.time.currentDay,
    money: w.economy.money,
    inventory: w.inventory.toJSON(),
    relations: w.relation.toJSON(),
    farm: w.farm.toJSON(),
  };
}

/** 与 src/context.ts 中的读档流程等价 */
function restoreInto(w: ReturnType<typeof makeWorld>): boolean {
  const data = w.save.load();
  if (!data) return false;
  w.time.setDay(data.day);
  w.economy.load({ money: data.money });
  w.inventory.load(data.inventory);
  w.relation.load(data.relations);
  return w.farm.load(data.farm);
}

describe('存储抽象', () => {
  it('内存实现可读可写可删', () => {
    const store = createMemoryStore();
    expect(store.get('k')).toBeNull();
    store.set('k', 'v');
    expect(store.get('k')).toBe('v');
    store.remove('k');
    expect(store.get('k')).toBeNull();
  });

  it('内存实现可用初始数据构造', () => {
    const store = createMemoryStore({ a: '1' });
    expect(store.get('a')).toBe('1');
  });

  it('默认实现在没有 localStorage 的环境（Node / 隐私模式）退回内存，功能不中断', () => {
    const store = createDefaultStore();
    expect(() => store.set('k', 'v')).not.toThrow();
    expect(store.get('k')).toBe('v');
    expect(() => store.remove('k')).not.toThrow();
  });
});

describe('SaveSystem —— 写入与读取', () => {
  it('没有存档时 hasSave 为 false，load 返回 null', () => {
    const w = makeWorld();
    expect(w.save.hasSave()).toBe(false);
    expect(w.save.load()).toBeNull();
  });

  it('写入后可以读回，字段一致', () => {
    const w = makeWorld();
    const snap = snapshotOf(w);
    expect(w.save.save(snap)).toBe(true);
    expect(w.save.hasSave()).toBe(true);

    const loaded = w.save.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(SAVE_VERSION);
    expect(loaded!.day).toBe(snap.day);
    expect(loaded!.money).toBe(snap.money);
    expect(loaded!.farm.plots).toHaveLength(snap.farm.plots.length);
  });

  it('畜牧存档保留 collectedToday，读档后不会把当天已收的蛋补回来', () => {
    const w = makeWorld();
    const snap: SaveSnapshot = {
      ...snapshotOf(w),
      animals: {
        day: 1,
        animals: {
          'chicken-1': { species: 'chicken', mood: 2, fedDay: 0, yield: 0, yieldDay: 1, sold: false, collectedToday: true },
        },
      },
    };
    w.save.save(snap);
    const loaded = w.save.load();
    expect(loaded!.animals!.animals['chicken-1'].collectedToday).toBe(true);
    const exported = JSON.parse(w.save.exportJSON()!);
    expect(exported.animals.animals['chicken-1'].collectedToday).toBe(true);
  });

  it('各棚容量（阶段 3）随存档往返保留，非法数值被归一化钳掉', () => {
    const w = makeWorld();
    const snap: SaveSnapshot = {
      ...snapshotOf(w),
      animals: {
        day: 1,
        capacity: { chicken: 7, pig: 2, cow: 1, dragon: 3, chickenBad: -2 },
        animals: {
          'chicken-1': { species: 'chicken', mood: 2, fedDay: 0, yield: 0, yieldDay: 1, sold: false, collectedToday: false },
        },
      },
    };
    w.save.save(snap);
    const loaded = w.save.load();
    expect(loaded!.animals!.capacity).toMatchObject({ chicken: 7, pig: 2, cow: 1 });
    expect(loaded!.animals!.capacity!.dragon).toBeUndefined();

    const exported = JSON.parse(w.save.exportJSON()!);
    expect(exported.animals.capacity).toMatchObject({ chicken: 7, pig: 2, cow: 1 });
  });

  it('写入与读取分别广播 save:written / save:loaded', () => {
    const w = makeWorld();
    const written = collect(w.bus, 'save:written');
    const loaded = collect(w.bus, 'save:loaded');

    w.save.save(snapshotOf(w));
    w.save.load();

    expect(written).toHaveLength(1);
    expect(loaded).toHaveLength(1);
    expect(written[0].day).toBe(1);
  });

  it('记录最近一次存档时刻，供界面显示「已保存」', () => {
    const w = makeWorld();
    expect(w.save.lastSavedAt).toBeNull();
    w.save.save(snapshotOf(w));
    expect(w.save.lastSavedAt).toBe(1_700_000_000_000);
  });

  it('清除存档后读不到，并广播 save:cleared', () => {
    const w = makeWorld();
    const cleared = collect(w.bus, 'save:cleared');
    w.save.save(snapshotOf(w));
    w.save.clear();

    expect(w.save.hasSave()).toBe(false);
    expect(w.save.load()).toBeNull();
    expect(cleared).toHaveLength(1);
  });

  it('exportJSON 在没有存档时返回 null', () => {
    const w = makeWorld();
    expect(w.save.exportJSON()).toBeNull();
    w.save.save(snapshotOf(w));
    expect(w.save.exportJSON()).toContain('"version"');
  });
});

describe('SaveSystem —— 存档导入（exportJSON 的往返）', () => {
  it('合法存档导入为新槽，字段一致，且不覆盖原槽、不自动切过去', () => {
    const w = makeWorld();
    w.save.save(snapshotOf(w));
    const originalId = w.save.activeSlot!;
    const json = w.save.exportJSON();
    expect(json).not.toBeNull();

    const r = w.save.importJSON(json!);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    // 新槽是另一个 id，原槽仍在
    expect(r.slot.id).not.toBe(originalId);
    expect(w.save.listSlots()).toHaveLength(2);

    // 导入后不自动激活新槽
    expect(w.save.activeSlot).toBe(originalId);

    // 切到新槽能读回同样的进度
    expect(w.save.setActiveSlot(r.slot.id)).toBe(true);
    const restored = w.save.load();
    expect(restored?.day).toBe(w.time.currentDay);
    expect(restored?.money).toBe(w.economy.money);
  });

  it('损坏 JSON / 版本不符 / 空串都失败，且不留空槽', () => {
    const w = makeWorld();
    const before = w.save.listSlots().length;

    expect(w.save.importJSON('').ok).toBe(false);
    expect(w.save.importJSON('{not json').ok).toBe(false);
    expect(
      w.save.importJSON(
        JSON.stringify({
          version: 0,
          day: 1,
          money: 0,
          inventory: {},
          relations: {},
          farm: { cols: 20, rows: 13, plots: [] },
        }),
      ).ok,
    ).toBe(false);

    expect(w.save.listSlots()).toHaveLength(before);
  });

  it('槽名缺省用「导入存档」，超长截断到字数上限', () => {
    const w = makeWorld();
    w.save.save(snapshotOf(w));
    const json = w.save.exportJSON()!;

    const r1 = w.save.importJSON(json);
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.slot.name).toBe('导入存档');

    const r2 = w.save.importJSON(json, '一'.repeat(30));
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.slot.name).toHaveLength(MAX_SLOT_NAME_LEN);
  });
});

describe('SaveSystem —— 脏存档一律当作没有存档', () => {
  it('版本号不符', () => {
    const store = createMemoryStore({
      [SAVE_KEY]: JSON.stringify({
        version: 0, // 旧版本
        day: 1,
        money: 0,
        inventory: {},
        relations: {},
        farm: { cols: 14, rows: 9, plots: new Array(14 * 9).fill(null) },
      }),
    });
    const w = makeWorld();
    expect(new SaveSystem(w.bus, store).load()).toBeNull();
  });

  it('JSON 损坏', () => {
    const store = createMemoryStore({ [SAVE_KEY]: '{ not json' });
    const w = makeWorld();
    expect(new SaveSystem(w.bus, store).load()).toBeNull();
  });

  it('缺少必要字段', () => {
    const store = createMemoryStore({ [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION, day: 1 }) });
    const w = makeWorld();
    expect(new SaveSystem(w.bus, store).load()).toBeNull();
  });

  it('地块数量与网格尺寸对不上', () => {
    const store = createMemoryStore({
      [SAVE_KEY]: JSON.stringify({
        version: SAVE_VERSION,
        day: 1,
        money: 100,
        inventory: {},
        relations: {},
        farm: { cols: 14, rows: 9, plots: [] },
      }),
    });
    const w = makeWorld();
    expect(new SaveSystem(w.bus, store).load()).toBeNull();
  });
});

describe('整局往返 —— 「刷新页面后进度不丢失」', () => {
  it('玩一会儿再存档，重开一局后状态完整恢复', () => {
    const first = makeWorld();

    // 玩：买种子 → 整地 → 播种 → 浇水 → 推进一日 → 攒一点关系
    first.economy.buy(SEED, 1);
    first.farm.act(0, 0);
    first.farm.act(0, 0, { seedItemId: SEED });
    first.farm.act(0, 0); // 浇水
    first.farm.act(2, 3); // 另一块地整地
    first.time.advanceDay();
    first.relation.gain('N01', 30);

    expect(first.save.save(snapshotOf(first))).toBe(true);

    const day = first.time.currentDay;
    const money = first.economy.money;
    const seedCount = first.inventory.countOf(SEED);
    const stage = first.relation.stageOf('N01');

    // 模拟刷新页面：全新的世界，但整份存储（槽存档 + 索引 + 激活槽）原样搬过来
    const second = makeWorld();
    cloneStore(first.store, second.store);
    const restored = new SaveSystem(second.bus, second.store);

    const data = restored.load();
    expect(data).not.toBeNull();
    second.time.setDay(data!.day);
    second.economy.load({ money: data!.money });
    second.inventory.load(data!.inventory);
    second.relation.load(data!.relations);
    expect(second.farm.load(data!.farm)).toBe(true);

    expect(second.time.currentDay).toBe(day);
    expect(second.economy.money).toBe(money);
    expect(second.inventory.countOf(SEED)).toBe(seedCount);
    expect(second.relation.stageOf('N01')).toBe(stage);
    expect(second.farm.lifecycleAt(0, 0)).toBe('growing');
    expect(second.farm.lifecycleAt(2, 3)).toBe('tilled');
  });

  it('读档失败时不会留下半截状态（调用方据此重开新局）', () => {
    const w = makeWorld();
    expect(restoreInto(w)).toBe(false);
    // 存储里没有存档，各系统保持出厂状态
    expect(w.time.currentDay).toBe(1);
    expect(w.inventory.entries()).toEqual([]);
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
  });

  it('可以反复存读，不会累积漂移', () => {
    const w = makeWorld();
    w.farm.act(0, 0);
    for (let i = 0; i < 5; i += 1) {
      w.save.save(snapshotOf(w));
      const data = w.save.load()!;
      w.farm.load(data.farm);
      w.inventory.load(data.inventory);
      w.economy.load({ money: data.money });
      w.time.setDay(data.day);
    }
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    expect(w.time.currentDay).toBe(1);
  });
});

describe('埋点写入本地存储（第 2 周闸门 M2 第三项）', () => {
  it('玩法事件会被记录下来并落盘', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.time.advanceDay();
    w.analytics.flush();

    const raw = w.store.get('sjy.analytics.v1');
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw!) as Array<{ name: string }>;
    const names = persisted.map((r) => r.name);

    expect(names).toContain('plot:acted');
    expect(names).toContain('plot:stateChanged');
    expect(names).toContain('crop:planted');
    expect(names).toContain('time:changed');
    expect(w.analytics.size).toBeGreaterThan(0);
  });

  it('刷新页面后能恢复历史记录 —— 这正是落盘的意义', () => {
    const w = makeWorld();
    w.farm.act(0, 0);
    w.analytics.flush();
    const before = w.analytics.size;

    // 新建一个埋点系统，共用同一份存储（模拟刷新）
    const revived = new AnalyticsSystem(w.bus, w.store, { flushDelayMs: 0 });
    expect(revived.size).toBe(before);
    expect(revived.countOf('plot:stateChanged')).toBeGreaterThan(0);
  });

  it('restore: false 时从空开始（用于对照实验，不带上一次的数据）', () => {
    const w = makeWorld();
    w.farm.act(0, 0);
    w.analytics.flush();

    const fresh = new AnalyticsSystem(w.bus, w.store, { flushDelayMs: 0, restore: false });
    expect(fresh.size).toBe(0);
  });

  it('超出上限后丢弃最旧的记录，避免把存储配额打满', () => {
    const w = makeWorld();
    const capped = new AnalyticsSystem(w.bus, w.store, { flushDelayMs: 0, limit: 5 });
    for (let i = 0; i < 12; i += 1) w.bus.emit('ui:mistap', { x: i, y: 0 });

    expect(capped.size).toBe(5);
    // 留下的是最后 5 条
    const xs = capped.all().map((r) => (r.payload as { x: number }).x);
    expect(xs).toEqual([7, 8, 9, 10, 11]);
  });

  it('clear 同时清空内存与存储', () => {
    const w = makeWorld();
    w.farm.act(0, 0);
    w.analytics.flush();
    expect(w.analytics.size).toBeGreaterThan(0);

    w.analytics.clear();
    expect(w.analytics.size).toBe(0);
    expect(JSON.parse(w.store.get('sjy.analytics.v1')!)).toEqual([]);
  });

  it('存储里是坏数据时从空开始，而不是让游戏起不来', () => {
    const w = makeWorld();
    w.store.set('sjy.analytics.v1', 'not json');
    const revived = new AnalyticsSystem(w.bus, w.store, { flushDelayMs: 0 });
    expect(revived.size).toBe(0);
  });

  it('埋点与存档使用不同的键，互不覆盖', () => {
    const w = makeWorld();
    w.save.save(snapshotOf(w));
    w.farm.act(0, 0);
    w.analytics.flush();

    expect(w.store.get(`${SAVE_KEY}.${w.save.activeSlot}`)).not.toBeNull();
    expect(w.store.get('sjy.analytics.v1')).not.toBeNull();
    expect(w.save.load()).not.toBeNull();
  });

  it('场景层不直接调用埋点 —— 全部采集来自事件订阅（约束三的可执行版本）', () => {
    const w = makeWorld();
    const before = w.analytics.countOf('money:changed');

    // 直接改动玩法状态（不经过任何 analytics 调用）也能被采集到
    w.economy.buy(SEED, 1);

    expect(w.analytics.countOf('money:changed')).toBeGreaterThan(before);
  });
});

describe('数据层自洽性', () => {
  it('每种作物都有对应的种子与收成物品', () => {
    for (const crop of CROPS) {
      expect(CROP_BY_ID.get(crop.id)).toBeDefined();
      expect(() => seedId(crop.id)).not.toThrow();
      expect(() => produceId(crop.id)).not.toThrow();
    }
  });

  // ---- 平行时空的埋点隔离（2026-10-16）----
  //
  // 🔴 这一组是**数据正确性**的护栏，不是功能测试。
  // 平行时空之前只有一个存档，埋点混在一起无所谓；有了多个时空之后混在
  // 一起的后果是：「3 号被试的首次播种耗时」被另外几个人稀释成平均值 ——
  // 而埋点是 D3 测试数据集与 D4 对比的产出来源，数字错了交付物就废。
  //
  // 更麻烦的是**这类错误界面上完全看不出来**：游戏正常跑、
  // 指标面板正常显示，只是算出来的数不对。
  describe('埋点按平行时空隔离', () => {
    it('两个时空的记录互不干扰（all() 默认只看当前时空）', () => {
      const w = makeWorld();
      // helper 建的测试时空是第 1 个
      const slotA = w.save.listSlots()[0].id;
      const slotB = w.save.createSlot('第二时空').ok ? 'slot_2' : 'slot_2';

      // 先切到 A 再记，避免把建槽期间的那些记录算进 A
      w.save.setActiveSlot(slotA);
      const aBefore = w.analytics.all().length;
      w.bus.emit('day:end', { day: 1, actionsToday: 0 });
      w.save.setActiveSlot(slotB);
      const bBefore = w.analytics.all().length;
      w.bus.emit('day:end', { day: 2, actionsToday: 0 });

      // 判据是**增量**，不是总数 —— 建槽/切槽本身也会产生记录
      // （slot:entered、money:changed 等），断言绝对条数会误判。
      expect(w.analytics.all().length).toBe(bBefore + 1);
      w.save.setActiveSlot(slotA);
      expect(w.analytics.all().length).toBe(aBefore + 1);
      // 两个时空的 day:end 各自只有一条，没有串味
      expect(w.analytics.countOf('day:end')).toBe(1);
    });

    it('ofSlot 能单独取回某个时空的记录', () => {
      const w = makeWorld();
      const slotA = w.save.listSlots()[0].id;
      w.save.createSlot('第二时空');
      const slotB = w.save.listSlots()[1].id;

      w.save.setActiveSlot(slotA);
      w.bus.emit('day:end', { day: 1, actionsToday: 0 });
      w.save.setActiveSlot(slotB);
      w.bus.emit('day:end', { day: 2, actionsToday: 0 });

      expect(w.analytics.ofSlot(slotA)).toHaveLength(1);
      expect(w.analytics.ofSlot(slotB)).toHaveLength(1);
      expect(w.analytics.ofSlot('slot_9')).toHaveLength(0);
    });

    it('删一个时空只删它的埋点，别人的数据必须保住', () => {
      const w = makeWorld();
      const slotA = w.save.listSlots()[0].id;
      w.save.createSlot('第二时空');
      const slotB = w.save.listSlots()[1].id;

      w.save.setActiveSlot(slotA);
      w.bus.emit('day:end', { day: 1, actionsToday: 0 });
      w.save.setActiveSlot(slotB);
      w.bus.emit('day:end', { day: 2, actionsToday: 0 });
      expect(w.analytics.raw()).toHaveLength(2);

      w.analytics.clearSlot(slotA);
      expect(w.analytics.raw()).toHaveLength(1);
      w.save.setActiveSlot(slotB);
      expect(w.analytics.all()).toHaveLength(1);
    });

    it('删掉的时空 id 永不复用（否则新时空的埋点会串到旧名下）', () => {
      const w = makeWorld();
      const first = w.save.listSlots()[0].id;
      w.save.deleteSlot(first);
      expect(w.save.listSlots()).toHaveLength(0);

      const r = w.save.createSlot('重建');
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      // 关键：新 id 不能等于刚删掉的那个。
      // 复用会让「删槽时的重置广播」产生的记录挂到已删除时空名下 ——
      // 实测表现为「删完还剩 11 条属于旧时空的脏数据」。
      expect(r.slot.id).not.toBe(first);
    });

    it('删掉时空会连带清掉它的埋点（不留脏数据污染别人的指标）', () => {
      const w = makeWorld();
      const slotA = w.save.listSlots()[0].id;
      w.save.setActiveSlot(slotA);
      w.bus.emit('day:end', { day: 1, actionsToday: 0 });
      const before = w.analytics.raw().length;
      expect(before).toBeGreaterThan(0);

      deleteSlotById(w.world, slotA);
      expect(
        w.analytics.raw().filter((r) => r.slot === slotA),
        'A 时空的埋点没被清掉 —— 它会污染其他时空的指标',
      ).toHaveLength(0);
    });
  });
});
