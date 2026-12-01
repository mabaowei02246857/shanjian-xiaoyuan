import type { EventBus } from '../bus';
import { CROP_BY_ID } from '../data/crops';
import { FERTILIZER_ID, ITEM_BY_ID, qualityProduceId } from '../data/items';
import { debrisRegrowDays, daysUntilRegrown, hasRegrown, isDebrisRenewable } from '../data/regrow';
import { wiltToleranceDays, type SkillId } from '../data/skills';
import { TOOLS_BY_ID, toolForAction, type ToolId } from '../data/tools';
import { isRainy } from '../data/weather';
import { createEmptyPlot } from '../types/game';
import type { DebrisKind, PlotAction, PlotLifecycle, PlotState } from '../types/game';
import { getStage, getYield, gradeCrop, isSeasonFit } from './cropSystem';
import type { InventorySystem } from './inventorySystem';
import { actionLabel, plotLifecycle, transition } from './plotStateMachine';
import type { TimeSystem } from './timeSystem';

/**
 * 农田系统 —— 地块状态的持有者与动作执行者。
 *
 * 为什么把本来是 FarmScene 私有的地块数组搬到这里：
 * 约束一（状态与渲染分离）要求场景层「只把玩家操作翻译成事件、把事件渲染成画面」。
 * 原实现在 FarmScene 里同时持有地块状态、执行状态迁移并绘制画面，
 * 结果是生长规则可以单测、但**操作规则不能单测** —— 而后者正是任务 2.4
 * 「五种状态的非法迁移被明确拒绝」要验收的东西。
 * 搬进系统层之后，整条操作链可以在 Node 下逐条验证。
 *
 * 本模块不依赖 Phaser。
 */

/** 农田网格尺寸。与 FarmScene 的绘制参数同源，避免两处各写一份 */
export const FARM_COLS = 20;
export const FARM_ROWS = 13;

/**
 * 第二块田：农田屏（2026-11-21）。
 *
 * 院子的 20×13 只种蔬菜与经济作物；玉米/小麦/高粱这类大田作物在独立的
 * 「农田」一屏里种。田块比院子小，让「专门的大田」与「院里的菜畦」在
 * 体量上一眼分得开。
 */
/**
 * 农田第二块网格（2026-11-21）：16×8 格，只种大田作物（玉米/小麦/高粱）。
 * 比院子的 20×13 菜畦更宽、更浅，看起来像田而不像菜园；
 * 16 格宽是为了在 32px 砖上填满镜头中部（12 格时田块窄得像块菜地）。
 */
export const FIELD_COLS = 16;
export const FIELD_ROWS = 8;

export type MessageKind = 'info' | 'success' | 'warn';

/** 技能系统的只读视图：只取等级，避免农田系统反向持有整套技能状态 */
export type SkillReadonly = { levelOf: (skill: SkillId) => number };

/**
 * 杂物类型：点击清除后产出制造物资，是「低门槛即时反馈」的来源。
 *
 * 类型本身定义在 `types/game.ts`（跨层共享），这里重新导出 ——
 * 既让 `data/regrow.ts` 的再生周期表能引用它而不反向依赖系统层，
 * 也保住 `import { type DebrisKind } from '../systems/farmSystem'` 这些历史写法。
 */
export type { DebrisKind };

/**
 * 清理杂物同时产出的制造物资（需求 13 的原料来源）。
 *
 * 为什么把物资挂在「清理杂物」而不是新开一套采集交互：清杂物本来就有的动作，
 * 现在既给了材料、材料又能换钱或造东西 —— 玩家的实际收益变厚了，但没有多一步操作。
 *
 * 2026-10-01 起：清杂物**不再直接给钱**，价值统一由物资在 items.ts 里的 price 承载
 * （纤维 3 / 石料 4 / 木料 5）。「捡到即入背包」，想换钱就到货郎那儿卖。
 */
export const DEBRIS_MATERIAL: Record<DebrisKind, { itemId: string; qty: number }> = {
  weed: { itemId: 'material:fiber', qty: 1 },
  rock: { itemId: 'material:stone', qty: 1 },
  branch: { itemId: 'material:wood', qty: 1 },
};

/**
 * 一格杂物的存档条目。
 *
 * `clearedAt` = **被清掉的那一天**（若此刻还在场上则为 null）。
 * 存日期而不是存倒计时：见 data/regrow.ts 里 hasRegrown 的说明 ——
 * 玩家关掉游戏几天再回来，倒计时会停在原地，日期不会。
 */
export interface DebrisCell {
  kind: DebrisKind;
  clearedAt: number | null;
}

export interface FarmActionResult {
  ok: boolean;
  /**
   * 动作标签。`fertilize` 是施肥的结果标签 —— 施肥不改变地块生命周期，
   * 因此不进 PlotAction 状态机，仅用于场景层区分反馈特效。
   */
  action: PlotAction | 'fertilize';
  from: PlotLifecycle;
  to: PlotLifecycle;
  /** 失败原因，可直接展示 */
  reason?: string;
  /**
   * 给界面的反馈文案。
   * 由系统层**返回**而不是直接广播 `ui:message`，是为了让文案的发送方
   * 始终留在场景层 —— 系统层只产出领域结果，不决定用什么口吻告诉玩家。
   */
  message?: { text: string; kind: MessageKind };
}

