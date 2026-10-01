import type { AnalyticsRecord } from './analyticsSystem';
import { categoryOf, isPlayerStep, labelOf, type EventCategory } from '../data/analyticsSpec';
import { USABILITY_TASKS } from '../data/tasks';

/**
 * 指标计算（流程表 5.6「埋点面板可视化」的计算内核）。
 *
 * 完成标准写的是「完成率、耗时、操作次数可实时查看」，这三个量都要能从
 * 原始的埋点流水里算出来。本文件就是那个从流水到指标的换算，**全是纯函数**：
 * 输入事件数组与当前时刻，输出一份 SessionMetrics；不读时钟、不碰 Phaser、
 * 不写存储。于是它可以被单测穷举，也可以被离线脚本复用 ——
 * 测试现场看到的数字与事后报告里的数字，走的是同一段代码，不会对不上。
 *
 * 会话起点（startedAt）的取法：优先认 `session:start` 这条记录，
 * 没有就退到第一条记录。这样即使有人手动构造了一份只有事件流的导出数据，
 * 也仍然算得出来。
 */

/** 开局事件的名称，与 events.ts / analyticsSystem 保持一致 */
export const SESSION_START_EVENT = 'session:start';

/** 首次播种耗时的数据来源 —— H1 的因变量就取它 */
export const FIRST_PLANT_EVENT = 'crop:planted';

/** 一个条件的达成情况 */
export interface ConditionProgress {
  label: string;
  done: boolean;
  /** 达成时刻（绝对毫秒时间戳）；未达成为 null */
  atMs: number | null;
}

/** 一张任务卡的进度 */
export interface TaskProgress {
  id: string;
  order: string;
  short: string;
  brief: string;
  done: boolean;
  /** 达成时刻 */
  doneAtMs: number | null;
  /** 统计窗口起点：上一张卡完成的时刻；第一张卡取会话起点 */
  startAtMs: number | null;
  /** 完成耗时（毫秒）；未完成为 null */
  durationMs: number | null;
  /** 操作步数（action + error 的条数，见 analyticsSpec 的口径说明） */
  steps: number;
  /** 无效点击次数（ui:mistap） */
  mistaps: number;
  /** 被状态机拒绝的操作次数（plot:actionRejected） */
  rejects: number;
  conditions: ConditionProgress[];
}

/** 一次会话的完整指标 */
export interface SessionMetrics {
  /** 会话起点 */
  startedAt: number;
  /** 计算时刻 */
  now: number;
  /** 会话已进行的时长 */
  elapsedMs: number;
  /** 本次会话内的记录条数（不含更早会话的残留） */
  total: number;
  /** 操作步数合计 */
  steps: number;
  /** 无效输入合计（无效点击 + 被拒操作） */
  errors: number;
  /** 误操作率 = 无效输入 /（操作 + 无效输入），0..1 */
  errorRate: number;
  /** 首次播种耗时（毫秒）；从未播种为 null —— H1 的核心指标 */
  firstPlantMs: number | null;
  /** 场景提示出现次数（H1 的自变量侧） */
  hints: number;
  /** 关键动作的首次出现时刻（相对会话起点），用于看学习曲线 */
  firsts: Array<{ name: string; label: string; atMs: number | null }>;
  tasks: TaskProgress[];
  /** 已完成任务数 */
  doneCount: number;
  /** 完成率 0..1 */
  completionRate: number;
  /** 四类计数 */
  byCategory: Record<EventCategory, number>;
  /** 事件计数排行（降序） */
  counts: Array<{ name: string; label: string; count: number; category: EventCategory }>;
}

/** 面板上「关键动作首次出现」要盯的事件，按核心循环顺序排 */
const FIRST_WATCH: ReadonlyArray<string> = [
  'plot:acted',
  'crop:planted',
  'crop:watered',
  'crop:harvested',
  'trade:sold',
  'npc:interact',
  'relation:stageChanged',
  'craft:done',
  'fishing:cast',
  'door:used',
];

/**
 * 会话起点：取**最后一条**开局事件，没有就退到第一条记录。
 *
 * 为什么是从后往前找：埋点会跨会话累积（刷新页面、被试之间不清档都会留下旧记录），
 * 而「当前这次会话」的零点永远是最后一次 session:start。
 * 若从头找，第二次测试算出来的耗时会从上一个被试的开局算起 ——
 * 一个荒唐但很容易发生的错。
 */
