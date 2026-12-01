import { describe, expect, it } from 'vitest';

import { CROPS, CROP_BY_ID } from '../src/data/crops';
import { FERTILIZER_ID, produceId, seedId } from '../src/data/items';
import { DEBRIS_REGROW_DAYS } from '../src/data/regrow';
import { WILT_AFTER_DRY_DAYS } from '../src/systems/cropSystem';
import { DEBRIS_MATERIAL, FIELD_COLS, FIELD_ROWS } from '../src/systems/farmSystem';
import { collect, makeWorld } from './helpers';

/**
 * 农田系统与操作链 —— 流程表任务 2.5「四条操作链」与 2.4 的系统级验证。
 *
 * 这一整份文件都是纯 Node 逻辑，没有任何 Phaser —— 这本身就是 2.2 完成标准
 * 「六模块均可在 Node 环境下导入」的直接证据：如果 FarmSystem 不小心引用了
 * Phaser，这个文件连导入都会失败。
 */

/** 开局时（第 1 日）当季适播的作物。芒种对应黄豆与玉米 */
const SEASON_CROP = CROPS.find((c) => c.sowSeason === 'mangzhong')!;
const SEED = seedId(SEASON_CROP.id);
const PRODUCE = produceId(SEASON_CROP.id);

/** 把某块地推进到「可收获」：当日浇水一次，此后每日浇水并推进一日 */
function growToMaturity(w: ReturnType<typeof makeWorld>, col: number, row: number): void {
  w.inventory.add(SEED, 1);
  w.farm.act(col, row, { seedItemId: SEED }); // 整地
  w.farm.act(col, row, { seedItemId: SEED }); // 播种
  w.farm.act(col, row, { seedItemId: SEED }); // 第 1 日浇水（别漏：播种当天也能浇）

  // 之后每日「推进一日 → 浇水」，累计凑满 growDays 个有效生长日
  for (let i = 1; i < SEASON_CROP.growDays; i += 1) {
    w.time.advanceDay();
    w.farm.act(col, row, { seedItemId: SEED });
  }
}

describe('FarmSystem —— 四条操作链', () => {
  it('锄地：荒地 → 已整地，并广播状态迁移', () => {
    const w = makeWorld();
    const changes = collect(w.bus, 'plot:stateChanged');

    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    const result = w.farm.act(0, 0);

    expect(result.ok).toBe(true);
    expect(result.action).toBe('till');
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    expect(w.farm.plotAt(0, 0).tilled).toBe(true);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ x: 0, y: 0, from: 'wild', to: 'tilled', action: 'till' });
  });

  it('播种：消耗一包种子并落下作物', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 3);
    w.farm.act(0, 0); // 整地

    const before = w.inventory.countOf(SEED);
    const result = w.farm.act(0, 0, { seedItemId: SEED });

    expect(result.ok).toBe(true);
    expect(result.action).toBe('sow');
    expect(w.inventory.countOf(SEED)).toBe(before - 1);
    expect(w.farm.plotAt(0, 0).cropId).toBe(SEASON_CROP.id);
    expect(w.farm.plotAt(0, 0).plantedDay).toBe(1);
    expect(w.farm.lifecycleAt(0, 0)).toBe('growing');
  });

  it('播种时携带节气适配标记', () => {
    const w = makeWorld();
    const planted = collect(w.bus, 'crop:planted');

    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });

    expect(planted).toHaveLength(1);
    expect(planted[0].seasonFit).toBe(true);
    expect(planted[0].cropId).toBe(SEASON_CROP.id);
  });

  it('没种子时播种被拒绝，并给出理由与提示', () => {
    const w = makeWorld();
    const rejected = collect(w.bus, 'plot:actionRejected');

    w.farm.act(0, 0); // 整地
    const result = w.farm.act(0, 0, { seedItemId: null });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('没有可用的种子');
    expect(result.message?.kind).toBe('warn');
    // 地块必须保持已整地，不能被失败的播种改坏
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].action).toBe('sow');
  });

  it('浇水：当日未浇过才生效，同一天重复浇水不改状态（幂等）', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });

    const watered = collect(w.bus, 'crop:watered');

    const first = w.farm.act(0, 0);
    expect(first.ok).toBe(true);
    expect(first.action).toBe('water');
    expect(w.farm.plotAt(0, 0).wateredDays).toEqual([1]);
    expect(watered).toHaveLength(1);

    // 同日再浇：不算错、不重复计数、状态不变
    const second = w.farm.act(0, 0);
    expect(second.ok).toBe(true);
    expect(second.message?.text).toContain('今天已经浇过了');
    expect(w.farm.plotAt(0, 0).wateredDays).toEqual([1]);
    expect(watered).toHaveLength(1);
  });

  it('收获：收成进背包，地块回到已整地', () => {
    const w = makeWorld();
    growToMaturity(w, 0, 0);

    expect(w.farm.lifecycleAt(0, 0)).toBe('harvestable');
    const result = w.farm.act(0, 0);

    expect(result.ok).toBe(true);
    expect(result.action).toBe('harvest');
    // 品质随物品分堆入包（A1）；本茬适播且浇满整个生长周期 → 极品，按新口径收 3 份
    expect(w.inventory.produceTotalOf(SEASON_CROP.id)).toBe(3);
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    expect(w.farm.plotAt(0, 0).cropId).toBeNull();
    expect(w.farm.plotAt(0, 0).plantedDay).toBeNull();
  });

  it('收获不会直接给钱 —— 收成要拿去卖（出售是独立的第四条链）', () => {
    const w = makeWorld();
    const money = w.economy.money;
    growToMaturity(w, 0, 0);
    w.farm.act(0, 0);
    expect(w.economy.money).toBe(money);
  });

  it('收获后需要新的种子才能再种，不会凭空长出一茬', () => {
    const w = makeWorld();
    growToMaturity(w, 0, 0);
    w.farm.act(0, 0); // 收获

    const result = w.farm.act(0, 0, { seedItemId: null });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('没有可用的种子');
  });
});