const STAGE_LABEL: Record<string, string> = {
  seed: '种子',
  sprout: '幼芽',
  growing: '生长中',
  mature: '已成熟',
  wilted: '已枯萎',
};

export class FarmSystem {
  private grid: PlotState[][] = [];
  /** 农田屏的第二块田（只种大田作物）。结构与院子地块一致，故复用同一套动作 */
  private fieldGrid: PlotState[][] = [];
  /** 已上报过枯萎的地块，避免同一茬重复发事件 */
  private readonly witherReported = new Set<string>();
  /** 杂物：key = "col,row"，value = 杂草/石块。独立于地块状态机 */
  private debris = new Map<string, DebrisKind>();
  /**
   * 已被清掉的杂物格子：key = "col,row" → 是哪一种、第几天被清掉的。
   *
   * 为什么必须记住「被清掉的位置」而不是干脆把它从表里删掉：
   * 删掉之后就再也无从知道这里原先长过什么，也就无从谈「它什么时候长回来」。
   * 记下种类还能让回来的**是同一种东西** —— 拔掉的草长回草，
   * 而不是随机换成一棵树，那看起来会像 bug。
   *
   * 再生周期与例外（石块不会再回来）见 data/regrow.ts。
   */
  private clearedDebris = new Map<string, DebrisCell>();
  /**
   * 水车是否已修（由陈伯的服务开启）。修好后每日自动浇灌所有已播种地块 ——
   * 花出去的 500 文换来「不再需要手动浇水」的解放，也是终局条件之三的实物形态。
   */
  autoWater = false;

  constructor(
    private readonly bus: EventBus,
    private readonly time: TimeSystem,
    private readonly inventory: InventorySystem,
    private readonly cols: number = FARM_COLS,
    private readonly rows: number = FARM_ROWS,
    /**
     * 不吃杂物的格子（门前那一格）：坐标与 debris 的 col,row 同一套。
     * 名单由装配层（context）从门户数据推出来注入 —— farmSystem 被 worldMap 依赖，
     * 这里再去 import data/portals 就会成环（初始化期 DOORS 变 undefined）。
     */
    private readonly debrisSkip: ReadonlyArray<{ x: number; y: number }> = [],
    /**
     * 只读技能视图（可选）：用于耕种等级给出的断水宽容天数。不注入时按 0 级
     * （基准阈值）处理，既有用例与裸构造不受影响。
     */
    private readonly skill?: SkillReadonly,
  ) {
    this.reset();
    // 时间推进后：先让水车自动浇水（若已修），再做枯萎检测 ——
    // 顺序很重要：水车浇过的地不该在同一次推进里被判枯萎。
    // 订阅 time:changed 而不是 day:end：day:end 广播时 day 尚未 +1，
    // 读到的还是旧日期；time:changed 在 day 已更新后广播，时序正确。
    // witherReported 集合防重，读档（setDay）触发的重复检测不会误报。
    this.bus.on('time:changed', () => {
      // 水车已修，或当天下雨（B1）：都自动浇一遍。顺序仍在枯萎检测之前，
      // 浇过的地不该在同一次推进里被判枯萎。
      if (this.autoWater || isRainy(this.time.currentDay)) this.autoWaterAll();
      this.refreshAfterDayAdvance();
      this.refreshDebrisRegrowth();
    });
  }

  get width(): number {
    return this.cols;
  }

  get height(): number {
    return this.rows;
  }

  /** 农田屏那块田的列数/行数（与院子不同尺寸，界面按它画） */
  get fieldWidth(): number {
    return FIELD_COLS;
  }

  get fieldHeight(): number {
    return FIELD_ROWS;
  }

  /** 农田屏的地块状态 */
  fieldPlotAt(col: number, row: number): PlotState {
    return this.fieldGrid[row][col];
  }

  fieldLifecycleAt(col: number, row: number): PlotLifecycle {
    return plotLifecycle(this.fieldPlotAt(col, row), this.time.currentDay, this.wiltTolerance());
  }

  isInsideField(col: number, row: number): boolean {
    return col >= 0 && col < FIELD_COLS && row >= 0 && row < FIELD_ROWS;
  }

  plotAt(col: number, row: number): PlotState {
    return this.grid[row][col];
  }

  lifecycleAt(col: number, row: number): PlotLifecycle {
    return plotLifecycle(this.plotAt(col, row), this.time.currentDay, this.wiltTolerance());
  }

  /** 耕种等级给出的额外断水宽容天数；无技能引用时按基准 0 */
  private wiltTolerance(): number {
    return wiltToleranceDays(this.skill?.levelOf('farming') ?? 0);
  }

  isInside(col: number, row: number): boolean {
    return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
  }

  /**
   * 由地块当前状态推出「点一下」应当执行的动作。
   * 这使得玩家只需要一个操作（点击），而不用先选工具 —— 对应交互设计决策
   * 「以场景可供性替代工具切换」。
   */
  actionFor(state: PlotLifecycle): PlotAction {
    switch (state) {
      case 'wild':
        return 'till';
      case 'tilled':
        return 'sow';
      case 'growing':
        return 'water';
      case 'harvestable':
        return 'harvest';
      case 'wilted':
        return 'clear';
    }
  }

