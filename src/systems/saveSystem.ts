import type { EventBus } from '../bus';
import type { PlotState } from '../types/game';
import type { DebrisKind } from './farmSystem';
import type { KVStore } from './storage';
import { SKILL_IDS } from '../data/skills';
import { SPECIES_IDS } from '../data/animals';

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
 *
 * ---------------------------------------------------------------------------
 * 2026-10-09 多平行时空改造：
 *
 * 原设计是「一个网站一个存档」（固定 key `sjy.save.v1`），想重新开始只能
 * `clear()` 把旧档整个删掉。现在改为**多槽位**：每个平行时空一个独立槽，
 * 玩家可同时保留多条进度、各自命名，进游戏时选择进入哪个时空。
 *
 * 存储布局：
 *   sjy.slots.v1            槽索引（id / 名字 / 创建时间），一份
 *   sjy.activeSlot.v1       当前激活槽 id（记住上次进的是哪个时空）
 *   sjy.save.v1.&lt;slotId&gt;    每个槽各自的 SaveGame JSON
 *
 * 旧 key `sjy.save.v1`（无后缀）在首次启动时自动迁移为槽 `slot_1`，
 * 老玩家的进度不会丢。
 */

/** 旧版单存档 key（仅用于一次性迁移，之后不再读写） */
export const SAVE_KEY = 'sjy.save.v1';

/** 槽索引 key */
export const SLOT_INDEX_KEY = 'sjy.slots.v1';
/** 激活槽 key */
export const ACTIVE_SLOT_KEY = 'sjy.activeSlot.v1';

/** 最多同时保留几个平行时空。localStorage 配额远够，这是给选择列表控长度的 */
export const MAX_SLOTS = 8;

/** 槽名长度上限（界面一行显示） */
export const MAX_SLOT_NAME_LEN = 12;

/** 槽的静态信息（索引里持久化的部分） */
export interface SlotMeta {
  /** 槽 id，形如 slot_1 */
  id: string;
  /** 玩家给这个时空起的名字 */
  name: string;
  /** 创建时刻（毫秒） */
  createdAt: number;
}

/** 槽 + 从存档里读出来的展示信息（选择界面用） */
export interface SlotInfo extends SlotMeta {
  /** 该时空已玩到第几天；存档缺失/损坏时为 null */
  day: number | null;
  /** 该存档最后保存时刻；无存档为 null */
  savedAt: number | null;
}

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
 * v4：v2 改造新增剧情 / 记忆 / 鱼图鉴 / 宴席四个可选片段。旧 v3 档缺省即各片段
 *     出厂默认值，无需字段转换；迁移链只把版本号抬到 4（见 migrateSave）。
 */
export const SAVE_VERSION = 4;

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
  /** 宽刃锄头 / 宽刃镰刀 / 锋利斧头是否已造（A8）。旧档缺省未造 */
  hoeCan?: boolean;
  sickleCan?: boolean;
  axeCan?: boolean;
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
  /** 图鉴收集集合 + 累计收入（A7）。旧档缺省 = 空图鉴、累计收入 0 */
  collection?: {
    collected?: string[];
    earned?: number;
  };
  /** 出货箱待结算清单（A6）。旧档缺省 = 空箱 */
  delivery?: {
    pending?: Record<string, number>;
  };
  /** 当日委托与最近告示板历史（A5）。旧档缺省 = 按当天新刷一条 */
  quest?: {
    templateId?: string;
    day?: number;
    done?: boolean;
    history?: Array<{ templateId?: string; day?: number; done?: boolean; expired?: boolean }>;
  };
  /** 四条技能线累计经验（B5）。旧档缺省 = 全 0 级 */
  skills?: Record<string, number>;
  /** 剧情篇章 / 节点 / 一次性事件（v2 StoryState）。旧档缺省 = 首幕、空节点空事件 */
  story?: {
    act?: string;
    nodes?: string[];
    events?: string[];
  };
  /** 各 NPC 最近记忆（v2 NpcMemory）。旧档缺省 = 空记忆 */
  memories?: Record<string, Array<{ kind: string; ref?: string; day: number; text: string }>>;
  /** 鱼图鉴：已发现鱼种 + 最佳尺寸（v2 FishJournal）。旧档缺省 = 空图鉴 */
  fishJournal?: {
    discovered?: string[];
    sizes?: Record<string, number>;
  };
  /** 节气活动 / 宴席邀请 / 提交菜品 / 最终结果（v2 FestivalState）。旧档缺省 = 空 */
  festival?: {
    events?: string[];
    invited?: string[];
    dishes?: Record<string, number>;
    result?: string;
  };
  /** 畜牧状态（B3）：每只牲口的心情 / 投喂日 / 当日配额 / 今日是否已收 / 是否已售；各棚容量（阶段 3）。旧档缺省 = 按初始档案重建 */
  animals?: {
    day: number;
    capacity?: Record<string, number>;
    animals: Record<string, { species: string; mood: number; fedDay: number; yield: number; yieldDay: number; sold?: boolean; collectedToday?: boolean }>;
  };
  /** 食槽存量（B3 阶段 2）：草料 / 精饲料份数。旧档缺省 = 空槽 */
  feeder?: { hay?: number; feed?: number };
}

