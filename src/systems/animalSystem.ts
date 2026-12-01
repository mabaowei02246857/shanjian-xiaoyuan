import type { EventBus } from '../bus';
import {
  allAnimals,
  clampMood,
  isFeedItem,
  moodGainForFeed,
  SPECIES,
  speciesDef,
  SPECIES_IDS,
  yieldFor,
  type SpeciesId,
} from '../data/animals';
import type { TimeSystem } from './timeSystem';

/**
 * 畜牧系统（B3，阶段 1 系统层）。
 *
 * 职责：持有每只牲口的心情、上次投喂日与当日产出配额；处理投喂、收集，
 * 并在跨日时按「昨日是否喂过 + 当前心情」确定性挂账次日产出。
 *
 * 边界（与委托 / 出货箱同一套路）：本系统不碰背包与钱 —— 扣草料 / 饲料、
 * 产物入包等跨系统结算编排在 session 层；本模块不依赖 Phaser，可在 Node 下单测。
 *
 * 规则（2026-11-24 二次调整）：
 *  - 心情 0~5：投喂按喂养物增益上涨（草料 +1、精饲料 +2），漏喂一日 -1，保底 0；
 *  - 鸡每天先下 1 枚基础蛋；昨日喂过且心情 ≥4，再加 1 枚；
 *  - 猪 / 牛仍是昨日喂过才产，漏喂次日歇一天，0 份；
 *  - 统一按物种档案封顶，产出确定性可复现，不抽随机。
 */

/** 新动物开局心情（不白给高心情，也不至于首日就掉到下限） */
const INITIAL_MOOD = 2;

interface AnimalState {
  species: SpeciesId;
  /** 心情 0~5 */
  mood: number;
  /** 上次投喂的日期；0 = 从未喂过 */
  fedDay: number;
  /** 当日已挂账、待收集的产出份数 */
  yield: number;
  /** 产出挂账所属日期 */
  yieldDay: number;
  /** 已被卖掉：不再绘制、不参与跨日挂账，条目保留以免读档 id 错乱 */
  sold: boolean;
  /** 今日产物是否已经收过：防同一天读档时把已收的蛋重新补满 */
  collectedToday: boolean;
}

/** 对外快照（界面与编排层取用，不含内部日期细节） */
export interface AnimalSnapshot {
  id: string;
  species: SpeciesId;
  label: string;
  productItemId: string;
  mood: number;
  /** 今天是否已经喂过 */
  fedToday: boolean;
  /** 今日可收份数 */
  yield: number;
}

export type FeedResult =
  | { ok: true; animalId: string; mood: number }
  | { ok: false; reason: string };

export type CollectResult =
  | { ok: true; animalId: string; itemId: string; qty: number }
  | { ok: false; reason: string };

export type SellResult =
  | { ok: true; animalId: string; species: SpeciesId; label: string; sellPrice: number }
  | { ok: false; reason: string };

export type BuyAnimalResult =
  | { ok: true; animalId: string; species: SpeciesId; label: string; count: number; capacity: number }
  | { ok: false; reason: string };

export type ExpandResult =
  | { ok: true; species: SpeciesId; label: string; capacity: number; maxCapacity: number }
  | { ok: false; reason: string };

export class AnimalSystem {
  private readonly states = new Map<string, AnimalState>();
  /** 各物种当前棚容量（初始 = baseCapacity，扩舍增加；阶段 3） */
  private readonly capacity: Record<SpeciesId, number> = {
    chicken: SPECIES.chicken.baseCapacity,
    pig: SPECIES.pig.baseCapacity,
    cow: SPECIES.cow.baseCapacity,
  };

  constructor(private readonly bus: EventBus, private readonly time: TimeSystem) {
    for (const ref of allAnimals()) {
      this.states.set(ref.id, {
        species: ref.species,
        mood: INITIAL_MOOD,
        fedDay: 0,
        yield: 0,
        yieldDay: 0,
        sold: false,
        collectedToday: false,
      });
    }
    // 首日挂账：鸡先下一枚基础蛋，猪牛未喂过配额为 0；初始化不做漏喂心情衰减
    this.settleDay(time.currentDay, false);

    // 跨日结算与设施每日重置、出货箱隔夜结算同一订阅口，覆盖自动计时与手动「下一天」
    bus.on('time:changed', (p) => this.settleDay(p.day, true));
  }