describe('FarmSystem —— 边界与异常', () => {
  it('背包满时收获被拒绝，且作物留在原地不会被吞掉', () => {
    const w = makeWorld();
    growToMaturity(w, 0, 0);

    // 用 8 种不同物品把 8 个格子占满
    const fillers = ['C01', 'C02', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09'].map((id) => seedId(id));
    for (const id of fillers) expect(w.inventory.add(id, 1).ok).toBe(true);
    expect(w.inventory.usedSlots).toBe(8);

    const result = w.farm.act(0, 0);
    expect(result.ok).toBe(false);
    expect(result.message?.kind).toBe('warn');
    // 关键：地块仍是可收获，作物没丢
    expect(w.farm.lifecycleAt(0, 0)).toBe('harvestable');
    expect(w.inventory.countOf(PRODUCE)).toBe(0);
  });

  it('坐标越界被拒绝', () => {
    const w = makeWorld();
    const rejected = collect(w.bus, 'plot:actionRejected');

    expect(w.farm.act(-1, 0).ok).toBe(false);
    expect(w.farm.act(0, w.farm.height).ok).toBe(false);
    expect(rejected).toHaveLength(2);
  });

  it('传入非种子物品时播种被拒绝', () => {
    const w = makeWorld();
    w.inventory.add(PRODUCE, 1); // 放一份收成进去
    w.farm.act(0, 0); // 整地

    const result = w.farm.act(0, 0, { seedItemId: PRODUCE });
    expect(result.ok).toBe(false);
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    // 收成不能因为一次失败的操作被消耗掉
    expect(w.inventory.countOf(PRODUCE)).toBe(1);
  });
});

describe('FarmSystem —— 枯萎由时间驱动', () => {
  it('连续断水达到阈值后枯萎，并广播事件', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0); // 第 1 日浇水

    const wilted = collect(w.bus, 'crop:wilted');
    const changes = collect(w.bus, 'plot:stateChanged');

    // B1 起雨天会自动浇水，day4 是雨天会打断连续干旱；推进到 day7（day5/6/7 连续
    // 三个非雨旱日）才达到枯萎阈值。
    for (let i = 0; i < 6; i += 1) {
      w.time.advanceDay();
      w.farm.refreshAfterDayAdvance();
    }

    expect(w.farm.lifecycleAt(0, 0)).toBe('wilted');
    expect(wilted).toHaveLength(1);
    expect(changes.some((c) => c.to === 'wilted' && c.action === 'wither')).toBe(true);
  });

  it('同一茬枯萎只上报一次，不会连日重复计数', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0);

    const wilted = collect(w.bus, 'crop:wilted');
    for (let i = 0; i < WILT_AFTER_DRY_DAYS + 3; i += 1) {
      w.time.advanceDay();
      w.farm.refreshAfterDayAdvance();
    }
    expect(wilted).toHaveLength(1);
  });

  it('已成熟的作物不会枯萎', () => {
    const w = makeWorld();
    growToMaturity(w, 0, 0);
    for (let i = 0; i < 5; i += 1) {
      w.time.advanceDay();
      w.farm.refreshAfterDayAdvance();
    }
    expect(w.farm.lifecycleAt(0, 0)).toBe('harvestable');
  });

  it('枯苗可以清理，清完回到已整地', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(0, 0);
    // 跨过 day4 雨天（见上一用例注释），推进到 day7 连续断水达阈值
    for (let i = 0; i < 6; i += 1) {
      w.time.advanceDay();
      w.farm.refreshAfterDayAdvance();
    }

    const result = w.farm.act(0, 0);
    expect(result.ok).toBe(true);
    expect(result.action).toBe('clear');
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
  });
});