/** 一次存档所需的全部数据，由场景层从各系统汇总 */
export type SaveSnapshot = Omit<SaveGame, 'version' | 'savedAt'>;

export class SaveSystem {
  private lastAt: number | null = null;
  /** 当前激活槽 id。为 null 时 save/load 都不工作（必须先选/建槽） */
  private activeSlotId: string | null = null;

  constructor(
    private readonly bus: EventBus,
    private readonly store: KVStore,
    /** 时间源可注入，使单测不必依赖真实时钟 */
    private readonly now: () => number = () => Date.now(),
  ) {
    this.migrateLegacySave();
    // 恢复上次的激活槽
    try {
      const active = this.store.get(ACTIVE_SLOT_KEY);
      if (active && this.readIndex().some((s) => s.id === active)) {
        this.activeSlotId = active;
      }
    } catch {
      // 读不到就当没有，不抛
    }
  }

  /** 最近一次成功存档的时刻（界面「已保存」toast 已按拍板移除，此状态保留供记录/调试） */
  get lastSavedAt(): number | null {
    return this.lastAt;
  }

  /** 当前激活槽 id（没有则 null） */
  get activeSlot(): string | null {
    return this.activeSlotId;
  }

  /**
   * 指定激活槽。之后 save/load 都落在这个槽上。
   * id 不在索引里时静默不生效（返回 false），防止脏 id 写花存储。
   */
  setActiveSlot(id: string): boolean {
    if (!this.readIndex().some((s) => s.id === id)) return false;
    this.activeSlotId = id;
    try {
      this.store.set(ACTIVE_SLOT_KEY, id);
    } catch {
      // 记不住上次进哪个时空而已，不影响本局
    }
    return true;
  }

  // ------------------------------------------------------------------
  // 槽位管理
  // ------------------------------------------------------------------

  /** 列出全部时空（按创建先后），附带每局的第几天与最后保存时间 */
  listSlots(): SlotInfo[] {
    return this.readIndex().map((meta) => {
      const data = this.readSlot(meta.id);
      return {
        ...meta,
        day: data ? data.day : null,
        savedAt: data ? data.savedAt : null,
      };
    });
  }

  /**
   * 创建一个新时空。名字会 trim 后使用。
   * 失败原因：空名 / 超长 / 槽位已满。
   */
  createSlot(rawName: string): { ok: true; slot: SlotMeta } | { ok: false; reason: string } {
    const name = rawName.trim();
    if (!name) return { ok: false, reason: '给这个时空起个名字吧' };
    if (name.length > MAX_SLOT_NAME_LEN) {
      return { ok: false, reason: `名字最多 ${MAX_SLOT_NAME_LEN} 个字` };
    }
    const meta = this.allocateSlot(name);
    if (!meta) {
      return { ok: false, reason: `最多保留 ${MAX_SLOTS} 个时空，先删掉不用的` };
    }
    this.activeSlotId = meta.id;
    try {
      this.store.set(ACTIVE_SLOT_KEY, meta.id);
    } catch {
      // 记不住上次进哪个时空而已，不影响本局
    }
    return { ok: true, slot: meta };
  }