  /** 全部在栏动物快照（按初始档案顺序在前、购买所得追加在后；已售出的不返回） */
  list(): AnimalSnapshot[] {
    const today = this.time.currentDay;
    const toSnapshot = (id: string, s: AnimalState): AnimalSnapshot => {
      const def = speciesDef(s.species);
      return {
        id,
        species: s.species,
        label: def.label,
        productItemId: def.productItemId,
        mood: s.mood,
        fedToday: s.fedDay === today,
        yield: s.yieldDay === today ? s.yield : 0,
      };
    };
    const out: AnimalSnapshot[] = [];
    const seen = new Set<string>();
    // 先按开局档案顺序铺开既有牲口
    for (const ref of allAnimals()) {
      const s = this.states.get(ref.id);
      if (s && !s.sold) {
        out.push(toSnapshot(ref.id, s));
        seen.add(ref.id);
      }
    }
    // 再追加购买所得、不在初始档案里的新条目（阶段 3）
    for (const [id, s] of this.states) {
      if (seen.has(id) || s.sold || !SPECIES_IDS.includes(s.species)) continue;
      out.push(toSnapshot(id, s));
      seen.add(id);
    }
    return out;
  }

  /** 某只在栏动物的快照；不存在或已售出返回 null */
  byId(animalId: string): AnimalSnapshot | null {
    return this.list().find((a) => a.id === animalId) ?? null;
  }

  /** 调试用：保留内部挂账日期与已收标记，便于端到端核对读档不补蛋 */
  debugStates(): Array<AnimalState & { id: string }> {
    return [...this.states.entries()].map(([id, s]) => ({ id, ...s }));
  }

  /** 今日可收份数 */
  todayYield(animalId: string): number {
    return this.byId(animalId)?.yield ?? 0;
  }

  /**
   * 投喂一只牲口。当日已喂过、不是喂养物都会拒绝；成功后记心情与投喂日。
   * 消耗草料 / 饲料由编排层在调用前先扣背包，本方法只改系统状态。
   */
  feed(animalId: string, feedItemId: string, day = this.time.currentDay): FeedResult {
    const s = this.states.get(animalId);
    if (!s) return { ok: false, reason: '没有这只牲口' };
    if (s.fedDay === day) return { ok: false, reason: '今天已经喂过了' };
    if (!isFeedItem(feedItemId)) return { ok: false, reason: '这东西不能喂牲口' };

    const gain = moodGainForFeed(feedItemId);
    s.mood = clampMood(s.mood + gain);
    s.fedDay = day;

    this.bus.emit('animal:fed', {
      animalId,
      species: s.species,
      feedItemId,
      mood: s.mood,
      day,
    });
    return { ok: true, animalId, mood: s.mood };
  }

  /** 收走当日挂账的产物；收走后配额清零，产物入包由编排层完成 */
  collect(animalId: string, day = this.time.currentDay): CollectResult {
    const s = this.states.get(animalId);
    if (!s) return { ok: false, reason: '没有这只牲口' };
    if (s.yieldDay !== day || s.yield <= 0) return { ok: false, reason: '今天没有可收的产物' };

    const def = speciesDef(s.species);
    const qty = s.yield;
    s.yield = 0;
    s.collectedToday = true;

    this.bus.emit('animal:collected', {
      animalId,
      species: s.species,
      itemId: def.productItemId,
      qty,
      mood: s.mood,
      day,
    });
    return { ok: true, animalId, itemId: def.productItemId, qty };
  }

  /**
   * 卖掉一只在栏牲口。标记售出后不再绘制、不参与跨日挂账；未收产物一并清零，
   * 钱由编排层入账。重复售卖 / 查无此畜都被拒绝。
   */
  sell(animalId: string): SellResult {
    const s = this.states.get(animalId);
    if (!s) return { ok: false, reason: '没有这只牲口' };
    if (s.sold) return { ok: false, reason: '这只已经卖掉了' };

    const def = speciesDef(s.species);
    s.sold = true;
    s.yield = 0;

    this.bus.emit('animal:sold', {
      animalId,
      species: s.species,
      sellPrice: def.sellPrice,
      day: this.time.currentDay,
    });
    return { ok: true, animalId, species: s.species, label: def.label, sellPrice: def.sellPrice };
  }