function resolveStart(records: readonly AnalyticsRecord[], fallback: number): number {
  for (let i = records.length - 1; i >= 0; i -= 1) {
    if (records[i].name === SESSION_START_EVENT) return records[i].ts;
  }
  return records.length > 0 ? records[0].ts : fallback;
}

/**
 * 取出**当前这次会话**的记录。
 *
 * 埋点是跨会话累积的（刷新页面不清、换被试前忘了清，旧记录都还在），
 * 而指标描述的是「这一局」：把上一次的记录也算进去，完成率会凭空变高、
 * 首次播种耗时甚至可能算出负数（早于本次开局的播种记录）。
 *
 * 统计与导出共用这一个窗口定义。否则会出现「面板说本次 10 条、
 * 导出的文件里躺着 22 条」—— 报告里的数字与附件里的数据对不上账，
 * 而这种不一致往往到写报告时才被发现。
 */
export function sessionSlice(
  records: readonly AnalyticsRecord[],
  now: number,
): { startedAt: number; records: AnalyticsRecord[] } {
  const startedAt = resolveStart(records, now);
  return { startedAt, records: records.filter((r) => r.ts >= startedAt) };
}

/**
 * 把埋点流水算成一份指标。
 *
 * @param records 按时间升序的记录数组（AnalyticsSystem 天然保证这个顺序）
 * @param now     当前时刻。由调用方传入而非内部取时钟 —— 纯函数必须可复现
 */