  /**
   * 分配一个新槽位并写索引，**不设激活槽、不写存档**。
   * 给「创建时空」与「导入存档」共用；导入走这里才能把外部存档原样写进新槽。
   */
  private allocateSlot(name: string): SlotMeta | null {
    const index = this.readIndex();
    if (index.length >= MAX_SLOTS) return null;
    const id = this.nextSlotId(index);
    const meta: SlotMeta = { id, name, createdAt: this.now() };
    this.writeIndex([...index, meta]);
    return meta;
  }

  /** 重命名一个时空。id 不存在时返回 false */
  renameSlot(id: string, rawName: string): boolean {
    const name = rawName.trim();
    if (!name || name.length > MAX_SLOT_NAME_LEN) return false;
    const index = this.readIndex();
    const i = index.findIndex((s) => s.id === id);
    if (i < 0) return false;
    index[i] = { ...index[i], name };
    this.writeIndex(index);
    return true;
  }

  /**
   * 删除一个时空（连同它的进度一起抹掉）。
   * 若删的是当前激活槽，激活指针一并清空 —— 调用方（session）负责把游戏
   * 切到别的槽或新开一个，避免「激活槽没了但游戏还挂着旧内存状态」。
   */
  deleteSlot(id: string): void {
    this.writeIndex(this.readIndex().filter((s) => s.id !== id));
    try {
      this.store.remove(this.slotKey(id));
    } catch {
      // 槽存档本来就不存在也无所谓
    }
    if (this.activeSlotId === id) {
      this.activeSlotId = null;
      try {
        this.store.remove(ACTIVE_SLOT_KEY);
      } catch {
        // ignore
      }
    }
  }

  // ------------------------------------------------------------------
  // 存 / 读（针对激活槽）
  // ------------------------------------------------------------------

  /** 激活槽是否已有可读进度 */
  hasSave(): boolean {
    return this.activeSlotId !== null && this.readSlot(this.activeSlotId) !== null;
  }

  /** 写入当前激活槽。没选槽 / 配额满时返回 false，游戏不崩 */
  save(snapshot: SaveSnapshot): boolean {
    if (!this.activeSlotId) return false;
    const payload: SaveGame = { version: SAVE_VERSION, savedAt: this.now(), ...snapshot };
    try {
      this.store.set(this.slotKey(this.activeSlotId), JSON.stringify(payload));
    } catch {
      // 存储写入失败（配额满 / 隐私模式）不应让游戏崩掉，只是这一局不落盘
      return false;
    }
    this.lastAt = payload.savedAt;
    this.bus.emit('save:written', { day: payload.day, at: payload.savedAt });
    return true;
  }

  /**
   * 读取当前激活槽。
   * 版本不符、结构缺失、JSON 损坏一律返回 null ——
   * 调用方看到 null 就走新开一局的流程，而不是带着半截数据继续跑。
   */
  load(): SaveGame | null {
    if (!this.activeSlotId) return null;
    const data = this.readSlot(this.activeSlotId);
    if (!data) return null;
    this.bus.emit('save:loaded', { day: data.day });
    return data;
  }

  /**
   * 清空**全部**时空与索引（被试隔离 / 换主持人用）。
   * 与「删除单个时空」的区别：这是把整个存储清零，供可用性测试换下一位被试。
   */
  clear(): void {
    for (const s of this.readIndex()) {
      try {
        this.store.remove(this.slotKey(s.id));
      } catch {
        // ignore
      }
    }
    try {
      this.store.remove(SLOT_INDEX_KEY);
      this.store.remove(ACTIVE_SLOT_KEY);
    } catch {
      // ignore
    }
    this.activeSlotId = null;
    this.lastAt = null;
    this.bus.emit('save:cleared', {});
  }

  /** 导出当前激活槽为 JSON 字符串，对应交付物 D3 的数据归档需求 */
  exportJSON(): string | null {
    if (!this.activeSlotId) return null;
    const data = this.readSlot(this.activeSlotId);
    return data ? JSON.stringify(data, null, 2) : null;
  }