  /** 某物种在栏（未售出）只数 */
  countOf(species: SpeciesId): number {
    let n = 0;
    for (const s of this.states.values()) if (s.species === species && !s.sold) n += 1;
    return n;
  }

  /** 某物种当前棚容量 */
  capacityOf(species: SpeciesId): number {
    return this.capacity[species];
  }

  /** 某物种是否还能扩舍（未到封顶） */
  canExpand(species: SpeciesId): boolean {
    return this.capacity[species] < SPECIES[species].maxCapacity;
  }

  /**
   * 添购一只牲口（阶段 3）。容量校验通过后入栏，心情取初始值；钱由编排层扣。
   * 新动物 id 按物种序号顺延（含已售出的旧条目占位，避免读档 id 错乱）。
   */
  buyAnimal(species: SpeciesId): BuyAnimalResult {
    const def = speciesDef(species);
    const count = this.countOf(species);
    if (count >= this.capacity[species]) {
      return { ok: false, reason: `棚里已满（${count}/${this.capacity[species]}），先扩舍再添` };
    }

    const index = this.nextIndex(species);
    const id = `${species}-${index + 1}`;
    this.states.set(id, {
      species,
      mood: INITIAL_MOOD,
      fedDay: 0,
      yield: 0,
      yieldDay: 0,
      sold: false,
      collectedToday: false,
    });
    // 新牲口当天按既有规则挂一次配额（鸡先下基础蛋，猪牛未喂为 0）
    const s = this.states.get(id)!;
    const fedYesterday = false;
    s.yield = yieldFor(def, s.mood, fedYesterday);
    s.yieldDay = this.time.currentDay;

    this.bus.emit('animal:bought', { animalId: id, species, label: def.label, day: this.time.currentDay });
    return { ok: true, animalId: id, species, label: def.label, count: count + 1, capacity: this.capacity[species] };
  }

  /** 扩舍：提升某物种棚容量一档；已到封顶拒绝。花费由编排层扣 */
  expandBarn(species: SpeciesId): ExpandResult {
    const def = speciesDef(species);
    if (!this.canExpand(species)) {
      return { ok: false, reason: `${def.label}棚已到最大容量 ${def.maxCapacity}，不能再扩` };
    }
    this.capacity[species] += def.expandStep;
    this.bus.emit('animal:expanded', { species, label: def.label, capacity: this.capacity[species], day: this.time.currentDay });
    return { ok: true, species, label: def.label, capacity: this.capacity[species], maxCapacity: def.maxCapacity };
  }

  /** 某物种下一个可用序号（0 起）：取现存条目最大序号 +1；空栏从 0 起 */
  private nextIndex(species: SpeciesId): number {
    let max = -1;
    for (const [id, s] of this.states) {
      if (s.species !== species) continue;
      const m = /-(\d+)$/.exec(id);
      if (m) max = Math.max(max, Number(m[1]) - 1);
    }
    return max + 1;
  }

  /**
   * 挂账今日配额。`decay` 为 true 表示真正跨日：昨日漏喂的动物心情 -1；
   * 初始化 / 读档对齐当天时传 false，只按既有心情与投喂关系重算配额，不扣心情。
   * 同一天内重复调用幂等。
   */
  private settleDay(day: number, decay: boolean): void {
    for (const [, s] of this.states) {
      if (s.sold) continue;
      const def = speciesDef(s.species);
      // fedDay = 0 表示从未喂过，不能与 day=1 时的 day-1=0 撞判为「昨日喂过」
      const fedYesterday = s.fedDay > 0 && s.fedDay === day - 1;
      if (decay && !fedYesterday) s.mood = clampMood(s.mood - 1);
      s.yield = yieldFor(def, s.mood, fedYesterday);
      s.yieldDay = day;
      s.collectedToday = false;
    }
  }

