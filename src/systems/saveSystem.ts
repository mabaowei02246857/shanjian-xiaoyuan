import type { EventBus } from '../bus';
import type { PlotState } from '../types/game';
import type { DebrisKind } from './farmSystem';
import type { KVStore } from './storage';

/**
 * 存档系统 —— 流程表任务 2.2 六模块之一、任务 2.9 的实现。
 *
 * 完成标准：「刷新页面后进度不丢失」。
 *
 * 设计取舍：本模块**不持有任何游戏状态**，只做两件事 ——
 * 把调用方给来的一份快照写进存储、把存储里的快照读出来还给调用方。
 * 这样存档模块不需要认识时间、背包、经济、关系各自的内部结构，
 * 将来任何一个系统改了内部字段，只要它自己的 toJSON/load 配套改好，
 * 存档模块一行都不用动。装配的活儿留在场景层（最上层）做。
 *
 * 本模块不依赖 Phaser 与 localStorage（存储经 KVStore 注入）。
 */

/** 存储键。带版本号，将来结构不兼容时直接换键名而不是原地改语义 */
export const SAVE_KEY = 'sjy.save.v1';


/** 当前存档结构版本 */
/**
 * 存档结构版本。**世界坐标体系或农田网格尺寸发生变化时必须 +1** ——
 * 旧档的地块索引与角色坐标会整体错位，validateSave 会据版本不符直接判为
 * 「没有存档」，游戏于是干净地重开一局，而不是带着错位数据跑起来。
 *
 * v2：TILE 48 → 32、农田 14×9 → 20×13（需求 11「格子缩小」），世界格坐标换算
 * v3：地图从「四区拼成一张 2688 高的大地图」改成「**四区各占一屏**（每区 640）」
 *     （2026-10-01，用户反馈「院子、村子都走不到屏幕顶端」）。
 *     区域划分与全部区域坐标都重排过，旧档里的格坐标在新版面上会落在墙里 ——
 *     与其让玩家一进游戏就被 findStandableNear 挪到莫名其妙的地方，
 *     不如干净地重开一局。
 */
export const SAVE_VERSION = 3;

/** 存档内容 */
export interface SaveGame {
  version: number;
  /** 存档时刻（毫秒时间戳） */
  savedAt: number;
  day: number;
  money: number;
  /** 时间流速（H3 自变量），缺省回退到默认 12 分钟 */
  speed?: number;
  /** 当日已累计的现实毫秒（自动计时进度），缺省视为 0 */
  dayElapsedMs?: number;
  inventory: Record<string, number>;
  relations: Record<string, number>;
  farm: {
    cols: number;
    rows: number;
    plots: PlotState[];
    /** 杂物（杂草/石块/枯枝）位置。旧存档无此字段，缺省则读档时重新生成 */
    debris?: Array<[string, DebrisKind]>;
    /**
     * 已被清掉、正在等再生的杂物格子：「哪一格、是哪一种、第几天被清掉的」
     * （2026-10-08）。旧存档无此字段 = 没有待再生的东西。
     */
    clearedDebris?: Array<[string, { kind: DebrisKind; clearedAt: number | null }]>;
  };
  /** 角色的世界格坐标。旧存档无此字段，缺省回出生点（屋内） */
  player?: { x: number; y: number };
  /** 水车是否已修（终局条件之三的真实形态）。旧存档缺省视为未修 */
  waterwheel?: boolean;
  /** 木箱带来的额外背包格数（需求 13）。旧档缺省 0 */
  bagSlots?: number;
  /** 大号水壶是否已造（需求 13）。旧档缺省未造 */
  wateringCan?: boolean;
  /**
   * 东侧设施的当日使用次数（2026-10-01）。
   * 旧档缺省 = 今天还没用过，读档时可正常使用 —— 不会因为旧档而少一天的机会。
   *
   * 2026-10-08 补上 `hits` 与 `regrow`。此前 `FacilitySystem.toJSON()` 已经
   * 存了 `hits`（砍到一半的树），但**这里没有把它带出去** —— 校验时被默默丢掉，
   * 于是「砍了 2 下、刷新页面又从头砍」而测试没发现（当时的断言只查了次数）。
   * 两件事一起修：带出去，并且补一条真正验「进度还在」的断言。
   */
  facility?: {
    day: number;
    used: Record<string, number>;
    /** 「设施id:点位序号」→ 已敲几下 */
    hits?: Record<string, number>;
    /** 「设施id:点位序号」→ 第几天被拿走的（再生周期的依据） */
    regrow?: Record<string, number>;
  };
}

