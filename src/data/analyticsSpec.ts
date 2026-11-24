/**
 * 埋点事件的「人话表」：事件名 → 中文标签 + 归类。
 *
 * 为什么需要它：附录 D 的《埋点事件字典》给的是英文事件名与用途，
 * 而指标面板是**给主持人在可用性测试现场看的** —— 屏幕上出现
 * `plot:actionRejected` 这种名字，主持人要愣两秒才反应过来是「被拒绝的操作」，
 * 而测试现场的每一秒都在被试手里。译文放在数据层，界面层与离线分析脚本共用一份，
 * 避免「面板上叫一个名字、报告里又叫另一个名字」。
 *
 * 归类（category）是「操作次数」指标的口径来源，四类的定义必须泾渭分明，
 * 否则同一个玩家动作会被数两遍：
 *
 *   action —— 玩家一次主动输入导致的操作（点击地块、抛竿、点制造按钮……）
 *   state  —— 由操作或时间**派生**的状态变化（背包刷新、货币变化、地块迁移）
 *   error  —— 无效或不被允许的输入（点空处、状态机拒绝）
 *   meta   —— 会话与设置（开局、时间推进、改流速、提示出现）
 *
 * 「操作步数」= action + error 的条数：两者都是玩家真的按下去的那一下。
 * 把 state 排除在外是必须的 —— 浇一次水会连带触发 crop:watered、
 * plot:stateChanged、inventory:changed 三条记录，全算成操作的话，
 * 同一动作会被记三次，附录 B 要求的「操作步数」就失去意义了。
 */

/** 事件归类 */
export type EventCategory = 'action' | 'state' | 'error' | 'meta';

export interface EventSpec {
  /** 屏幕上显示的中文名 */
  label: string;
  /** 归类，决定它进不进「操作步数」 */
  category: EventCategory;
}

/**
 * 全部已采集事件的人话表。
 * 与 analyticsSystem 的订阅列表一一对应 —— 新增订阅时同步补一行，
 * 漏补不会报错，面板上会显示为「其他 · 事件名」，属于可容忍的降级。
 */
export const EVENT_SPECS: Readonly<Record<string, EventSpec>> = {
  // —— 会话与设置 ——
  'session:start': { label: '开局', category: 'meta' },
  'time:changed': { label: '时间推进', category: 'meta' },
  'time:speedChanged': { label: '改时间流速', category: 'meta' },
  'weather:changed': { label: '天气变化', category: 'meta' },
  'audio:volumeChanged': { label: '改音量', category: 'meta' },
  'hint:shown': { label: '场景提示', category: 'meta' },
  'day:end': { label: '一天结束', category: 'meta' },
  'festival:begin': { label: '丰收宴结算', category: 'meta' },

  // —— 玩家主动操作 ——
  'plot:acted': { label: '锄地', category: 'action' },
  'crop:planted': { label: '播种', category: 'action' },
  'crop:watered': { label: '浇水', category: 'action' },
  'crop:harvested': { label: '收获', category: 'action' },
  'debris:cleared': { label: '清杂物', category: 'action' },
  'trade:bought': { label: '买入', category: 'action' },
  'trade:sold': { label: '卖出', category: 'action' },
  'delivery:deposited': { label: '放入货箱', category: 'action' },
  'delivery:settled': { label: '货箱结算', category: 'action' },
  'craft:done': { label: '制造', category: 'action' },
  'fishing:cast': { label: '抛竿', category: 'action' },
  'fishing:reel': { label: '收竿有获', category: 'action' },
  'door:used': { label: '进门/出门', category: 'action' },
  'npc:interact': { label: '与邻居交谈', category: 'action' },
  'npc:gifted': { label: '赠送礼物', category: 'action' },
  'quest:fulfilled': { label: '完成委托', category: 'action' },
  'waterwheel:repaired': { label: '修好水车', category: 'action' },
  'facility:used': { label: '用设施', category: 'action' },
  'feeder:filled': { label: '往槽里放料', category: 'action' },
  'animal:fed': { label: '投喂牲口', category: 'action' },
  'animal:collected': { label: '收取畜产物', category: 'action' },
  'animal:sold': { label: '卖出牲口', category: 'action' },

  // —— 派生状态 ——
  'plot:stateChanged': { label: '地块状态变化', category: 'state' },
  'crop:wilted': { label: '作物枯萎', category: 'state' },
  'inventory:changed': { label: '背包刷新', category: 'state' },
  'selection:changed': { label: '改选种子', category: 'state' },
  'tool:changed': { label: '改选农具', category: 'state' },
  'money:changed': { label: '货币变化', category: 'state' },
  // 世界自己发生的事（不是玩家做的）：荒地回潮。与「清杂物」分开统计，
  // 否则会把自动长回来的草算进玩家的劳作量里
  'debris:regrown': { label: '杂物再生', category: 'state' },
  'relation:stageChanged': { label: '关系阶段提升', category: 'state' },
  'skill:leveledUp': { label: '技能升级', category: 'state' },
  'quest:posted': { label: '挂出委托', category: 'state' },
  'quest:expired': { label: '委托过期', category: 'state' },
  'fishing:splash': { label: '鱼线入水', category: 'state' },
  'fishing:bite': { label: '咬钩', category: 'state' },
  'dialogue:opened': { label: '打开对话', category: 'state' },
  'dialogue:closed': { label: '关闭对话', category: 'state' },
  'save:written': { label: '写存档', category: 'state' },
  'save:loaded': { label: '读存档', category: 'state' },
  'save:cleared': { label: '清存档', category: 'state' },
  'game:restarted': { label: '清档重开', category: 'state' },

  // —— 无效输入 ——
  'plot:actionRejected': { label: '操作被拒绝', category: 'error' },
  'ui:mistap': { label: '无效点击', category: 'error' },
};

/** 表里没有的事件名走这里 —— 不隐藏、不报错，如实显示成「其他」 */
export function specOf(name: string): EventSpec {
  return EVENT_SPECS[name] ?? { label: `其他·${name}`, category: 'meta' };
}

/** 中文标签 */
export function labelOf(name: string): string {
  return specOf(name).label;
}

/** 归类 */
export function categoryOf(name: string): EventCategory {
  return specOf(name).category;
}

/** 是否计入「操作步数」（玩家真的按下去的那一下） */
export function isPlayerStep(name: string): boolean {
  const c = categoryOf(name);
  return c === 'action' || c === 'error';
}

/** 归类的中文名，供面板的表头与图例使用 */
export const CATEGORY_LABELS: Readonly<Record<EventCategory, string>> = {
  action: '操作',
  state: '状态',
  error: '无效',
  meta: '会话',
};