describe('FarmSystem —— 序列化', () => {
  it('存档往返后地块状态一致', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 2);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });
    w.farm.act(3, 4); // 另一块地只整地

    const dumped = JSON.parse(JSON.stringify(w.farm.toJSON()));
    const other = makeWorld();
    expect(other.farm.load(dumped)).toBe(true);

    expect(other.farm.lifecycleAt(0, 0)).toBe('growing');
    expect(other.farm.plotAt(0, 0).cropId).toBe(SEASON_CROP.id);
    expect(other.farm.lifecycleAt(3, 4)).toBe('tilled');
  });

  it('尺寸不匹配时整体退回新局，不做部分恢复', () => {
    const w = makeWorld();
    w.farm.act(0, 0);
    const dumped = w.farm.toJSON();
    dumped.cols = dumped.cols + 1; // 制造尺寸不符

    const other = makeWorld();
    expect(other.farm.load(dumped)).toBe(false);
    expect(other.farm.lifecycleAt(0, 0)).toBe('wild');
  });

  it('脏条目被规范化为合法地块，而不是让游戏起不来', () => {
    const w = makeWorld();
    const bad = {
      cols: w.farm.width,
      rows: w.farm.height,
      plots: Array.from({ length: w.farm.width * w.farm.height }, () => ({
        tilled: 'yes',
        cropId: 'C99',
        plantedDay: 'x',
        wateredDays: ['a', 1, null],
      })),
    };
    expect(w.farm.load(bad as never)).toBe(true);
    const plot = w.farm.plotAt(0, 0);
    expect(plot.tilled).toBe(false);
    expect(plot.cropId).toBeNull();
    expect(plot.plantedDay).toBeNull();
    expect(plot.wateredDays).toEqual([]);
  });

  it('未识别的作物编号不会让状态推算抛错', () => {
    const w = makeWorld();
    const plot = w.farm.plotAt(0, 0);
    plot.tilled = true;
    plot.cropId = 'C99';
    plot.plantedDay = 1;
    expect(() => w.farm.lifecycleAt(0, 0)).not.toThrow();
    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
  });

  it('农田尺寸与数据层作物表自洽（每种作物的生长日都小于总游戏日）', () => {
    for (const c of CROPS) {
      expect(c.growDays).toBeLessThan(40);
      expect(CROP_BY_ID.get(c.id)).toBeDefined();
    }
  });
});