export function computeMetrics(records: readonly AnalyticsRecord[], now: number): SessionMetrics {
  const { startedAt, records: session } = sessionSlice(records, now);

  const countsMap = new Map<string, number>();
  const firstAtMap = new Map<string, number>();
  const byCategory: Record<EventCategory, number> = { action: 0, state: 0, error: 0, meta: 0 };

  let steps = 0;
  let errors = 0;
  let hints = 0;

  // 任务卡的可变进度。窗口归属采用「当前正在做的第一张未完成卡」——
  // 逐条记录推进，每条操作算在它发生时那张「当前卡」头上。
  // 这样各卡的步数天然互不重叠，也不必假设被试一定按顺序完成。
  const taskStates = USABILITY_TASKS.map((def, i) => ({
    def,
    conditions: def.conditions.map((c) => ({ label: c.label, done: false, atMs: null as number | null })),
    done: false,
    doneAtMs: null as number | null,
    startAtMs: i === 0 ? startedAt : (null as number | null),
    steps: 0,
    mistaps: 0,
    rejects: 0,
  }));

  /** 当前活跃卡的下标；所有卡都完成后停在末尾 */
  let active = 0;

  for (const r of session) {
    const category = categoryOf(r.name);
    const playerStep = isPlayerStep(r.name);

    countsMap.set(r.name, (countsMap.get(r.name) ?? 0) + 1);
    byCategory[category] += 1;
    if (!firstAtMap.has(r.name)) firstAtMap.set(r.name, r.ts);
    if (playerStep) steps += 1;
    if (category === 'error') errors += 1;
    if (r.name === 'hint:shown') hints += 1;

    const current = active < taskStates.length ? taskStates[active] : null;
    if (current) {
      if (playerStep) current.steps += 1;
      if (r.name === 'ui:mistap') current.mistaps += 1;
      if (r.name === 'plot:actionRejected') current.rejects += 1;
    }

    // 达成判定：对每张未完成的卡逐条比对条件。
    // 不认识事件顺序 —— 被试跳着做也能正确记账（例如先造水壶再播种）
    for (const st of taskStates) {
      if (st.done) continue;
      let allDone = true;
      for (let j = 0; j < st.def.conditions.length; j += 1) {
        const def = st.def.conditions[j];
        if (!st.conditions[j].done && def.name === r.name && (!def.match || def.match(r.payload))) {
          st.conditions[j].done = true;
          st.conditions[j].atMs = r.ts;
        }
        if (!st.conditions[j].done) allDone = false;
      }
      if (allDone) {
        st.done = true;
        st.doneAtMs = Math.max(...st.conditions.map((c) => c.atMs ?? r.ts));
      }
    }

    // 推进活跃卡：完成一张就把窗口交给下一张，下一张的起点即此刻
    while (active < taskStates.length && taskStates[active].done) {
      active += 1;
      if (active < taskStates.length) taskStates[active].startAtMs = r.ts;
    }
  }

  // 起点回填：若前一张卡始终没完成，这张卡的窗口就没有天然的左端
  // （现场常见于「顺路跟邻居聊了两句」，任务三先于任务一二达成）。
  // 此时退到会话起点 —— 得到的数是「从开局到完成」，跨被试仍是同一把尺子；
  // 留 null 则会让报告里出现一批没有耗时的已完成任务，反而更难处理。
  for (let i = 1; i < taskStates.length; i += 1) {
    if (taskStates[i].startAtMs === null) {
      taskStates[i].startAtMs = taskStates[i - 1].doneAtMs ?? startedAt;
    }
  }

  const tasks: TaskProgress[] = taskStates.map((st) => ({
    id: st.def.id,
    order: st.def.order,
    short: st.def.short,
    brief: st.def.brief,
    done: st.done,
    doneAtMs: st.doneAtMs,
    startAtMs: st.startAtMs,
    // 未完成不给耗时 —— 给「至今为止」会把一张没做完的卡算成一个很大的耗时，
    // 在报告里看起来像「做完了但很慢」，这是会误导结论的
    durationMs: st.done && st.doneAtMs !== null && st.startAtMs !== null ? st.doneAtMs - st.startAtMs : null,
    steps: st.steps,
    mistaps: st.mistaps,
    rejects: st.rejects,
    conditions: st.conditions,
  }));

  const doneCount = tasks.filter((t) => t.done).length;
  const plantedAt = firstAtMap.get(FIRST_PLANT_EVENT) ?? null;

  const counts = [...countsMap.entries()]
    .map(([name, count]) => ({ name, label: labelOf(name), count, category: categoryOf(name) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    startedAt,
    now,
    elapsedMs: Math.max(0, now - startedAt),
    total: session.length,
    steps,
    errors,
    errorRate: steps + errors > 0 ? errors / (steps + errors) : 0,
    firstPlantMs: plantedAt !== null ? plantedAt - startedAt : null,
    hints,
    firsts: FIRST_WATCH.map((name) => {
      const at = firstAtMap.get(name);
      return { name, label: labelOf(name), atMs: at !== undefined ? at - startedAt : null };
    }),
    tasks,
    doneCount,
    completionRate: tasks.length > 0 ? doneCount / tasks.length : 0,
    byCategory,
    counts,
  };
}

// ---------------------------------------------------------------------------
// 导出
// ---------------------------------------------------------------------------

/** 把毫秒时长格式化成「1 分 23 秒」；不足一分钟给一位小数秒 */
export function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return '0 秒';
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`;
}

/** CSV 字段转义：含逗号/引号/换行的一律加引号 */
function csvCell(value: unknown): string {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * 导出为 CSV —— 一行一条记录。
 * 多出 label / category 两列是给 Excel 里直接透视用的，
 * 不带的话拿到手是一堆英文事件名，还得再查一遍字典。
 */
export function toCsv(records: readonly AnalyticsRecord[], now: number): string {
  const header = ['seq', 'ts', 'elapsedMs', 'event', 'label', 'category', 'payload'];
  const { startedAt, records: session } = sessionSlice(records, now);
  const lines = [header.join(',')];
  session.forEach((r, i) => {
    lines.push(
      [
        i + 1,
        new Date(r.ts).toISOString(),
        Math.max(0, r.ts - startedAt),
        r.name,
        labelOf(r.name),
        categoryOf(r.name),
        JSON.stringify(r.payload ?? null),
      ]
        .map(csvCell)
        .join(','),
    );
  });
  return lines.join('\r\n');
}

/** 导出的元信息 —— 报告里要写清「这批数据是谁、什么时候、哪个版本跑的」 */
export interface ExportMeta {
  /** 被试编号，如 P1 */
  participant: string;
  /** 导出时刻（ISO） */
  exportedAt: string;
  /** 游戏版本号 */
  appVersion: string;
}

/**
 * 导出为 JSON。
 *
 * 保留**原始记录**而不是只留算好的指标 —— 指标会随口径变化，原始流水不会。
 * 3.9 的数据整理若要用另一种口径重算（比如换掉「操作步数」的归类），
 * 不必让被试重跑一遍。metrics 一并带上是为了让人打开文件就能看懂。
 *
 * `now` 由调用方传入：本文件全部函数都不自己取时钟，否则同一次导出
 * 在不同时刻跑出的结果不同，测试无从断言。
 */
export function buildExport(records: readonly AnalyticsRecord[], meta: ExportMeta, now: number): string {
  const { startedAt, records: session } = sessionSlice(records, now);
  return JSON.stringify(
    {
      meta: {
        ...meta,
        startedAt: new Date(startedAt).toISOString(),
        recordCount: session.length,
      },
      metrics: computeMetrics(records, now),
      records: session,
    },
    null,
    2,
  );
}