  /**
   * 对一块地执行一次操作。
   *
   * @param col 列
   * @param row 行
   * @param opts.seedItemId 播种时使用的种子物品编号；缺省表示没有可用的种子
   * @param opts.tool 当前选中的农具。工具栏上线后界面层总是携带；
   *   缺省（单测）视为「万能工具」跳过校验，避免既有用例逐个改签名 ——
   *   门槛本身由带 tool 的用例单独验证
   */
  act(
    col: number,
    row: number,
    opts: { seedItemId?: string | null; tool?: ToolId; fertilizerItemId?: string | null } = {},
  ): FarmActionResult {
    return this.actGrid(this.grid, this.cols, this.rows, false, col, row, opts);
  }

  /** 农田屏那块田的一次操作（坐标是田的局部格） */
  actField(    col: number,
    row: number,
    opts: { seedItemId?: string | null; tool?: ToolId; fertilizerItemId?: string | null } = {},
  ): FarmActionResult {
    return this.actGrid(this.fieldGrid, FIELD_COLS, FIELD_ROWS, true, col, row, opts);
  }

  /**
   * 仅供调试/e2e：把一格直接置为「已浇满水的成熟作物」。
   *
   * 正常玩法要一格格浇满 growDays 天水，截图脚本没法一天天推（节气还会
   * 把非适播期的生长速度打 0.6 折）。这里按 getStage 的规则反推一组合法
   * 状态：播在 2×growDays 天前、这些天每天都浇过 —— 即便全程非适播期，
   * 有效生长日也一定够成熟。不改存档结构，不碰其它格。
   */
  debugSetMature(col: number, row: number, cropId: string, isField = false): boolean {
    const crop = CROP_BY_ID.get(cropId);
    if (!crop) return false;
    const grid = isField ? this.fieldGrid : this.grid;
    const cols = isField ? FIELD_COLS : this.cols;
    const rows = isField ? FIELD_ROWS : this.rows;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return false;
    const today = this.time.currentDay;
    const span = crop.growDays * 2;
    // 不夹到第 1 天：开局第 1 天要演示成熟作物，就得让「播种日」落在开局之前，
    // 并按天补满浇水记录（getStage 只看区间内被浇过的天数）
    const plantedDay = today - span + 1;
    const wateredDays: number[] = [];
    for (let d = plantedDay; d <= today; d += 1) wateredDays.push(d);
    grid[row][col] = { tilled: true, cropId, plantedDay, wateredDays, fertilized: false };
    this.witherReported.delete(isField ? `field:${col},${row}` : this.key(col, row));
    return true;
  }

  private actGrid(
    grid: PlotState[][],
    cols: number,
    rows: number,
    isField: boolean,
    col: number,
    row: number,
    opts: { seedItemId?: string | null; tool?: ToolId; fertilizerItemId?: string | null },
  ): FarmActionResult {
    const day = this.time.currentDay;

    if (col < 0 || row < 0 || col >= cols || row >= rows) {
      const reason = `地块坐标 (${col}, ${row}) 超出农田范围`;
      this.bus.emit('plot:actionRejected', { x: col, y: row, action: 'till', from: 'wild', reason, day, field: isField || undefined });
      return { ok: false, action: 'till', from: 'wild', to: 'wild', reason };
    }

    const plot = grid[row][col];
    const from = plotLifecycle(plot, day, this.wiltTolerance());

    // 选中肥料时点地 → 施肥分支优先。施肥不改变地块生命周期（仍是生长中），
    // 因此不走浇水的工具门槛与状态机迁移；合法性在 applyFertilize 内校验。
    if (opts.fertilizerItemId === FERTILIZER_ID) {
      return this.applyFertilize(col, row, plot, from, day, isField);
    }

    const action = this.actionFor(from);

    // 工具门槛：「干不同的活用不同的工具」。工具不对直接拒绝 ——
    // 提示该用哪一件，让玩家从反馈里学会工具的分工。
    if (opts.tool !== undefined) {
      const need = toolForAction(action);
      if (opts.tool !== need) {
        const needName = TOOLS_BY_ID.get(need)?.name ?? need;
        const reason = `这一步要用${needName}`;
        this.reject(col, row, action, from, reason, day, isField);
        return {
          ok: false,
          action,
          from,
          to: from,
          reason,
          message: { text: `用错工具了 —— 这一步该用${needName}`, kind: 'warn' },
        };
      }
    }

    // 一切迁移都必须过状态机。「由状态推动作」理论上必然合法，
    // 但这里仍然走完整校验 —— 一旦将来有人给状态机加了限制而忘了改
    // actionFor，会在这一行立刻暴露，而不是悄悄执行一次非法迁移。
    const check = transition(from, action);
    if (!check.ok) {
      this.reject(col, row, action, from, check.reason, day, isField);
      return { ok: false, action, from, to: from, reason: check.reason };
    }

    switch (action) {
      case 'till':
        return this.applyTill(col, row, plot, from, day, isField);
      case 'sow':
        return this.applySow(col, row, plot, from, day, opts.seedItemId ?? null, isField);
      case 'water':
        return this.applyWater(col, row, plot, from, day, isField);
      case 'harvest':
        return this.applyHarvest(col, row, plot, from, day, isField);
      case 'clear':
        return this.applyClear(col, row, plot, from, day, isField);
      case 'wither':
        // 枯萎由时间推进（refreshAfterDayAdvance）触发，永远不该由玩家点击发起。
        // 这里显式拒绝而不是靠 `default` 兜底，是为了让这条不变量写在代码里 ——
        // 将来若有人把 wither 加进 actionFor，会在这里立刻被挡住。
        return {
          ok: false,
          action,
          from,
          to: from,
          reason: '枯萎由时间推进触发，不能主动执行',
        };
    }
  }