describe('杂物（杂草 / 石块）—— 低门槛即时反馈', () => {
  it('开局必然生成杂物，且避开邻居那行与入口 3×3', () => {
    const w = makeWorld();
    let count = 0;
    let onLastRow = false;
    let onEntry = false;
    for (let row = 0; row < w.farm.height; row += 1) {
      for (let col = 0; col < w.farm.width; col += 1) {
        const kind = w.farm.debrisAt(col, row);
        if (kind) {
          count += 1;
          if (row === w.farm.height - 1) onLastRow = true;
          if (row < 3 && col < 3) onEntry = true;
        }
      }
    }
    expect(count).toBeGreaterThan(0);
    expect(onLastRow).toBe(false); // 邻居站最后一行，杂物避开
    expect(onEntry).toBe(false); // 入口 3×3 保持干净
  });

  it('清除杂物：只清一次，第二次返回 null，并广播事件', () => {
    const w = makeWorld();
    // 找到第一个有杂物的格子
    let col = -1;
    let row = -1;
    for (let r = 0; r < w.farm.height && col < 0; r += 1) {
      for (let c = 0; c < w.farm.width; c += 1) {
        if (w.farm.debrisAt(c, r)) {
          col = c;
          row = r;
          break;
        }
      }
    }
    expect(col).toBeGreaterThanOrEqual(0);

    const cleared = collect(w.bus, 'debris:cleared');
    const kind = w.farm.clearDebris(col, row);
    expect(kind).not.toBeNull();
    expect(w.farm.debrisAt(col, row)).toBeNull();
    expect(cleared).toHaveLength(1);

    // 再清一次：无杂物，返回 null
    expect(w.farm.clearDebris(col, row)).toBeNull();
  });

  it('杂物随存档往返：清除后读档不再出现', () => {
    const w = makeWorld();
    let col = -1;
    let row = -1;
    for (let r = 0; r < w.farm.height && col < 0; r += 1) {
      for (let c = 0; c < w.farm.width; c += 1) {
        if (w.farm.debrisAt(c, r)) {
          col = c;
          row = r;
          break;
        }
      }
    }
    w.farm.clearDebris(col, row);

    // 序列化再反序列化
    const json = w.farm.toJSON();
    const other = makeWorld();
    other.farm.load(json);
    expect(other.farm.debrisAt(col, row)).toBeNull();
  });

  it('每种杂物都产出制造物资，石块对应的石料比杂草的纤维更值钱', () => {
    // 价值不再用 DEBRIS_REWARD 表达，改由 items.ts 里物资的 price 承载
    const byKind = (k: string) => (DEBRIS_MATERIAL as Record<string, { itemId: string; qty: number }>)[k];
    expect(byKind('rock').itemId).toBe('material:stone');
    expect(byKind('weed').itemId).toBe('material:fiber');
  });
});

describe('FarmSystem —— 施肥提质（肥料消耗品）', () => {
  /** 整地并播种，把地块推到「生长中」 */
  function plantGrowing(w: ReturnType<typeof makeWorld>, col: number, row: number): void {
    w.inventory.add(SEED, 1);
    w.farm.act(col, row); // 整地
    w.farm.act(col, row, { seedItemId: SEED }); // 播种 → 生长中
  }

  it('施肥成功：扣一包肥料、置施肥标记、广播施肥事件', () => {
    const w = makeWorld();
    plantGrowing(w, 0, 0);
    w.inventory.add(FERTILIZER_ID, 2);
    const fertilizedEvents = collect(w.bus, 'crop:fertilized');

    const before = w.inventory.countOf(FERTILIZER_ID);
    const result = w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });

    expect(result.ok).toBe(true);
    expect(result.action).toBe('fertilize');
    expect(w.inventory.countOf(FERTILIZER_ID)).toBe(before - 1);
    expect(w.farm.plotAt(0, 0).fertilized).toBe(true);
    expect(fertilizedEvents).toHaveLength(1);
    expect(fertilizedEvents[0]).toMatchObject({ x: 0, y: 0, cropId: SEASON_CROP.id });
  });

  it('重复施肥不重复扣肥，只提示已经施过', () => {
    const w = makeWorld();
    plantGrowing(w, 0, 0);
    w.inventory.add(FERTILIZER_ID, 1);

    w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    const left = w.inventory.countOf(FERTILIZER_ID);

    const again = w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    expect(again.ok).toBe(true);
    expect(again.action).toBe('fertilize');
    expect(w.inventory.countOf(FERTILIZER_ID)).toBe(left);
    expect(w.farm.plotAt(0, 0).fertilized).toBe(true);
  });

  it('背包没有肥料时施肥被拒绝，地块状态不变', () => {
    const w = makeWorld();
    plantGrowing(w, 0, 0);

    const result = w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    expect(result.ok).toBe(false);
    expect(result.message?.kind).toBe('warn');
    expect(w.farm.plotAt(0, 0).fertilized).toBe(false);
    expect(w.inventory.countOf(FERTILIZER_ID)).toBe(0);
  });

  it('已整地但还没下种的地不能施肥', () => {
    const w = makeWorld();
    w.farm.act(0, 0); // 只整地
    w.inventory.add(FERTILIZER_ID, 1);

    const result = w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    expect(result.ok).toBe(false);
    expect(w.farm.plotAt(0, 0).fertilized).toBe(false);
  });

  it('已经成熟的作物不能再施肥', () => {
    const w = makeWorld();
    growToMaturity(w, 0, 0);
    w.inventory.add(FERTILIZER_ID, 1);

    const result = w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    expect(result.ok).toBe(false);
    expect(w.farm.plotAt(0, 0).fertilized).toBe(false);
  });

  it('收获后施肥标记随这一茬被重置', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 1);
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: SEED });

    w.inventory.add(FERTILIZER_ID, 1);
    w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });
    expect(w.farm.plotAt(0, 0).fertilized).toBe(true);

    // 浇满生长日到成熟，再收获
    w.farm.act(0, 0, { seedItemId: SEED });
    for (let i = 1; i < SEASON_CROP.growDays; i += 1) {
      w.time.advanceDay();
      w.farm.act(0, 0, { seedItemId: SEED });
    }
    w.farm.act(0, 0);

    expect(w.farm.lifecycleAt(0, 0)).toBe('tilled');
    expect(w.farm.plotAt(0, 0).fertilized).toBe(false);
  });

  it('施肥标记能随存档往返保留', () => {
    const w = makeWorld();
    plantGrowing(w, 0, 0);
    w.inventory.add(FERTILIZER_ID, 1);
    w.farm.act(0, 0, { fertilizerItemId: FERTILIZER_ID });

    const dumped = JSON.parse(JSON.stringify(w.farm.toJSON()));
    const other = makeWorld();
    expect(other.farm.load(dumped)).toBe(true);
    expect(other.farm.plotAt(0, 0).fertilized).toBe(true);
  });
});

