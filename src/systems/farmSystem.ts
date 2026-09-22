import type { EventBus } from '../bus';
import { CROP_BY_ID } from '../data/crops';
import { ITEM_BY_ID, produceId } from '../data/items';
import { TOOLS_BY_ID, toolForAction, type ToolId } from '../data/tools';
import { createEmptyPlot } from '../types/game';
import type { PlotAction, PlotLifecycle, PlotState } from '../types/game';
import { getStage, getYield, isSeasonFit } from './cropSystem';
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

export type MessageKind = 'info' | 'success' | 'warn';

/** 杂物类型：点击清除后给少量金钱，是「低门槛即时反馈」的来源 */
export type DebrisKind = 'weed' | 'rock' | 'branch';

/** 清除杂物给的金钱。杂草 1 文、石块 3 文 —— 石块更稀、更值钱 */
export const DEBRIS_REWARD: Record<DebrisKind, number> = { weed: 1, rock: 3, branch: 2 };

/**
 * 清理杂物同时产出的制造物资（需求 13 的原料来源）。
 *
 * 为什么把物资挂在「清理杂物」而不是新开一套采集交互：清杂物本来就有的动作，
 * 现在除了给钱还给材料 —— 玩家的实际收益变厚了，但没有多一步操作。
 */
export const DEBRIS_MATERIAL: Record<DebrisKind, { itemId: string; qty: number }> = {
  weed: { itemId: 'material:fiber', qty: 1 },
  rock: { itemId: 'material:stone', qty: 1 },
  branch: { itemId: 'material:wood', qty: 1 },
};