  /**
   * 导入一份外部存档 JSON：校验通过后写进一个**新时空**，不覆盖任何现有进度。
   *
   * - JSON 损坏 / 版本不符 / 结构不全 → 返回失败原因，不写存储；
   * - 槽位已满 → 失败，不留半拉槽位；
   * - 写入失败时回滚刚分配的槽位，避免留下一个空时空；
   * - 导入后**不自动切到新时空**，由调用方（界面）决定是否进入；
   * - 原存档的 `savedAt` 与字段原样保留，往返导出/导入不丢进度。
   */
  importJSON(
    raw: string,
    rawName?: string,
  ): { ok: true; slot: SlotMeta } | { ok: false; reason: string } {
    const text = (raw ?? '').trim();
    if (!text) return { ok: false, reason: '存档文件是空的' };

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, reason: '存档文件不是有效的 JSON' };
    }
    const data = validateSave(parsed);
    if (!data) return { ok: false, reason: '存档版本不符或已损坏，无法导入' };

    const index = this.readIndex();
    if (index.length >= MAX_SLOTS) {
      return { ok: false, reason: `最多保留 ${MAX_SLOTS} 个时空，先删掉不用的` };
    }

    let name = (rawName ?? '').trim();
    if (!name) name = '导入存档';
    if (name.length > MAX_SLOT_NAME_LEN) name = name.slice(0, MAX_SLOT_NAME_LEN);

    const meta = this.allocateSlot(name);
    if (!meta) {
      return { ok: false, reason: `最多保留 ${MAX_SLOTS} 个时空，先删掉不用的` };
    }

    try {
      this.store.set(this.slotKey(meta.id), JSON.stringify(data));
    } catch {
      // 回滚索引里刚分配的空槽，避免留下一个没有存档的时空
      this.writeIndex(this.readIndex().filter((s) => s.id !== meta.id));
      return { ok: false, reason: '本地存储写入失败，存档未导入' };
    }
    return { ok: true, slot: meta };
  }

  // ------------------------------------------------------------------
  // 内部
  // ------------------------------------------------------------------

  /** 槽存档 key */
  private slotKey(id: string): string {
    return `${SAVE_KEY}.${id}`;
  }

  /** 从索引里算下一个槽 id：slot_1, slot_2, … */
  /**
   * 生成新时空 id —— **永不复用已删除的 id**（2026-10-16）。
   *
   * 🔴 原来算的是「现有槽里最大编号 + 1」。删掉最后一个槽之后 index 变成空，
   * max 回到 0，于是新槽又叫 `slot_1` —— 和被删掉的那个**同名**。
   *
   * 后果不是「看起来一样」那么简单：删槽会触发 `startNewGame()`，
   * 那一串重置广播（time:changed / inventory:changed / money:changed …）
   * 产生的埋点记录会被打上 `slot_1`，于是**新时空的记录混进了旧时空的名下**。
   * 实测删完剩 11 条挂在已删除的 slot_1 上，谁看都以为是旧数据没清干净。
   *
   * 现在单独存一个单调递增的计数器（`sjy.slotSeq.v1`）：
   * id 只增不减，删掉的号码作废。这样任何一处按 id 引用的数据
   * （埋点、导出、日志）都不会因为「删了又建」而串味。
   */
  private nextSlotId(index: SlotMeta[]): string {
    const KEY = 'sjy.slotSeq.v1';
    let seq = 0;
    try {
      seq = Number(this.store.get(KEY) ?? '0') || 0;
    } catch {
      seq = 0;
    }
    // 兼容：老存档没有计数器时，从现有 id 的最大值起步，避免撞上已有号码
    for (const s of index) {
      const m = /^slot_(\d+)$/.exec(s.id);
      if (m) seq = Math.max(seq, Number(m[1]));
    }
    seq += 1;
    try {
      this.store.set(KEY, String(seq));
    } catch {
      // 存不了计数器也不该让建槽失败：退回「最大+1」，只是有撞号风险
    }
    return `slot_${seq}`;
  }

  private readIndex(): SlotMeta[] {
    let raw: string | null;
    try {
      raw = this.store.get(SLOT_INDEX_KEY);
    } catch {
      return [];
    }
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out: SlotMeta[] = [];
      for (const item of parsed) {
        if (
          item && typeof item === 'object' &&
          typeof (item as SlotMeta).id === 'string' &&
          typeof (item as SlotMeta).name === 'string'
        ) {
          const m = item as SlotMeta;
          out.push({ id: m.id, name: m.name, createdAt: typeof m.createdAt === 'number' ? m.createdAt : 0 });
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  private writeIndex(list: SlotMeta[]): void {
    this.store.set(SLOT_INDEX_KEY, JSON.stringify(list));
  }

  /**
   * 旧版单存档迁移：存储里有裸 `sjy.save.v1` 但还没有槽索引时，
   * 把它升格为第一个时空「初来小院」。已迁移过（索引非空）则直接清掉残留旧 key。
   */
  private migrateLegacySave(): void {
    let raw: string | null;
    try {
      raw = this.store.get(SAVE_KEY);
    } catch {
      return;
    }
    if (!raw) return;

    if (this.readIndex().length > 0) {
      // 索引已存在但旧 key 还在 = 迁移异常残留，删掉避免双份
      try {
        this.store.remove(SAVE_KEY);
      } catch {
        // ignore
      }
      return;
    }

    try {
      this.store.set(this.slotKey('slot_1'), raw);
      this.writeIndex([{ id: 'slot_1', name: '初来小院', createdAt: this.now() }]);
      this.store.set(ACTIVE_SLOT_KEY, 'slot_1');
      this.activeSlotId = 'slot_1';
      this.store.remove(SAVE_KEY);
    } catch {
      // 迁移失败就保持旧样子，下一次启动再试
    }
  }

  /** 读取并校验指定槽。校验不通过返回 null，不抛错 */
  private readSlot(id: string): SaveGame | null {
    let raw: string | null;
    try {
      raw = this.store.get(this.slotKey(id));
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
    const migrated = migrateSave(parsed);
    if (!migrated) return null;
    return validateSave(migrated);
  }
}

/**
 * 存档版本迁移链。
 *
 * 已知旧版本逐段升级到当前 SAVE_VERSION；未知 / 过新版本返回 null（判为损坏重开）。
 * v3 → v4：新增的四个片段都是可选的，缺省即出厂默认值，无需字段转换，
 * 这里只把版本号抬到 4，为后续真正需要搬字段的迁移预留链式入口。
 */
function migrateSave(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return null;
  const version = (raw as { version?: unknown }).version;
  if (version === SAVE_VERSION) return raw;
  if (version === 3) {
    return { ...(raw as object), version: SAVE_VERSION };
  }
  return null;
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
    hoeCan: s.hoeCan === true ? true : undefined,
    sickleCan: s.sickleCan === true ? true : undefined,
    axeCan: s.axeCan === true ? true : undefined,
    facility:
      s.facility && typeof s.facility.day === 'number' && s.facility.used && typeof s.facility.used === 'object'
        ? {
            day: s.facility.day,
            used: s.facility.used,
            hits: s.facility.hits,
            regrow: s.facility.regrow,
          }
        : undefined,
    collection: normalizeCollection(s.collection),
    delivery: normalizeDelivery(s.delivery),
    quest: normalizeQuest(s.quest),
    skills: normalizeSkills(s.skills),
    story: normalizeStory(s.story),
    memories: normalizeMemories(s.memories),
    fishJournal: normalizeFishJournal(s.fishJournal),
    festival: normalizeFestival(s.festival),
    animals: normalizeAnimals(s.animals),
    feeder: normalizeFeeder(s.feeder),
  };
}

/** 图鉴片段容错：只保留字符串 itemId 与非负有限累计收入；全空则不存该字段 */
function normalizeCollection(raw: SaveGame['collection']): SaveGame['collection'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const collected = Array.isArray(raw.collected)
    ? raw.collected.filter((id): id is string => typeof id === 'string')
    : undefined;
  const earned =
    typeof raw.earned === 'number' && Number.isFinite(raw.earned) && raw.earned >= 0
      ? Math.floor(raw.earned)
      : undefined;
  if (!collected && earned === undefined) return undefined;
  return { collected, earned };
}

/** 出货箱片段容错：只保留字符串 itemId 与正整数份数；全空则不存该字段。物品种类合法性由 delivery.load 再过滤 */
function normalizeDelivery(raw: SaveGame['delivery']): SaveGame['delivery'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const pending =
    raw.pending && typeof raw.pending === 'object'
      ? Object.fromEntries(
          Object.entries(raw.pending).filter(
            ([id, n]) => typeof id === 'string' && Number.isInteger(n) && n > 0,
          ),
        )
      : undefined;
  if (!pending || Object.keys(pending).length === 0) return undefined;
  return { pending };
}

/** 委托片段容错：当前条与历史逐项校验；模板合法性由 quest.load 再过滤 */
function normalizeQuest(raw: SaveGame['quest']): SaveGame['quest'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const normalizeEntry = (entry: { templateId?: string; day?: number; done?: boolean; expired?: boolean }) => {
    const templateId = typeof entry.templateId === 'string' ? entry.templateId : undefined;
    const day =
      typeof entry.day === 'number' && Number.isInteger(entry.day) && entry.day > 0 ? entry.day : undefined;
    if (!templateId || day === undefined) return null;
    return { templateId, day, done: entry.done === true, expired: entry.expired === true };
  };
  const current = normalizeEntry(raw);
  if (!current) return undefined;
  const history = Array.isArray(raw.history)
    ? raw.history
        .filter((entry): entry is { templateId?: string; day?: number; done?: boolean; expired?: boolean } => !!entry && typeof entry === 'object')
        .map(normalizeEntry)
        .filter((entry): entry is NonNullable<ReturnType<typeof normalizeEntry>> => entry !== null)
        .slice(0, 6)
    : undefined;
  return { ...current, history };
}

/** 技能经验片段容错：四条技能线逐项校验为非负有限整数，缺项补 0；不认识的键丢弃 */
function normalizeSkills(raw: SaveGame['skills']): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const id of SKILL_IDS) {
    const v = raw[id];
    out[id] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  }
  return out;
}