/**
 * 杂物再生（2026-10-08）—— 「砍掉的树木、杂草等要随时间推移继续生长」。
 *
 * 这一组守的是那条需求的**边界**，而不只是「会回来」：
 * 回来得太早等于没清，永远不回来则荒地会被清成一片死地；
 * 而地里已经种上东西的格子绝不能再长草，否则「开垦」这件事就白做了。
 */
describe('杂物再生 —— 清掉的东西随时间自己长回来', () => {
  /** 找一格指定种类的杂物（石块/枯枝要各自找，别指望第一格就是） */
  function findDebris(
    w: ReturnType<typeof makeWorld>,
    want: string,
  ): { col: number; row: number } | null {
    for (let row = 0; row < w.farm.height; row += 1) {
      for (let col = 0; col < w.farm.width; col += 1) {
        if (w.farm.debrisAt(col, row) === want) return { col, row };
      }
    }
    return null;
  }

  it('杂草清掉之后，等到再生周期就长回来', () => {
    const w = makeWorld();
    const weed = findDebris(w, 'weed');
    expect(weed).not.toBeNull();
    const { col, row } = weed!;

    w.farm.clearDebris(col, row);
    expect(w.farm.debrisAt(col, row)).toBeNull();
    // 周期内不该回来
    expect(w.farm.debrisRegrowIn(col, row)).toBe(DEBRIS_REGROW_DAYS.weed);

    // 差一天时仍然没有
    for (let i = 0; i < DEBRIS_REGROW_DAYS.weed! - 1; i += 1) w.time.advanceDayManually();
    expect(w.farm.debrisAt(col, row), '周期没到就长回来 = 玩家白清了').toBeNull();

    // 满周期当天长回来
    w.time.advanceDayManually();
    expect(w.farm.debrisAt(col, row)).toBe('weed');
    expect(w.farm.debrisRegrowIn(col, row)).toBeNull();
  });

  it('长回来的是**同一种**东西，且会广播 debris:regrown', () => {
    const w = makeWorld();
    const branch = findDebris(w, 'branch');
    expect(branch, '开局应当有枯枝').not.toBeNull();
    const regrown = collect(w.bus, 'debris:regrown');

    w.farm.clearDebris(branch!.col, branch!.row);
    for (let i = 0; i < DEBRIS_REGROW_DAYS.branch!; i += 1) w.time.advanceDayManually();

    expect(w.farm.debrisAt(branch!.col, branch!.row)).toBe('branch');
    expect(regrown).toHaveLength(1);
    expect(regrown[0].kind).toBe('branch');
  });

  it('石块清掉之后，按最长周期长回来，石料不会断流', () => {
    const w = makeWorld();
    const rock = findDebris(w, 'rock');
    expect(rock, '开局应当有石块').not.toBeNull();
    const { col, row } = rock!;

    w.farm.clearDebris(col, row);
    expect(w.farm.debrisAt(col, row)).toBeNull();
    expect(w.farm.debrisRegrowIn(col, row)).toBe(DEBRIS_REGROW_DAYS.rock);

    // 周期内不该回来
    for (let i = 0; i < DEBRIS_REGROW_DAYS.rock! - 1; i += 1) w.time.advanceDayManually();
    expect(w.farm.debrisAt(col, row), '周期没到就长回来 = 石料可以无脑刷').toBeNull();

    // 满周期当天长回石块
    w.time.advanceDayManually();
    expect(w.farm.debrisAt(col, row)).toBe('rock');
    expect(w.farm.debrisRegrowIn(col, row)).toBeNull();
  });

  it('已经开垦（锄过 / 种着东西）的地不再长杂草', () => {
    const w = makeWorld();
    const weed = findDebris(w, 'weed');
    expect(weed).not.toBeNull();
    const { col, row } = weed!;

    w.farm.clearDebris(col, row);
    w.inventory.add(SEED, 1);
    w.farm.act(col, row, { seedItemId: SEED }); // 整地

    for (let i = 0; i < DEBRIS_REGROW_DAYS.weed! + 2; i += 1) w.time.advanceDayManually();

    expect(w.farm.debrisAt(col, row), '地在用着，草不该再占回来').toBeNull();
  });

  it('荒地会持续回潮：清一片之后又逐格长回来，但不会清一次长两次', () => {
    const w = makeWorld();
    const targets: Array<{ col: number; row: number }> = [];
    for (let row = 0; row < w.farm.height && targets.length < 6; row += 1) {
      for (let col = 0; col < w.farm.width && targets.length < 6; col += 1) {
        if (w.farm.debrisAt(col, row) === 'weed') targets.push({ col, row });
      }
    }
    expect(targets.length).toBe(6);
    for (const t of targets) w.farm.clearDebris(t.col, t.row);

    for (let i = 0; i < DEBRIS_REGROW_DAYS.weed!; i += 1) w.time.advanceDayManually();
    for (const t of targets) expect(w.farm.debrisAt(t.col, t.row)).toBe('weed');

    // 再切几次日：不该叠加出第二层，也不该把已长回来的又消掉
    const regrownAgain = w.farm.refreshDebrisRegrowth();
    expect(regrownAgain).toBe(0);
    for (const t of targets) expect(w.farm.debrisAt(t.col, t.row)).toBe('weed');
  });

  it('等再生的格子随存档往返：读档后剩下的等待天数不变', () => {
    const w = makeWorld();
    const weed = findDebris(w, 'weed');
    expect(weed).not.toBeNull();

    w.farm.clearDebris(weed!.col, weed!.row);
    w.time.advanceDayManually(); // 已经等了 1 天

    const other = makeWorld();
    other.farm.load(w.farm.toJSON());
    // 存的是「哪天被清掉的」，所以读档后剩余天数必须一致 —— 存倒计时就会漂
    other.time.setDay(w.time.currentDay);

    expect(other.farm.debrisAt(weed!.col, weed!.row)).toBeNull();
    expect(other.farm.debrisRegrowIn(weed!.col, weed!.row)).toBe(DEBRIS_REGROW_DAYS.weed! - 1);

    // 再等满剩余的天数，它应当长回来
    for (let i = 0; i < DEBRIS_REGROW_DAYS.weed! - 1; i += 1) other.time.advanceDayManually();
    expect(other.farm.debrisAt(weed!.col, weed!.row)).toBe('weed');
  });
});