export interface FarmActionResult {
  ok: boolean;
  action: PlotAction;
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
  /** 已上报过枯萎的地块，避免同一茬重复发事件 */
  private readonly witherReported = new Set<string>();
  /** 杂物：key = "col,row"，value = 杂草/石块。独立于地块状态机 */
  private debris = new Map<string, DebrisKind>();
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
  ) {
    this.reset();
    // 时间推进后：先让水车自动浇水（若已修），再做枯萎检测 ——
    // 顺序很重要：水车浇过的地不该在同一次推进里被判枯萎。
    // 订阅 time:changed 而不是 day:end：day:end 广播时 day 尚未 +1，
    // 读到的还是旧日期；time:changed 在 day 已更新后广播，时序正确。
    // witherReported 集合防重，读档（setDay）触发的重复检测不会误报。
    this.bus.on('time:changed', () => {
      if (this.autoWater) this.autoWaterAll();
      this.refreshAfterDayAdvance();
    });
  }

  get width(): number {
    return this.cols;
  }

  get height(): number {
    return this.rows;
  }

  plotAt(col: number, row: number): PlotState {
    return this.grid[row][col];
  }

  lifecycleAt(col: number, row: number): PlotLifecycle {
    return plotLifecycle(this.plotAt(col, row), this.time.currentDay);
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
    opts: { seedItemId?: string | null; tool?: ToolId } = {},
  ): FarmActionResult {
    const day = this.time.currentDay;

    if (!this.isInside(col, row)) {
      const reason = `地块坐标 (${col}, ${row}) 超出农田范围`;
      this.bus.emit('plot:actionRejected', { x: col, y: row, action: 'till', from: 'wild', reason, day });
      return { ok: false, action: 'till', from: 'wild', to: 'wild', reason };
    }

    const plot = this.grid[row][col];
    const from = plotLifecycle(plot, day);
    const action = this.actionFor(from);

    // 工具门槛：「干不同的活用不同的工具」。工具不对直接拒绝 ——
    // 提示该用哪一件，让玩家从反馈里学会工具的分工。
    if (opts.tool !== undefined) {
      const need = toolForAction(action);
      if (opts.tool !== need) {
        const needName = TOOLS_BY_ID.get(need)?.name ?? need;
        const reason = `这一步要用${needName}`;
        this.reject(col, row, action, from, reason, day);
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
      this.reject(col, row, action, from, check.reason, day);
      return { ok: false, action, from, to: from, reason: check.reason };
    }

    switch (action) {
      case 'till':
        return this.applyTill(col, row, plot, from, day);
      case 'sow':
        return this.applySow(col, row, plot, from, day, opts.seedItemId ?? null);
      case 'water':
        return this.applyWater(col, row, plot, from, day);
      case 'harvest':
        return this.applyHarvest(col, row, plot, from, day);
      case 'clear':
        return this.applyClear(col, row, plot, from, day);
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
    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        const plot = this.grid[row][col];
        if (plot.cropId === null || plot.plantedDay === null) continue;
        if (plot.wateredDays.includes(day)) continue;
        plot.wateredDays.push(day);
        this.bus.emit('crop:watered', { x: col, y: row, day });
        n += 1;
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

    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        const plot = this.grid[row][col];
        if (plot.cropId === null || plot.plantedDay === null) continue;

        const crop = CROP_BY_ID.get(plot.cropId);
        if (!crop) continue;

        const state = plotLifecycle(plot, day);
        const key = this.key(col, row);
        if (state === 'wilted' && !this.witherReported.has(key)) {
          this.witherReported.add(key);
          this.bus.emit('crop:wilted', {
            cropId: crop.id,
            daysSincePlanted: day - plot.plantedDay,
          });
          this.bus.emit('plot:stateChanged', {
            x: col,
            y: row,
            from: 'growing',
            to: 'wilted',
            action: 'wither',
            day,
          });
        }
      }
    }
  }

  /** 重开一局 */
  reset(): void {
    this.grid = Array.from({ length: this.rows }, () =>
      Array.from({ length: this.cols }, () => createEmptyPlot()),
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
    let seed = 20260921;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    // 约 45% 的格子长草（每格还会在渲染层叠 1–3 株，见 FarmScene.createDebris），
    // 石块另算 10% —— 草地要一眼看出「荒着」，石头太多会变成障碍赛
    for (let row = 0; row < this.rows - 1; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        if (row < 3 && col < 3) continue; // 入口 3×3 保持干净
        const r = rnd();
        if (r < 0.1) this.debris.set(`${col},${row}`, 'rock');
        else if (r < 0.2) this.debris.set(`${col},${row}`, 'branch');
        else if (r < 0.55) this.debris.set(`${col},${row}`, 'weed');
      }
    }
  }

  /** 某格是否有杂物 */
  debrisAt(col: number, row: number): DebrisKind | null {
    return this.debris.get(`${col},${row}`) ?? null;
  }

  /**
   * 清除一格杂物，返回获得的金钱。
   * 无杂物返回 0。钱通过经济系统入账（调用方负责），这里只算「该给多少」。
   */
  clearDebris(col: number, row: number): DebrisKind | null {
    const key = `${col},${row}`;
    const kind = this.debris.get(key);
    if (!kind) return null;
    this.debris.delete(key);
    this.bus.emit('debris:cleared', { x: col, y: row, kind });
    return kind;
  }

  /** 序列化：展平为一维，尺寸随存档一并保存，便于校验 */
  toJSON(): { cols: number; rows: number; plots: PlotState[]; debris: Array<[string, DebrisKind]> } {
    const plots: PlotState[] = [];
    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        plots.push(this.grid[row][col]);
      }
    }
    return { cols: this.cols, rows: this.rows, plots, debris: [...this.debris.entries()] };
  }

  /**
   * 反序列化。
   * 尺寸不匹配或条目非法时**整体退回新局**，而不是部分恢复 ——
   * 半截存档比没有存档更难排查。
   */
  load(
    data: { cols?: number; rows?: number; plots?: PlotState[]; debris?: Array<[string, DebrisKind]> } | undefined,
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

    // 恢复杂物。旧存档没有 debris 字段（迁移），则补一次生成，
    // 保证读旧档也不会出现「地里光秃秃没有杂物」的退化。
    this.debris.clear();
    if (Array.isArray(data.debris)) {
      for (const [k, kind] of data.debris) {
        if (kind === 'weed' || kind === 'rock') this.debris.set(k, kind);
      }
    } else {
      this.spawnDebris();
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
  ): FarmActionResult {
    plot.tilled = true;
    this.bus.emit('plot:acted', { x: col, y: row, action: 'till' });
    this.afterTransition(col, row, from, 'tilled', 'till', day);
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
  ): FarmActionResult {
    if (!seedItemId) {
      const reason = '没有可用的种子';
      this.reject(col, row, 'sow', from, reason, day);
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
      this.reject(col, row, 'sow', from, reason, day);
      return { ok: false, action: 'sow', from, to: from, reason };
    }

    const crop = CROP_BY_ID.get(item.cropId);
    if (!crop) {
      const reason = `未找到作物配置：${item.cropId}`;
      this.reject(col, row, 'sow', from, reason, day);
      return { ok: false, action: 'sow', from, to: from, reason };
    }

    // 先扣种子再落地：种子不足时状态尚未改动
    const taken = this.inventory.remove(seedItemId, 1);
    if (!taken.ok) {
      this.reject(col, row, 'sow', from, taken.reason, day);
      return { ok: false, action: 'sow', from, to: from, reason: taken.reason, message: { text: taken.reason, kind: 'warn' } };
    }

    plot.cropId = crop.id;
    plot.plantedDay = day;
    plot.wateredDays = [];
    this.witherReported.delete(this.key(col, row));

    this.bus.emit('crop:planted', {
      cropId: crop.id,
      x: col,
      y: row,
      day,
      seasonFit: isSeasonFit(crop, this.time.currentSeason.id),
    });
    this.afterTransition(col, row, from, 'growing', 'sow', day);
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
  ): FarmActionResult {
    const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
    if (!crop || plot.plantedDay === null) {
      const reason = '这块地上没有作物';
      this.reject(col, row, 'water', from, reason, day);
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
    this.bus.emit('crop:watered', { x: col, y: row, day });

    // 浇水可能刚好把作物浇到成熟，因此迁移目标要用浇水后的阶段重算
    const stageAfter = getStage(crop, plot.plantedDay, plot.wateredDays, day);
    const to: PlotLifecycle = stageAfter === 'mature' ? 'harvestable' : 'growing';
    this.afterTransition(col, row, from, to, 'water', day);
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

  private applyHarvest(
    col: number,
    row: number,
    plot: PlotState,
    from: PlotLifecycle,
    day: number,
  ): FarmActionResult {
    const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
    if (!crop) {
      const reason = '这块地上没有作物';
      this.reject(col, row, 'harvest', from, reason, day);
      return { ok: false, action: 'harvest', from, to: from, reason };
    }

    const amount = getYield();
    // 先入背包：背包满时拒绝收获，地块保持可收获状态，作物不会白白消失
    const added = this.inventory.add(produceId(crop.id), amount);
    if (!added.ok) {
      this.reject(col, row, 'harvest', from, added.reason, day);
      return {
        ok: false,
        action: 'harvest',
        from,
        to: from,
        reason: added.reason,
        message: { text: `背包满了，先卖掉一些再收`, kind: 'warn' },
      };
    }

    this.bus.emit('crop:harvested', { cropId: crop.id, yield: amount, day });

    plot.cropId = null;
    plot.plantedDay = null;
    plot.wateredDays = [];
    this.witherReported.delete(this.key(col, row));

    this.afterTransition(col, row, from, 'tilled', 'harvest', day);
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
  ): FarmActionResult {
    const cropName = plot.cropId ? (CROP_BY_ID.get(plot.cropId)?.name ?? '作物') : '作物';

    plot.cropId = null;
    plot.plantedDay = null;
    plot.wateredDays = [];
    this.witherReported.delete(this.key(col, row));

    this.afterTransition(col, row, from, 'tilled', 'clear', day);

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
  ): void {
    this.bus.emit('plot:stateChanged', { x: col, y: row, from, to, action, day });
  }

  private reject(
    col: number,
    row: number,
    action: PlotAction,
    from: PlotLifecycle,
    reason: string,
    day: number,
  ): void {
    this.bus.emit('plot:actionRejected', { x: col, y: row, action, from, reason, day });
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

  // 作物编号与播种日必须成对出现，缺一个就视为空地
  if (cropId === null || plantedDay === null) {
    return { tilled, cropId: null, plantedDay: null, wateredDays: [] };
  }
  return { tilled, cropId, plantedDay, wateredDays };
}

/** 供界面复用的动作名（避免场景层再写一份文案表） */
export { actionLabel };