/** 一次存档所需的全部数据，由场景层从各系统汇总 */
export type SaveSnapshot = Omit<SaveGame, 'version' | 'savedAt'>;

export class SaveSystem {
  private lastAt: number | null = null;

  constructor(
    private readonly bus: EventBus,
    private readonly store: KVStore,
    /** 时间源可注入，使单测不必依赖真实时钟 */
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** 最近一次成功存档的时刻，供界面显示「已保存」提示 */
  get lastSavedAt(): number | null {
    return this.lastAt;
  }

  /** 是否存在可读取的存档 */
  hasSave(): boolean {
    return this.read() !== null;
  }

  /** 写入存档 */
  save(snapshot: SaveSnapshot): boolean {
    const payload: SaveGame = { version: SAVE_VERSION, savedAt: this.now(), ...snapshot };
    try {
      this.store.set(SAVE_KEY, JSON.stringify(payload));
    } catch {
      // 存储写入失败（配额满 / 隐私模式）不应让游戏崩掉，只是这一局不落盘
      return false;
    }
    this.lastAt = payload.savedAt;
    this.bus.emit('save:written', { day: payload.day, at: payload.savedAt });
    return true;
  }

  /**
   * 读取存档。
   * 版本不符、结构缺失、JSON 损坏一律返回 null ——
   * 调用方看到 null 就走新开一局的流程，而不是带着半截数据继续跑。
   */
  load(): SaveGame | null {
    const data = this.read();
    if (!data) return null;
    this.bus.emit('save:loaded', { day: data.day });
    return data;
  }

  /** 清除存档（重开一局） */
  clear(): void {
    this.store.remove(SAVE_KEY);
    this.lastAt = null;
    this.bus.emit('save:cleared', {});
  }

  /** 导出为 JSON 字符串，对应交付物 D3 的数据归档需求 */
  exportJSON(): string | null {
    const data = this.read();
    return data ? JSON.stringify(data, null, 2) : null;
  }

  // -------------------------------------------------------------------------

  /** 读取并校验。校验不通过返回 null，不抛错 */
  private read(): SaveGame | null {
    let raw: string | null;
    try {
      raw = this.store.get(SAVE_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    return validateSave(parsed);
  }
}

/** 存档结构校验：宁可当作没有存档，也不要拿一份半截数据去初始化游戏 */
function validateSave(parsed: unknown): SaveGame | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const s = parsed as Partial<SaveGame>;

  if (s.version !== SAVE_VERSION) return null;
  if (typeof s.day !== 'number' || !Number.isFinite(s.day)) return null;
  if (typeof s.money !== 'number' || !Number.isFinite(s.money)) return null;
  if (!s.inventory || typeof s.inventory !== 'object') return null;
  if (!s.relations || typeof s.relations !== 'object') return null;
  if (!s.farm || !Array.isArray(s.farm.plots)) return null;
  if (typeof s.farm.cols !== 'number' || typeof s.farm.rows !== 'number') return null;
  if (s.farm.plots.length !== s.farm.cols * s.farm.rows) return null;

  return {
    version: s.version,
    savedAt: typeof s.savedAt === 'number' ? s.savedAt : 0,
    day: s.day,
    money: s.money,
    speed: typeof s.speed === 'number' ? s.speed : undefined,
    dayElapsedMs: typeof s.dayElapsedMs === 'number' ? s.dayElapsedMs : undefined,
    inventory: s.inventory as Record<string, number>,
    relations: s.relations as Record<string, number>,
    farm: {
      cols: s.farm.cols,
      rows: s.farm.rows,
      plots: s.farm.plots,
      debris: s.farm.debris,
      clearedDebris: s.farm.clearedDebris,
    },
    player:
      s.player &&
      typeof s.player.x === 'number' &&
      typeof s.player.y === 'number'
        ? { x: s.player.x, y: s.player.y }
        : undefined,
    waterwheel: s.waterwheel === true ? true : undefined,
    bagSlots: typeof s.bagSlots === 'number' && s.bagSlots > 0 ? s.bagSlots : undefined,
    wateringCan: s.wateringCan === true ? true : undefined,
    facility:
      s.facility && typeof s.facility.day === 'number' && s.facility.used && typeof s.facility.used === 'object'
        ? {
            day: s.facility.day,
            used: s.facility.used,
            hits: s.facility.hits,
            regrow: s.facility.regrow,
          }
        : undefined,
  };
}