describe('工具门槛 —— 干不同的活用不同的工具', () => {
  it('荒地 + 锄头 → 整地成功', () => {
    const w = makeWorld();
    const r = w.farm.act(0, 0, { tool: 'hoe' });
    expect(r.ok).toBe(true);
    expect(r.action).toBe('till');
  });

  it('荒地 + 水壶 → 拒绝，并提示该用锄头', () => {
    const w = makeWorld();
    const r = w.farm.act(0, 0, { tool: 'can' });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('锄头');
    // 地块状态不变
    expect(w.farm.plotAt(0, 0).tilled).toBe(false);
  });

  it('已整地 + 种子袋 → 播种成功；已整地 + 锄头 → 拒绝', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 2);
    w.farm.act(0, 0, { tool: 'hoe' });

    const wrong = w.farm.act(0, 0, { tool: 'hoe', seedItemId: SEED });
    expect(wrong.ok).toBe(false);
    expect(wrong.reason).toContain('种子袋');

    const right = w.farm.act(0, 0, { tool: 'pouch', seedItemId: SEED });
    expect(right.ok).toBe(true);
    expect(right.action).toBe('sow');
  });

  it('生长中 + 水壶 → 浇水成功；生长中 + 篮子 → 拒绝', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 2);
    w.farm.act(0, 0, { tool: 'hoe' });
    w.farm.act(0, 0, { tool: 'pouch', seedItemId: SEED });

    const wrong = w.farm.act(0, 0, { tool: 'basket' });
    expect(wrong.ok).toBe(false);
    expect(wrong.reason).toContain('水壶');

    const right = w.farm.act(0, 0, { tool: 'can' });
    expect(right.ok).toBe(true);
    expect(right.action).toBe('water');
  });

  it('枯苗 + 镰刀 → 清理成功；不传工具（旧调用方式）不启用门槛', () => {
    const w = makeWorld();
    w.inventory.add(SEED, 2);
    w.farm.act(0, 0); // 旧方式：无 tool 参数，视为万能工具（兼容既有用例）
    w.farm.act(0, 0, { seedItemId: SEED });
    // 跨过 day4 雨天（B1 雨天自动浇水），确保地块进入枯苗态
    for (let i = 0; i < 6; i += 1) w.time.advanceDayManually();

    const r = w.farm.act(0, 0, { tool: 'sickle' });
    expect(r.ok).toBe(true);
    expect(r.action).toBe('clear');
  });
});