  /** 序列化（含结算日期、各棚容量）；空状态不存字段由编排层判空 */
  toJSON(): {
    day: number;
    capacity: Record<SpeciesId, number>;
    animals: Record<string, { species: SpeciesId; mood: number; fedDay: number; yield: number; yieldDay: number; sold: boolean; collectedToday: boolean }>;
  } {
    const animals: Record<string, { species: SpeciesId; mood: number; fedDay: number; yield: number; yieldDay: number; sold: boolean; collectedToday: boolean }> = {};
    for (const [id, s] of this.states) {
      animals[id] = { ...s };
    }
    return { day: this.time.currentDay, capacity: { ...this.capacity }, animals };
  }

  /**
   * 读档：逐条容错恢复心情 / 投喂日 / 配额；存档日期与当天不一致时不带进今天，
   * 按当天重新结算（与委托同一口径）。非法条目回落到初始状态。
   */
  load(
    data:
      | { day?: number; capacity?: Record<string, number>; animals?: Record<string, unknown> }
      | undefined,
    today = this.time.currentDay,
  ): void {
    this.reset(today);
    // 容量容错恢复：缺省回初始容量，钳到 [初始, 封顶]；非法物种忽略
    if (data && typeof data.capacity === 'object' && data.capacity !== null) {
      for (const sid of SPECIES_IDS) {
        const def = SPECIES[sid];
        const raw = (data.capacity as Record<string, unknown>)[sid];
        const n = typeof raw === 'number' && Number.isInteger(raw) ? raw : def.baseCapacity;
        this.capacity[sid] = Math.max(def.baseCapacity, Math.min(def.maxCapacity, n));
      }
    }
    if (!data || data.day !== today || typeof data.animals !== 'object' || data.animals === null) return;

    for (const [id, raw] of Object.entries(data.animals)) {
      if (typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      if (typeof r.species !== 'string' || !SPECIES_IDS.includes(r.species as SpeciesId)) continue;
      const species = r.species as SpeciesId;
      const mood = typeof r.mood === 'number' && Number.isInteger(r.mood) ? clampMood(r.mood) : INITIAL_MOOD;
      const fedDay = typeof r.fedDay === 'number' && Number.isInteger(r.fedDay) && r.fedDay >= 0 ? r.fedDay : 0;
      const yieldQty = typeof r.yield === 'number' && Number.isInteger(r.yield) && r.yield >= 0 ? r.yield : 0;
      const yieldDay = typeof r.yieldDay === 'number' && Number.isInteger(r.yieldDay) ? r.yieldDay : 0;
      const sold = r.sold === true;
      // 老档没有 collectedToday：把 yieldDay 归零，强制按新规则补一次基础蛋；
      // 新档则原样保留，避免同一天读档把已收的蛋重新补满。
      const hasCollectedFlag = typeof r.collectedToday === 'boolean';
      const collectedToday = r.collectedToday === true;
      // 购买所得的新动物不在初始档案里：states 缺条目时按物种补建，读档才不会丢
      if (!this.states.has(id)) {
        this.states.set(id, {
          species,
          mood: INITIAL_MOOD,
          fedDay: 0,
          yield: 0,
          yieldDay: 0,
          sold: false,
          collectedToday: false,
        });
      }
      this.states.set(id, {
        species,
        mood,
        fedDay,
        yield: yieldQty,
        yieldDay: hasCollectedFlag ? yieldDay : 0,
        sold,
        collectedToday,
      });
    }
    // 只给「产出日不是今天」的条目补挂账（老档 / 跨日档）；今天已收的不动
    for (const [, s] of this.states) {
      if (s.sold || s.yieldDay === today) continue;
      const def = speciesDef(s.species);
      const fedYesterday = s.fedDay > 0 && s.fedDay === today - 1;
      s.yield = yieldFor(def, s.mood, fedYesterday);
      s.yieldDay = today;
      s.collectedToday = false;
    }
  }

  /** 清档重开：恢复初始心情与初始容量，按当天重新挂账 */
  reset(day = this.time.currentDay): void {
    this.states.clear();
    for (const sid of SPECIES_IDS) this.capacity[sid] = SPECIES[sid].baseCapacity;
    for (const ref of allAnimals()) {
      this.states.set(ref.id, {
        species: ref.species,
        mood: INITIAL_MOOD,
        fedDay: 0,
        yield: 0,
        yieldDay: 0,
        sold: false,
        collectedToday: false,
      });
    }
    this.settleDay(day, false);
  }
}