  /**
   * 水车自动浇灌：给所有「已播种且今天还没浇水」的地块浇一遍水。
   * 只对 growing / harvestable（作物在田）生效，空地与已浇过的跳过。
   * 每块地都发与手动浇水相同的 crop:watered 事件 —— 埋点与音效无需特判。
   *
   * @returns 本次自动浇了几个地块
   */
  autoWaterAll(): number {
    const day = this.time.currentDay;
    let n = 0;
    for (const [grid, cols, rows, isField] of [
      [this.grid, this.cols, this.rows, false] as const,
      [this.fieldGrid, FIELD_COLS, FIELD_ROWS, true] as const,
    ]) {
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const plot = grid[row][col];
          if (plot.cropId === null || plot.plantedDay === null) continue;
          if (plot.wateredDays.includes(day)) continue;
          plot.wateredDays.push(day);
          this.bus.emit('crop:watered', { x: col, y: row, day, field: isField || undefined });
          n += 1;
        }
      }
    }
    return n;
  }

  /**
   * 时间推进后调用：检查有没有地块刚刚枯萎。
   * 只在状态**首次**翻转时上报，避免同一茬连续多日重复计数污染埋点。
   */
  refreshAfterDayAdvance(): void {
    const day = this.time.currentDay;

    for (const [grid, cols, rows, isField] of [
      [this.grid, this.cols, this.rows, false] as const,
      [this.fieldGrid, FIELD_COLS, FIELD_ROWS, true] as const,
    ]) {
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const plot = grid[row][col];
          if (plot.cropId === null || plot.plantedDay === null) continue;

          const crop = CROP_BY_ID.get(plot.cropId);
          if (!crop) continue;

          const state = plotLifecycle(plot, day, this.wiltTolerance());
          const key = isField ? `field:${col},${row}` : this.key(col, row);
          if (state === 'wilted' && !this.witherReported.has(key)) {
            this.witherReported.add(key);
            this.bus.emit('crop:wilted', {
              cropId: crop.id,
              daysSincePlanted: day - plot.plantedDay,
              field: isField || undefined,
            });
            this.bus.emit('plot:stateChanged', {
              x: col,
              y: row,
              from: 'growing',
              to: 'wilted',
              action: 'wither',
              day,
              field: isField || undefined,
            });
          }
        }
      }
    }
  }

  /** 重开一局 */
  reset(): void {
    this.grid = Array.from({ length: this.rows }, () =>
      Array.from({ length: this.cols }, () => createEmptyPlot()),
    );
    this.fieldGrid = Array.from({ length: FIELD_ROWS }, () =>
      Array.from({ length: FIELD_COLS }, () => createEmptyPlot()),
    );
    this.witherReported.clear();
    this.spawnDebris();
  }

  // -------------------------------------------------------------------------
  // 杂物（杂草 / 石块）：低门槛即时反馈的来源
  // -------------------------------------------------------------------------

  /**
   * 生成开局杂物。
   *
   * 用固定种子（线性同余）而非 Math.random —— 这样每次重开、读档后
   * 杂草石块的位置**可复现**，测试能断言「开局必然有杂物」，
   * 也不会出现「同一份存档每次读档杂物位置乱跳」的怪象。
   *
   * 避开两处：
   *   - 最后一行：三位邻居站在那，杂物会长到他们脚边，看着不自然；
   *   - 左上角 3×3：院子的「入口」方向，开局保持整洁，玩家一进来
   *     就有几块能直接下手的空地，而不是被杂草石块挡在门口。
   */
  private spawnDebris(): void {
    this.debris.clear();
    this.clearedDebris.clear();
    let seed = 20260921;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    // 门口那一格永远不长杂物：杂草/石块是**画在门扇之上**的（分层按行排，
    // 门前那行比门所在的行靠前），一丛草插在双扇门正中间，推门时看不清门开没开。
    const doorFronts = new Set(this.debrisSkip.map((c) => `${c.x},${c.y}`));

    // 杂物密度（2026-10-27 下调）：原 85% 格子堆满，框内像一个塞满的矩形、
    // 视觉重心全压在农田里；现降到约一半 —— 石头 7%、枯枝 7%、杂草 36%，
    // 仍「荒着、有得清」，但留出空地，与框外点缀衔接而不是被框围住。
    for (let row = 0; row < this.rows - 1; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        if (row < 3 && col < 3) continue; // 入口 3×3 保持干净
        if (doorFronts.has(`${col},${row}`)) continue; // 门前一格保持干净，别糊在门扇上
        const r = rnd();
        if (r < 0.07) this.debris.set(`${col},${row}`, 'rock');
        else if (r < 0.14) this.debris.set(`${col},${row}`, 'branch');
        else if (r < 0.5) this.debris.set(`${col},${row}`, 'weed');
      }
    }
  }

  /** 某格是否有杂物 */
  debrisAt(col: number, row: number): DebrisKind | null {
    return this.debris.get(`${col},${row}`) ?? null;
  }

  /**
   * 清除一格杂物，返回被清掉的是哪一种。
   * 无杂物返回 null。产出物资由调用方入包（这里只负责改状态）。
   *
   * 清掉的格子**不被遗忘**，而是记进 `clearedDebris`（种类 + 当天日期），
   * 由 refreshDebrisRegrowth() 在换日时判断它该不该长回来。
   */
  clearDebris(col: number, row: number): DebrisKind | null {
    const key = `${col},${row}`;
    const kind = this.debris.get(key);
    if (!kind) return null;
    this.debris.delete(key);
    this.clearedDebris.set(key, { kind, clearedAt: this.time.currentDay });
    this.bus.emit('debris:cleared', { x: col, y: row, kind });
    return kind;
  }

  /**
   * 这一格被清掉的杂物过几天回来（null = 不会再回来 / 此刻并没有清掉过东西）。
   * 界面用它写「还有几天长回来」。
   */
  debrisRegrowIn(col: number, row: number): number | null {
    const cell = this.clearedDebris.get(`${col},${row}`);
    if (!cell || cell.clearedAt === null) return null;
    const period = debrisRegrowDays(cell.kind);
    return period === null ? null : daysUntilRegrown(cell.clearedAt, period, this.time.currentDay);
  }

  // -------------------------------------------------------------------------
  // 院区点缀杂物（2026-11-21）：农田框外满院铺的杂草/枯枝，同样可拾取割取。
  //
  // 与农田杂物共用同一套 debris / clearedDebris 存储与再生周期，只是键加
  // `yard:` 前缀、坐标用**世界格**（农田格是局部格，两套坐标会撞键）。
  // 院区没有「锄过/种着」的概念，再生只按周期判，不看地块状态。
  // 存档序列化走既有的 debris/clearedDebris 展平，键带前缀原样进出。
  // -------------------------------------------------------------------------

  private yardKey(col: number, row: number): string {
    return `yard:${col},${row}`;
  }

  /**
   * 登记一处院区杂物（场景按固定种子枚举点位时调用）。
   * 已有（长着或正在等再生）则不覆盖 —— 读档/切时空重铺时，
   * 玩家清掉还没长回来的点位不能因此「复活」。
   */
  ensureYardDebris(col: number, row: number, kind: DebrisKind): boolean {
    const key = this.yardKey(col, row);
    if (this.debris.has(key) || this.clearedDebris.has(key)) return false;
    this.debris.set(key, kind);
    return true;
  }

  /** 院区某世界格是否有杂物 */
  yardDebrisAt(col: number, row: number): DebrisKind | null {
    return this.debris.get(this.yardKey(col, row)) ?? null;
  }

  /** 清除一处院区杂物：与农田 clearDebris 同构，事件带 yard 标记供场景补画分流 */
  clearYardDebris(col: number, row: number): DebrisKind | null {
    const key = this.yardKey(col, row);
    const kind = this.debris.get(key);
    if (!kind) return null;
    this.debris.delete(key);
    this.clearedDebris.set(key, { kind, clearedAt: this.time.currentDay });
    this.bus.emit('debris:cleared', { x: col, y: row, kind, yard: true });
    return kind;
  }

  /**
   * 换日后的再生判定（2026-10-08）。
   *
   * 两条纪律：
   *
   *  1. **只长在荒着的格子上。** 玩家锄过的、种着东西的地，
   *     不会被凭空冒出来的杂草再占一次 —— 那等于让「开垦」这件事白做，
   *     而且地里蹦出一丛草看起来就是 bug。所以要求 `tilled === false`
   *     且地上没有作物（`cropId === null`）。
   *
   *  2. **只在周期到的那一天长回来一次。** 已经在场上长着的不重复铺，
   *     已经判定过的不重复播报 —— 存档反复触发 time:changed（读档 setDay）
   *     也不会因此多出一层草。
   *
   * @returns 这一轮长回来的格子数（测试与埋点用）
   */
  refreshDebrisRegrowth(): number {
    const today = this.time.currentDay;
    let regrown = 0;

    for (const [key, cell] of [...this.clearedDebris]) {
      if (cell.clearedAt === null) continue;
      if (!isDebrisRenewable(cell.kind)) {
        // 不会再回来的（石块）：条目留着没有意义，清掉以免存档无限增长
        this.clearedDebris.delete(key);
        continue;
      }
      const period = debrisRegrowDays(cell.kind);
      if (period === null) continue;
      if (!hasRegrown(cell.clearedAt, period, today)) continue;

      this.clearedDebris.delete(key);
      if (this.debris.has(key)) continue; // 已经长着了（理论上不该发生）

      const [col, row] = key.replace(/^yard:/, '').split(',').map(Number);
      if (key.startsWith('yard:')) {
        // 院区点缀：没有地块状态可言，周期一到就长回原处
        this.debris.set(key, cell.kind);
        this.bus.emit('debris:regrown', { x: col, y: row, kind: cell.kind, day: today, yard: true });
        regrown += 1;
        continue;
      }
      if (!this.isInside(col, row)) continue;
      const plot = this.grid[row][col];
      if (plot.tilled || plot.cropId !== null) continue; // 见纪律 1

      this.debris.set(key, cell.kind);
      this.bus.emit('debris:regrown', { x: col, y: row, kind: cell.kind, day: today });
      regrown += 1;
    }

    return regrown;
  }

  /** 序列化：展平为一维，尺寸随存档一并保存，便于校验 */
  toJSON(): {
    cols: number;
    rows: number;
    plots: PlotState[];
    debris: Array<[string, DebrisKind]>;
    /** 被清掉、等再生的格子。旧档没有这一段，缺省为空 */
    clearedDebris: Array<[string, DebrisCell]>;
    /** 农田屏第二块田（2026-11-21）。旧档没有这一段，读档按新田处理 */
    field?: { cols: number; rows: number; plots: PlotState[] };
  } {
    const plots: PlotState[] = [];
    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        plots.push(this.grid[row][col]);
      }
    }
    const fieldPlots: PlotState[] = [];
    for (let row = 0; row < FIELD_ROWS; row += 1) {
      for (let col = 0; col < FIELD_COLS; col += 1) {
        fieldPlots.push(this.fieldGrid[row][col]);
      }
    }
    return {
      cols: this.cols,
      rows: this.rows,
      plots,
      debris: [...this.debris.entries()],
      clearedDebris: [...this.clearedDebris.entries()],
      field: { cols: FIELD_COLS, rows: FIELD_ROWS, plots: fieldPlots },
    };
  }

  /**
   * 反序列化。
   * 尺寸不匹配或条目非法时**整体退回新局**，而不是部分恢复 ——
   * 半截存档比没有存档更难排查。
   */
  load(
    data:
      | {
          cols?: number;
          rows?: number;
          plots?: PlotState[];
          debris?: Array<[string, DebrisKind]>;
          clearedDebris?: Array<[string, DebrisCell]>;
          field?: { cols?: number; rows?: number; plots?: PlotState[] };
        }
      | undefined,
  ): boolean {
    if (!data || data.cols !== this.cols || data.rows !== this.rows) {
      this.reset();
      return false;
    }
    const plots = data.plots;
    if (!Array.isArray(plots) || plots.length !== this.cols * this.rows) {
      this.reset();
      return false;
    }

    this.witherReported.clear();
    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        const raw = plots[row * this.cols + col];
        this.grid[row][col] = normalizePlot(raw);
      }
    }

    // 农田屏第二块田：旧档没有 field 段 → 一块干净的新田（而不是重置整局）。
    // 尺寸对不上（未来改了田块大小）也只把这块退回新田，院子地块照常恢复。
    this.fieldGrid = Array.from({ length: FIELD_ROWS }, () =>
      Array.from({ length: FIELD_COLS }, () => createEmptyPlot()),
    );
    const savedField = data.field;
    if (
      savedField &&
      savedField.cols === FIELD_COLS &&
      savedField.rows === FIELD_ROWS &&
      Array.isArray(savedField.plots) &&
      savedField.plots.length === FIELD_COLS * FIELD_ROWS
    ) {
      for (let row = 0; row < FIELD_ROWS; row += 1) {
        for (let col = 0; col < FIELD_COLS; col += 1) {
          this.fieldGrid[row][col] = normalizePlot(savedField.plots[row * FIELD_COLS + col]);
        }
      }
    }

    // 恢复杂物。旧存档没有 debris 字段（迁移），则补一次生成，
    // 保证读旧档也不会出现「地里光秃秃没有杂物」的退化。
    this.debris.clear();
    if (Array.isArray(data.debris)) {
      for (const [k, kind] of data.debris) {
        if (kind === 'weed' || kind === 'rock' || kind === 'branch') this.debris.set(k, kind);
      }
    } else {
      this.spawnDebris();
    }

    // 恢复「等再生」的格子。旧档没有这一段 = 没有待再生的东西（而不是
    // 「所有格子都在等再生」）—— 否则读一次旧档会凭空长满一地草。
    this.clearedDebris.clear();
    if (Array.isArray(data.clearedDebris)) {
      for (const [k, cell] of data.clearedDebris) {
        if (!cell || typeof cell !== 'object') continue;
        const kind = cell.kind;
        if (kind !== 'weed' && kind !== 'rock' && kind !== 'branch') continue;
        if (cell.clearedAt !== null && !Number.isFinite(cell.clearedAt)) continue;
        this.clearedDebris.set(k, { kind, clearedAt: cell.clearedAt });
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // 各动作的效果施加。每个分支只负责「改状态 + 发事件」，
  // 合法性判定已经在上游由状态机完成。
  // -------------------------------------------------------------------------

  private applyTill(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    isField: boolean,
  ): FarmActionResult {
    plot.tilled = true;
    this.bus.emit('plot:acted', { x: col, y: row, action: 'till', field: isField || undefined });
    this.afterTransition(col, row, from, 'tilled', 'till', day, isField);
    this.time.countAction();
    return {
      ok: true,
      action: 'till',
      from,
      to: 'tilled',
      message: { text: '地锄好了，可以下种', kind: 'info' },
    };
  }

  private applySow(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    seedItemId: string | null,
    isField: boolean,
  ): FarmActionResult {
    if (!seedItemId) {
      const reason = '没有可用的种子';
      this.reject(col, row, 'sow', from, reason, day, isField);
      return {
        ok: false,
        action: 'sow',
        from,
        to: from,
        reason,
        message: { text: '背包里没有种子，去货郎那儿买一包', kind: 'warn' },
      };
    }

    const item = ITEM_BY_ID.get(seedItemId);
    if (!item || item.kind !== 'seed') {
      const reason = `选中的不是种子：${seedItemId}`;
      this.reject(col, row, 'sow', from, reason, day, isField);
      return { ok: false, action: 'sow', from, to: from, reason };
    }

    const crop = CROP_BY_ID.get(item.cropId);
    if (!crop) {
      const reason = `未找到作物配置：${item.cropId}`;
      this.reject(col, row, 'sow', from, reason, day, isField);
      return { ok: false, action: 'sow', from, to: from, reason };
    }

    /**
     * 分区限制（2026-11-21）：院子 ↔ 农田各管一类。
     *
     * 放在扣种子之前 —— 种错地方不能把种子吃掉，这是「操作没成功就不该有代价」
     * 的同一条纪律。提示直接告诉玩家该去哪儿种，而不是只说「不行」。
     */
    if (isField !== Boolean(crop.fieldCrop)) {
      const reason = isField
        ? `${crop.name}是蔬菜，要种在院子里的菜畦`
        : `${crop.name}是大田作物，要种到农田去（院子北面东侧的门）`;
      this.reject(col, row, 'sow', from, reason, day, isField);
      return {
        ok: false,
        action: 'sow',
        from,
        to: from,
        reason,
        message: { text: reason, kind: 'warn' },
      };
    }

    // 先扣种子再落地：种子不足时状态尚未改动
    const taken = this.inventory.remove(seedItemId, 1);
    if (!taken.ok) {
      this.reject(col, row, 'sow', from, taken.reason, day, isField);
      return { ok: false, action: 'sow', from, to: from, reason: taken.reason, message: { text: taken.reason, kind: 'warn' } };
    }

    plot.cropId = crop.id;
    plot.plantedDay = day;
    plot.wateredDays = [];
    plot.fertilized = false;
    this.witherReported.delete(isField ? `field:${col},${row}` : this.key(col, row));

    this.bus.emit('crop:planted', {
      cropId: crop.id,
      x: col,
      y: row,
      day,
      seasonFit: isSeasonFit(crop, this.time.currentSeason.id),
      field: isField || undefined,
    });
    this.afterTransition(col, row, from, 'growing', 'sow', day, isField);
    this.time.countAction();

    return {
      ok: true,
      action: 'sow',
      from,
      to: 'growing',
      message: { text: `播下了 ${crop.name}`, kind: 'success' },
    };
  }

  private applyWater(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    isField: boolean,
  ): FarmActionResult {
    const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
    if (!crop || plot.plantedDay === null) {
      const reason = '这块地上没有作物';
      this.reject(col, row, 'water', from, reason, day, isField);
      return { ok: false, action: 'water', from, to: from, reason };
    }

    // 同一天重复浇水：不报错、不计数、不改状态，只回一句提示。
    // 玩家连点两下不该被当成错误操作记进误操作率。
    if (plot.wateredDays.includes(day)) {
      return {
        ok: true,
        action: 'water',
        from,
        to: from,
        message: { text: `${crop.name}今天已经浇过了`, kind: 'info' },
      };
    }

    plot.wateredDays.push(day);
    this.bus.emit('crop:watered', { x: col, y: row, day, field: isField || undefined });

    // 浇水可能刚好把作物浇到成熟，因此迁移目标要用浇水后的阶段重算
    const stageAfter = getStage(crop, plot.plantedDay, plot.wateredDays, day, this.wiltTolerance());
    const to: PlotLifecycle = stageAfter === 'mature' ? 'harvestable' : 'growing';
    this.afterTransition(col, row, from, to, 'water', day, isField);
    this.time.countAction();

    return {
      ok: true,
      action: 'water',
      from,
      to,
      message:
        to === 'harvestable'
          ? { text: `${crop.name}熟了，可以收获`, kind: 'success' }
          : { text: `给 ${crop.name} 浇了水（${STAGE_LABEL[stageAfter] ?? stageAfter}）`, kind: 'info' },
    };
  }

  /**
   * 施肥：给生长中的作物施一包肥料，这一茬收成品质提一档。
   *
   * 与浇水同属照料，但施肥不改变生命周期、不占用农具，因此 act 在工具门槛
   * 之前就把「选中肥料」的点击分流到这里。合法性：必须已播种、未成熟、尚未施过、背包有肥料。
   */
  private applyFertilize(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    isField: boolean,
  ): FarmActionResult {
    const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;

    if (from !== 'growing' || !crop || plot.plantedDay === null) {
      const reason = '肥料要施在生长中的作物上';
      this.reject(col, row, 'water', from, reason, day, isField);
      return { ok: false, action: 'water', from, to: from, reason, message: { text: reason, kind: 'warn' } };
    }

    if (plot.fertilized) {
      return {
        ok: true,
        action: 'fertilize',
        from,
        to: from,
        message: { text: `${crop.name}已经施过肥了`, kind: 'info' },
      };
    }

    if (!this.inventory.has(FERTILIZER_ID, 1)) {
      const reason = '背包里没有肥料，去货郎那儿买一包';
      this.reject(col, row, 'water', from, reason, day, isField);
      return { ok: false, action: 'water', from, to: from, reason, message: { text: reason, kind: 'warn' } };
    }

    const taken = this.inventory.remove(FERTILIZER_ID, 1);
    if (!taken.ok) {
      this.reject(col, row, 'water', from, taken.reason, day, isField);
      return { ok: false, action: 'water', from, to: from, reason: taken.reason, message: { text: taken.reason, kind: 'warn' } };
    }

    plot.fertilized = true;
    this.bus.emit('crop:fertilized', { x: col, y: row, cropId: crop.id, day, field: isField || undefined });
    this.time.countAction();

    return {
      ok: true,
      action: 'fertilize',
      from,
      to: 'growing',
      message: { text: `给 ${crop.name} 施了肥，收成品质会更好`, kind: 'success' },
    };
  }

  private applyHarvest(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    isField: boolean,
  ): FarmActionResult {
    const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
    if (!crop) {
      const reason = '这块地上没有作物';
      this.reject(col, row, 'harvest', from, reason, day, isField);
      return { ok: false, action: 'harvest', from, to: from, reason };
    }

    // 收获时按浇水覆盖度与适播情况确定性判定品质（A1）；施过肥的这一茬提一档
    const quality = gradeCrop(crop, plot.plantedDay ?? day, plot.wateredDays, day, plot.fertilized);
    // 份数随品质走：普通 1 / 优质 2 / 极品 3（2026-11-29 完备化①）
    const amount = getYield(quality);
    const itemId = qualityProduceId(crop.id, quality);
    // 先入背包：背包满时拒绝收获，地块保持可收获状态，作物不会白白消失
    const added = this.inventory.add(itemId, amount);
    if (!added.ok) {
      this.reject(col, row, 'harvest', from, added.reason, day, isField);
      return {
        ok: false,
        action: 'harvest',
        from,
        to: from,
        reason: added.reason,
        message: { text: `背包满了，先卖掉一些再收`, kind: 'warn' },
      };
    }

    this.bus.emit('crop:harvested', { cropId: crop.id, yield: amount, day, quality, field: isField || undefined });

    plot.cropId = null;
    plot.plantedDay = null;
    plot.wateredDays = [];
    plot.fertilized = false;
    this.witherReported.delete(isField ? `field:${col},${row}` : this.key(col, row));

    this.afterTransition(col, row, from, 'tilled', 'harvest', day, isField);
    this.time.countAction();

    return {
      ok: true,
      action: 'harvest',
      from,
      to: 'tilled',
      message: { text: `收了 ${crop.name} ×${amount}，拿去货郎那儿能换钱`, kind: 'success' },
    };
  }

  private applyClear(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
    isField: boolean,
  ): FarmActionResult {
    const cropName = plot.cropId ? (CROP_BY_ID.get(plot.cropId)?.name ?? '作物') : '作物';

    plot.cropId = null;
    plot.plantedDay = null;
    plot.wateredDays = [];
    plot.fertilized = false;
    this.witherReported.delete(isField ? `field:${col},${row}` : this.key(col, row));

    this.afterTransition(col, row, from, 'tilled', 'clear', day, isField);

    return {
      ok: true,
      action: 'clear',
      from,
      to: 'tilled',
      message: { text: `${cropName}枯了，地还在`, kind: 'warn' },
    };
  }

  // -------------------------------------------------------------------------

  private afterTransition(
    col: number,
    row: number,
    from: PlotLifecycle,
    to: PlotLifecycle,
    action: PlotAction,
    day: number,
    isField = false,
  ): void {
    this.bus.emit('plot:stateChanged', { x: col, y: row, from, to, action, day, field: isField || undefined });
  }

  private reject(
    col: number,
    row: number,
    action: PlotAction,
    from: PlotLifecycle,
    reason: string,
    day: number,
    isField = false,
  ): void {
    this.bus.emit('plot:actionRejected', { x: col, y: row, action, from, reason, day, field: isField || undefined });
  }

  private key(col: number, row: number): string {
    return `${col},${row}`;
  }
}

/**
 * 把存档里的地块条目规范化为合法结构。
 * 任何字段缺失或类型不对都回退到默认值 —— 地块是高频写入的数据，
 * 一次半截写入就可能留下脏条目，不能让整局游戏起不来。
 */
function normalizePlot(raw: unknown): PlotState {
  if (!raw || typeof raw !== 'object') return createEmptyPlot();
  const p = raw as Partial<PlotState>;

  const tilled = p.tilled === true;
  const cropId = typeof p.cropId === 'string' && CROP_BY_ID.has(p.cropId) ? p.cropId : null;
  const plantedDay = typeof p.plantedDay === 'number' && Number.isFinite(p.plantedDay) ? p.plantedDay : null;
  const wateredDays = Array.isArray(p.wateredDays)
    ? p.wateredDays.filter((d): d is number => typeof d === 'number' && Number.isFinite(d))
    : [];
  const fertilized = p.fertilized === true;

  // 作物编号与播种日必须成对出现，缺一个就视为空地
  if (cropId === null || plantedDay === null) {
    return { tilled, cropId: null, plantedDay: null, wateredDays: [], fertilized: false };
  }
  return { tilled, cropId, plantedDay, wateredDays, fertilized };
}

/** 供界面复用的动作名（避免场景层再写一份文案表） */
export { actionLabel };