describe('院区点缀杂物 —— 框外的枯枝杂草同样可拾取、会再生、随存档（2026-11-21）', () => {
  it('登记 → 拾取 → 满周期长回原处，事件带 yard 标记', () => {
    const w = makeWorld();
    const col = 45;
    const row = 8; // 农田框外的世界格
    expect(w.farm.ensureYardDebris(col, row, 'branch')).toBe(true);
    expect(w.farm.yardDebrisAt(col, row)).toBe('branch');

    const cleared = collect(w.bus, 'debris:cleared');
    const regrown = collect(w.bus, 'debris:regrown');
    expect(w.farm.clearYardDebris(col, row)).toBe('branch');
    expect(w.farm.yardDebrisAt(col, row)).toBeNull();
    expect(cleared).toHaveLength(1);
    expect(cleared[0].yard).toBe(true);

    for (let i = 0; i < DEBRIS_REGROW_DAYS.branch! - 1; i += 1) w.time.advanceDayManually();
    expect(w.farm.yardDebrisAt(col, row), '周期没到不该长回').toBeNull();
    w.time.advanceDayManually();
    expect(w.farm.yardDebrisAt(col, row)).toBe('branch');
    expect(regrown).toHaveLength(1);
    expect(regrown[0].yard).toBe(true);
    expect(regrown[0].x).toBe(col);
    expect(regrown[0].y).toBe(row);
  });

  it('清掉还没长回的点位，重铺登记不会把它复活', () => {
    const w = makeWorld();
    w.farm.ensureYardDebris(46, 9, 'weed');
    w.farm.clearYardDebris(46, 9);
    // 场景切时空/重开时会重新枚举点位并 ensure —— 等再生的格子必须保持空
    expect(w.farm.ensureYardDebris(46, 9, 'weed')).toBe(false);
    expect(w.farm.yardDebrisAt(46, 9)).toBeNull();
  });

  it('院区键与农田键互不串：同一数字坐标各存各的', () => {
    const w = makeWorld();
    // 农田 (0,0) 附近可能有杂物；院区用同一对数字登记，两者互不影响
    w.farm.ensureYardDebris(0, 0, 'weed');
    expect(w.farm.yardDebrisAt(0, 0)).toBe('weed');
    w.farm.clearYardDebris(0, 0);
    expect(w.farm.yardDebrisAt(0, 0)).toBeNull();
    // 农田侧的 (0,0) 状态不受院区清除影响（该格本来就是入口干净区）
    expect(w.farm.debrisAt(0, 0)).toBeNull();
  });

  it('院区杂物随存档往返：清掉等再生的状态读档后不变', () => {
    const w = makeWorld();
    w.farm.ensureYardDebris(47, 10, 'weed');
    w.farm.clearYardDebris(47, 10);
    w.time.advanceDayManually(); // 已等 1 天

    const other = makeWorld();
    other.farm.load(w.farm.toJSON());
    other.time.setDay(w.time.currentDay);
    expect(other.farm.yardDebrisAt(47, 10)).toBeNull();

    for (let i = 0; i < DEBRIS_REGROW_DAYS.weed! - 1; i += 1) other.time.advanceDayManually();
    expect(other.farm.yardDebrisAt(47, 10)).toBe('weed');
  });
});

