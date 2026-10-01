/**
 * 可用性测试的四张任务卡（立项文档附录 B）。
 *
 * 这份表是「完成率」指标的定义来源。附录 B 只把任务写成了给被试读的句子，
 * 而程序要判定「做完了没有」，必须把每句话翻译成可观测的事件条件 ——
 * 这个翻译过程如果散在界面代码里，报告里说的「完成率」就只是界面上的一个数字，
 * 无从核对。放在数据层，测试可以逐条断言，报告也可以逐条引用。
 *
 * 任务四是唯一做过调整的一张：立项原文为「换一把更好的锄头」，
 * 对应「工具升级」机制；实施阶段该机制按范围表约定被**置换**为制造系统，
 * 因此改为指向同一个动机维度的「大号水壶」——都是「让手里的工具更好用」。
 * 考察维度（能否自主找到并完成一次工具改造）保持不变。详见材料包中的说明。
 *
 * 为什么用「事件条件」而不是「步骤脚本」：可用性测试允许被试自由探索，
 * 路径不唯一。条件式判定只看结果是否达成，不预设被试必须先点哪儿 ——
 * 否则会把「没按设计的路径走」误判成「没完成任务」。
 */

/** 一个达成条件 */
export interface TaskCondition {
  /** 事件名（与 events.ts 的事件字典一致） */
  name: string;
  /** 中文说明，面板上逐条显示 */
  label: string;
  /**
   * 载荷过滤。省略表示「该事件出现过一次即达成」；
   * 给出则表示只有载荷满足条件的记录才算 —— 用于区分
   * 「造了木箱」与「造了大号水壶」这类同名事件下的不同产物。
   */
  match?: (payload: unknown) => boolean;
}

/** 一张任务卡 */
export interface UsabilityTask {
  /** 稳定标识，导出数据与报告都以它为准 */
  id: string;
  /** 任务序号中文，如「任务一」 */
  order: string;
  /** 面板上的短标签 */
  short: string;
  /** 任务卡原文 —— 与材料包逐字一致，主持人照读 */
  brief: string;
  /** 全部条件都达成，才算这张卡完成 */
  conditions: readonly TaskCondition[];
}

/** 从载荷里安全取字段（载荷类型是 unknown，不能直接点） */
function field(payload: unknown, key: string): unknown {
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[key] : undefined;
}

export const USABILITY_TASKS: readonly UsabilityTask[] = [
  {
    id: 'T1',
    order: '任务一',
    short: '种下一颗种子',
    brief: '田里现在是空地。请种下一颗种子。',
    conditions: [{ name: 'crop:planted', label: '播种成功' }],
  },
  {
    id: 'T2',
    order: '任务二',
    short: '收获并换钱',
    brief: '你种下的作物熟了。请把它收下来，然后换成钱。',
    conditions: [
      { name: 'crop:harvested', label: '收获一茬' },
      { name: 'trade:sold', label: '卖出换到钱' },
    ],
  },
  {
    id: 'T3',
    order: '任务三',
    short: '让关系更近',
    brief: '村里的人你都还不认识。请去找一个人聊天，让关系更近一点。',
    // 关系阶段制的落地：判定「阶段有没有提升」，而不是「说了几句话」。
    // 阶段提升必然由交谈引起，因此不需要再单独要求 npc:interact。
    //
    // `to > from` 这个过滤不是可有可无的：RelationSystem 在 reset 与 load 之后
    // 会为每位邻居补发一次 stageChanged 上报当前状态，载荷是 from=0 / to=0。
    // 不过滤的话，**开局第一秒就会「完成任务三」** —— 完成率虚高，
    // 而且虚高得毫无征兆。
    conditions: [
      {
        name: 'relation:stageChanged',
        label: '关系阶段提升',
        match: (p) => Number(field(p, 'to')) > Number(field(p, 'from')),
      },
    ],
  },
  {
    id: 'T4',
    order: '任务四',
    short: '做大号水壶',
    brief: '你的锄头有点旧了。请想办法换一把更好的。（原型中改为：做一个大号水壶）',
    conditions: [
      {
        name: 'craft:done',
        label: '造出大号水壶',
        match: (p) => field(p, 'upgrade') === 'watering',
      },
    ],
  },
];

/** 按编号取任务 */
export function taskById(id: string): UsabilityTask | undefined {
  return USABILITY_TASKS.find((t) => t.id === id);
}