/** 剧情片段容错：篇章 / 节点 / 事件逐项过滤为字符串；全空则不存该字段 */
function normalizeStory(raw: SaveGame['story']): SaveGame['story'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const act = typeof raw.act === 'string' ? raw.act : undefined;
  const nodes = Array.isArray(raw.nodes)
    ? raw.nodes.filter((id): id is string => typeof id === 'string')
    : undefined;
  const events = Array.isArray(raw.events)
    ? raw.events.filter((id): id is string => typeof id === 'string')
    : undefined;
  if (!act && !nodes && !events) return undefined;
  return { act, nodes, events };
}

/** 记忆片段容错：逐 NPC 过滤合法条目（类别 / 文案 / 日期齐全）；空 NPC 键丢弃 */
function normalizeMemories(raw: SaveGame['memories']): SaveGame['memories'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: SaveGame['memories'] = {};
  for (const [npcId, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const entries = list
      .filter(
        (e): e is { kind: string; ref?: string; day: number; text: string } =>
          !!e &&
          typeof e === 'object' &&
          typeof (e as { kind?: unknown }).kind === 'string' &&
          typeof (e as { text?: unknown }).text === 'string' &&
          typeof (e as { day?: unknown }).day === 'number' &&
          Number.isFinite((e as { day: number }).day),
      )
      .map((e) => ({
        kind: e.kind,
        ref: typeof e.ref === 'string' ? e.ref : undefined,
        day: Math.floor(e.day),
        text: e.text,
      }));
    if (entries.length > 0) out[npcId] = entries;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 鱼图鉴片段容错：已发现列表过滤为字符串，尺寸只留非负有限数；全空则不存 */
function normalizeFishJournal(raw: SaveGame['fishJournal']): SaveGame['fishJournal'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const discovered = Array.isArray(raw.discovered)
    ? raw.discovered.filter((id): id is string => typeof id === 'string')
    : undefined;
  const sizes =
    raw.sizes && typeof raw.sizes === 'object'
      ? Object.fromEntries(
          Object.entries(raw.sizes).filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n >= 0),
        )
      : undefined;
  if (!discovered && !sizes) return undefined;
  return { discovered, sizes };
}

/** 宴席片段容错：活动 / 邀请过滤为字符串，菜品份数只留正整数，结果必须为字符串；全空则不存 */
function normalizeFestival(raw: SaveGame['festival']): SaveGame['festival'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const events = Array.isArray(raw.events)
    ? raw.events.filter((id): id is string => typeof id === 'string')
    : undefined;
  const invited = Array.isArray(raw.invited)
    ? raw.invited.filter((id): id is string => typeof id === 'string')
    : undefined;
  const dishes =
    raw.dishes && typeof raw.dishes === 'object'
      ? Object.fromEntries(
          Object.entries(raw.dishes).filter(([, n]) => typeof n === 'number' && Number.isInteger(n) && n > 0),
        )
      : undefined;
  const result = typeof raw.result === 'string' ? raw.result : undefined;
  if (!events && !invited && !dishes && !result) return undefined;
  return { events, invited, dishes, result };
}

/** 畜牧片段容错：日期为正整数，逐只心情 / 投喂日 / 配额校验为整数；物种合法性由 animalSystem.load 再过滤。全空则不存该字段 */
function normalizeAnimals(raw: SaveGame['animals']): SaveGame['animals'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const day = typeof raw.day === 'number' && Number.isInteger(raw.day) && raw.day > 0 ? raw.day : undefined;
  if (!raw.animals || typeof raw.animals !== 'object') return undefined;
  const out: NonNullable<SaveGame['animals']>['animals'] = {};
  for (const [id, a] of Object.entries(raw.animals)) {
    if (!a || typeof a !== 'object') continue;
    const species = typeof a.species === 'string' ? a.species : undefined;
    const mood = typeof a.mood === 'number' && Number.isInteger(a.mood) ? a.mood : undefined;
    const fedDay = typeof a.fedDay === 'number' && Number.isInteger(a.fedDay) && a.fedDay >= 0 ? a.fedDay : undefined;
    const yieldQty = typeof a.yield === 'number' && Number.isInteger(a.yield) && a.yield >= 0 ? a.yield : undefined;
    const yieldDay = typeof a.yieldDay === 'number' && Number.isInteger(a.yieldDay) ? a.yieldDay : undefined;
    if (!species || mood === undefined || fedDay === undefined || yieldQty === undefined || yieldDay === undefined) continue;
    const sold = a.sold === true;
    // 旧档没有 collectedToday：保持 undefined，让 animalSystem 按「老档」补一次基础蛋；
    // 新档原样保留，防同一天读档把已收的蛋重新补满。
    const collectedToday = typeof a.collectedToday === 'boolean' ? a.collectedToday : undefined;
    out[id] = { species, mood, fedDay, yield: yieldQty, yieldDay, sold, collectedToday };
  }
  if (day === undefined || Object.keys(out).length === 0) return undefined;
  // 各棚容量（阶段 3）：只保留合法物种，逐物种钳为非负整数；旧档缺省 / 越界由 animalSystem 回初始容量
  const capacity: Record<string, number> = {};
  if (raw.capacity && typeof raw.capacity === 'object') {
    for (const [sid, n] of Object.entries(raw.capacity)) {
      if (!SPECIES_IDS.includes(sid as (typeof SPECIES_IDS)[number])) continue;
      if (typeof n === 'number' && Number.isInteger(n) && n >= 0) capacity[sid] = n;
    }
  }
  return { day, capacity, animals: out };
}

/** 食槽片段容错：草料 / 精饲料份数钳为非负整数；全 0 则不存该字段 */
function normalizeFeeder(raw: SaveGame['feeder']): SaveGame['feeder'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const clean = (n: unknown): number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0;
  const hay = clean(raw.hay);
  const feed = clean(raw.feed);
  if (hay === 0 && feed === 0) return undefined;
  return { hay, feed };
}