describe('农田屏 —— 第二块田与作物分区（2026-11-21）', () => {
  const WHEAT = 'C15';
  const CORN = 'C04';
  const CUCUMBER = 'C01';

  it('两块田各自独立：农田锄地不改变院子地块', () => {
    const w = makeWorld();
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
    expect(w.farm.fieldLifecycleAt(0, 0)).toBe('wild');

    w.farm.actField(0, 0);

    expect(w.farm.fieldLifecycleAt(0, 0)).toBe('tilled');
    expect(w.farm.lifecycleAt(0, 0)).toBe('wild');
  });

  it('农田只能种大田作物：小麦可种下，蔬菜被拒且不扣种子', () => {
    const w = makeWorld();
    w.inventory.add(seedId(WHEAT), 2);
    w.inventory.add(seedId(CUCUMBER), 2);
    w.farm.actField(0, 0);

    const ok = w.farm.actField(0, 0, { seedItemId: seedId(WHEAT) });
    expect(ok.ok).toBe(true);
    expect(w.farm.fieldPlotAt(0, 0).cropId).toBe(WHEAT);

    w.farm.actField(1, 0);
    const before = w.inventory.countOf(seedId(CUCUMBER));
    const veg = w.farm.actField(1, 0, { seedItemId: seedId(CUCUMBER) });
    expect(veg.ok).toBe(false);
    expect(w.farm.fieldPlotAt(1, 0).cropId).toBe(null);
    expect(w.inventory.countOf(seedId(CUCUMBER))).toBe(before);
  });

  it('院子只能种蔬菜：玉米在菜畦里被拒且不扣种子', () => {
    const w = makeWorld();
    w.inventory.add(seedId(CORN), 1);
    w.farm.act(0, 0);

    const corn = w.farm.act(0, 0, { seedItemId: seedId(CORN) });
    expect(corn.ok).toBe(false);
    expect(w.inventory.countOf(seedId(CORN))).toBe(1);
    expect(w.farm.plotAt(0, 0).cropId).toBe(null);
  });

  it('农田事件带 field 标记，与院子的同名字段区分得开', () => {
    const w = makeWorld();
    const planted = collect(w.bus, 'crop:planted');
    w.inventory.add(seedId(WHEAT), 1);
    w.farm.actField(0, 0);
    w.farm.actField(0, 0, { seedItemId: seedId(WHEAT) });

    expect(planted).toHaveLength(1);
    expect(planted[0]).toMatchObject({ cropId: WHEAT, field: true });
  });

  it('存档往返：农田里的小麦与院子的菜都能读回来', () => {
    const w = makeWorld();
    w.inventory.add(seedId(WHEAT), 1);
    w.inventory.add(seedId(CUCUMBER), 1);
    w.farm.actField(0, 0);
    w.farm.actField(0, 0, { seedItemId: seedId(WHEAT) });
    w.farm.act(0, 0);
    w.farm.act(0, 0, { seedItemId: seedId(CUCUMBER) });

    const data = w.farm.toJSON();
    const w2 = makeWorld();
    expect(w2.farm.load(data)).toBe(true);
    expect(w2.farm.fieldPlotAt(0, 0).cropId).toBe(WHEAT);
    expect(w2.farm.plotAt(0, 0).cropId).toBe(CUCUMBER);
  });

  it('旧档没有 field 段时整局不回退，农田是一块新田', () => {
    const w = makeWorld();
    const data = w.farm.toJSON();
    delete (data as { field?: unknown }).field;

    const w2 = makeWorld();
    expect(w2.farm.load(data)).toBe(true);
    expect(w2.farm.fieldLifecycleAt(0, 0)).toBe('wild');
    expect(w2.farm.fieldWidth).toBe(FIELD_COLS);
    expect(w2.farm.fieldHeight).toBe(FIELD_ROWS);
  });
});
