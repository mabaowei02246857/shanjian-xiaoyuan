import type { PlotAction, PlotLifecycle, SeasonId } from './game';
import type { ToolId } from '../data/tools';
import type { Quality } from '../data/items';
import type { GiftTaste } from '../data/gifts';
import type { WeatherType } from '../data/weather';
import type { SkillId } from '../data/skills';
import type { SpeciesId } from '../data/animals';
import type { RegionId } from '../data/worldMap';

/** 背包格子（载荷里只带最小信息，界面按 itemId 查物品表） */
export interface InventorySlotPayload {
  itemId: string;
  count: number;
}

/**
 * 事件总线的载荷表：键为事件名，值为载荷类型。
 *
 * 事件名沿用立项文档附录 D 的《埋点事件字典》，保持命名一致，
 * 使埋点系统只需订阅、无需在玩法代码里插入任何采集调用（约束三）。
 *
 * 本表在第 2 周随核心循环补全：新增的事件集中在「地块状态机 / 背包 / 交易 /
 * 关系阶段 / 存档」五组，对应流程表 2.2、2.4、2.7、2.9 与关系模块的落地。
 */
export interface GameEventMap {
  /**
   * 一局开始（进入游戏 / 读完档）。
   *
   * 附录 D 的第一条事件，用途写的是「会话分析」。它的实际作用是给一切
   * 与时间有关的指标提供一个**确定的零点** —— 没有它，「首次播种耗时」
   * 只能拿第一条埋点记录当起点，而被试还没动过手就不可能产生记录，
   * 于是这个耗时天然偏小，H1 的基线也就不可比。
   */
  'session:start': {
    /** 记录时刻（毫秒时间戳） */
    at: number;
    /** 这次是接着上次玩（false）还是新开一局（true） */
    firstVisit: boolean;
    /** 视口尺寸，供报告说明测试环境 */
    viewport: { w: number; h: number };
  };

  /** 时间推进后广播 */
  'time:changed': {
    day: number;
    season: SeasonId;
    seasonIndex: number;
    isFinalDay: boolean;
  };
  /** 时间流速被切换（H3 的自变量，见《技术栈》§8） */
  'time:speedChanged': { speed: number };
  /** 当日天气确定（B1）：日期推进后天气变化时广播 */
  'weather:changed': { weather: WeatherType; day: number };

  /** 场景提示出现（用于验证 H1，见附录 D） */
  'hint:shown': { hintId: string; x: number; y: number; day: number };

  /** 地块被操作（锄地等玩家主动动作的通用事件） */
  'plot:acted': { x: number; y: number; action: 'till' | 'water' | 'harvest'; field?: boolean };
  /**
   * 地块状态机发生一次成功迁移 —— 任务 2.4 的信号。
   * 与 `plot:acted` 的分工：后者记录「玩家做了什么」，
   * 本事件记录「地块变成了什么」，因此时间驱动的枯萎也走这条。
   */
  'plot:stateChanged': {
    x: number;
    y: number;
    from: PlotLifecycle;
    to: PlotLifecycle;
    action: PlotAction;
    day: number;
    /** true = 坐标属于「农田」屏的田，false/缺省 = 院子的菜畦 */
    field?: boolean;
  };
  /** 地块操作被状态机拒绝（用于 H1 的误操作率指标） */
  'plot:actionRejected': {
    x: number;
    y: number;
    action: PlotAction;
    from: PlotLifecycle;
    reason: string;
    day: number;
    field?: boolean;
  };

  /** 播种成功 */
  'crop:planted': {
    cropId: string;
    x: number;
    y: number;
    day: number;
    /** 播种时的节气是否为该作物的适播节气 */
    seasonFit: boolean;
    field?: boolean;
  };
  /** 浇水 */
  'crop:watered': { x: number; y: number; day: number; field?: boolean };
  /** 收获 */
  'crop:harvested': { cropId: string; yield: number; day: number; quality: Quality; field?: boolean };
  /** 作物枯萎 */
  'crop:wilted': { cropId: string; daysSincePlanted: number; field?: boolean };

  /** 背包变化。载荷为全量快照而非增量，界面无需维护镜像状态 */
  'inventory:changed': { slots: InventorySlotPayload[] };
  /** 工具栏选中的种子 / 肥料改变 */
  'selection:changed': { seedItemId: string | null; fertilizerItemId: string | null };
  /** 一块生长中的作物被施肥（提质） */
  'crop:fertilized': { x: number; y: number; cropId: string; day: number; field?: boolean };
  /**
   * 选中的农具改变（工具栏点击 / 数字键 / 测试探针共用这一个事件）。
   * UIScene 负责发出并据此刷新高亮，FarmScene 订阅以知道「手里的活该不该干」。
   */
  'tool:changed': { tool: ToolId };

  /** 货郎摊位开合 */
  'shop:opened': { day: number };
  'shop:closed': { day: number };
  /** 买入种子 */
  'trade:bought': { itemId: string; qty: number; unitPrice: number; total: number; money: number };
  /** 卖出收成 */
  'trade:sold': { itemId: string; qty: number; unitPrice: number; total: number; money: number };
  /** 出货箱放入一份待结算物品（A6，尚未入账） */
  'delivery:deposited': { itemId: string; qty: number };
  /** 出货箱隔夜结算入账 */
  'delivery:settled': {
    entries: Array<{ itemId: string; qty: number; unitPrice: number; total: number }>;
    total: number;
    day: number;
  };

  /** 告示板挂出一条当日委托（A5） */
  'quest:posted': {
    questId: string;
    npcId: string;
    itemId: string;
    qty: number;
    day: number;
    brief: string;
    rewardMoney: number;
    rewardRelation: number;
  };
  /** 一条委托交差成功：发放文钱与好感，是否升阶由 leveledUp 给出 */
  'quest:fulfilled': {
    questId: string;
    npcId: string;
    itemId: string;
    qty: number;
    rewardMoney: number;
    rewardRelation: number;
    leveledUp: boolean;
  };
  /** 一条委托跨日未交，判过期 */
  'quest:expired': { questId: string; npcId: string; itemId: string; qty: number; day: number };

  /** 关系阶段变化。注意载荷里没有点数 —— 阶段制替代好感点数制的落地 */
  'relation:stageChanged': { npcId: string; from: number; to: number; stageName: string };
  /** 送出一份礼物。载荷含口味、本次好感增益与未加成的基础好感；是否升阶由 leveledUp 给出 */
  'npc:gifted': { npcId: string; itemId: string; taste: GiftTaste; gain: number; baseGain: number; leveledUp: boolean };

  /** 存档写入 / 读取 / 清除 */
  'save:written': { day: number; at: number };
  'save:loaded': { day: number };
  'save:cleared': Record<string, never>;

  /**
   * 进入了一个平行时空（启动选槽 / 切时空 / 新建时空后广播）。
   *
   * 语义同 `game:restarted`：世界数据已经换成另一份，场景必须整体重绘
   * （地块、杂物、角色位置、节气色）。区别在于 `game:restarted` 是旧版
   * 「清档归零」的事件，切平行时空并不是把世界清空，而是换到另一份进度，
   * 因此单独发一条，避免界面把「切时空」误读成「这局玩坏了重来」。
   */
  'slot:entered': { slotId: string; day: number };
  /**
   * 从农场退回标题 / 存档选择页。
   *
   * 与 slot:entered 方向相反：此时农场、UI、音效等场景即将全部停止，
   * HUD 外壳要同步隐藏并清空模态遮罩，避免它压在标题选档界面上。
   * 触发时机是「当前进度已先落盘、场景尚未停止」之间，外壳收到后只做显隐清理。
   */
  'title:returned': Record<string, never>;
  /**
   * 一局游戏被重置（清档重开）。
   *
   * 为什么不能复用 `save:cleared`：清档的时机在整个重置流程的**开头**，
   * 此时农田等系统还没回到初始状态，场景收到通知后重绘出来的是旧画面 ——
   * 表现为「HUD 回到第 1 日，地里却还留着上一局的痕迹」。
   * 本事件在全部系统重置完毕之后才广播，语义是「世界已经重置完成」。
   */
  'game:restarted': { day: number };

  /** 无效点击（网格之外，用于验证 H1） */
  'ui:mistap': { x: number; y: number };
  /** 一天结束 */
  'day:end': { day: number; actionsToday: number };
  /** 货币变化 */
  'money:changed': { money: number; delta: number };
  /** 界面提示：操作反馈与场景化引导共用（对应交互设计决策 D1） */
  'ui:message': { text: string; kind: 'info' | 'success' | 'warn'; ttlMs?: number };

  /** 清除杂物（杂草/石块/枯枝）成功。yard=true 时坐标是世界格（院区点缀），否则是农田局部格 */
  'debris:cleared': { x: number; y: number; kind: 'weed' | 'rock' | 'branch'; yard?: boolean };

  /**
   * 清掉的杂物**过了一段日子又长回来了**（2026-10-08）。
   *
   * 单独一个事件而不是复用 debris:cleared：cleared 是「玩家做的事」，
   * 这个是「世界自己发生的事」。埋点要分开看 —— 前者衡量玩家的劳作量，
   * 后者衡量荒地回潮的速度，混在一起会得出「玩家一天拔了 40 丛草」这种假结论。
   */
  'debris:regrown': { x: number; y: number; kind: 'weed' | 'rock' | 'branch'; day: number; yard?: boolean };

  /**
   * 使用了一处设施（东侧新地块：果园 / 鸡舍 / 晒场 / 林间 / 渡口 / 矿洞）。
   *
   * 埋点只订阅它，玩法代码里不出现采集调用（约束三）。
   * 载荷里带 `used` 是当日第几次 —— 有了它就能算「一处设施平均被用了几次」，
   * 从而判断这些新内容是不是真的被玩家用起来了，而不是看一眼就走。
   */
  'facility:used': { facilityId: string; kind: string; used: number; day: number };
  /** 敲击一个产出物（砍树的第 1、2 下都发这个，hits === needed 时才算拿走） */
  'facility:struck': { facilityId: string; spotIndex: number; hits: number; needed: number };

  /** 投喂一只牲口（B3）：草料 / 精饲料消耗由编排层扣减，系统层只记心情与投喂日 */
  'animal:fed': { animalId: string; species: string; feedItemId: string; mood: number; day: number };
  /** 收走一只牲口当日挂账的产物（B3）：入包由编排层完成 */
  'animal:collected': { animalId: string; species: string; itemId: string; qty: number; mood: number; day: number };
  /** 一只在栏牲口被卖掉（B3 阶段 2）：钱由编排层入账，场景据此移除该动物 */
  'animal:sold': { animalId: string; species: string; sellPrice: number; day: number };
  /** 添购一只牲口入栏（阶段 3）：钱由编排层扣款，场景据此补画该动物 */
  'animal:bought': { animalId: string; species: SpeciesId; label: string; day: number };
  /** 某一物种棚舍扩容一档（阶段 3）：钱由编排层扣款，场景刷新棚牌容量 */
  'animal:expanded': { species: SpeciesId; label: string; capacity: number; day: number };
  /** 点击畜棚棚牌：界面层打开对应物种的棚舍管理面板（阶段 3） */
  'barn:manage': { species: SpeciesId };
  /** 玩家右键一只牲口：场景层把「看哪只」传给界面层开信息面板 */
  'animal:inspect': { animalId: string };
  /** 牲畜信息面板开合（模态：打开时冻结地块输入） */
  'animal:panel:opened': { animalId: string };
  'animal:panel:closed': Record<string, never>;
  /** 食槽存量变化：放料 / 取料后广播，场景据此刷新槽内料量表现 */
  'feeder:changed': { hay: number; feed: number; total: number };
  /** 玩家往食槽放了一份料（B3 阶段 2）：背包扣减由编排层完成 */
  'feeder:filled': { feedItemId: string; hay: number; feed: number };

  /** 制造完成（需求 13） */
  'craft:done': { recipeId: string; itemId?: string; qty?: number; capacity?: number; upgrade?: string };

  /** 成就 / 里程碑首次达成（A7）。系统层只负责判定与广播，弹 toast 与图鉴面板归界面板块 */
  'achievement:unlocked': { achievementId: string; label: string };
  /** 技能升级（B5）：某条技能线跨档时广播 */
  'skill:leveledUp': { skill: SkillId; from: number; to: number; level: number; xp: number };

  /**
   * 走路落脚（脚步音效的驱动）。
   * surface 由场景按角色所在区域判定 —— 屋里是木板、河岸是沙石、
   * 其余是草地，同一步在不同地面上应该听起来不一样。
   */
  'player:stepped': { surface: 'grass' | 'wood' | 'sand' };

  /**
   * 玩家跨屏进入另一区域（院子/邻居村/河边/矿洞…）。
   * 场景层按角色所在纵向位置判定并广播，顶栏常驻区域名据此刷新；界面层不另存区域状态。
   */
  'region:changed': { regionId: RegionId; name: string };

  /** 使用了门 / 路牌（进屋、出门、切地图）。kind 区分「进门」与「出门」的听感 */
  'door:used': { kind: 'enter' | 'leave' };

  /** 钓鱼：蓄力结束、抛竿出手。power 0..1 = 蓄力力度（决定落点远近） */
  'fishing:cast': { power: number };

  /** 钓鱼：鱼线入水 */
  'fishing:splash': { power: number };

  /** 钓鱼：咬钩（提示玩家收竿） */
  'fishing:bite': Record<string, never>;

  /** 钓鱼：收竿有收获 */
  'fishing:reel': Record<string, never>;

  /** 音量变更（设置面板 → 播放器刷新各通道增益，需求 9） */
  'audio:volumeChanged': { channel: string; value: number };

  /** 水车修好（陈伯的服务完成）—— 河边的水车画面与每日自动浇水由此开启 */
  'waterwheel:repaired': Record<string, never>;

  /**
   * 把角色传送到指定格子 —— **仅供端到端测试使用**。
   *
   * 加了「操作距离限制」后，测试必须先把角色移到目标格旁边才能点击操作；
   * 逐格模拟按键既慢又脆，传送是测试基建的合理扩展（布局钩子 debug 组的成员）。
   * 玩家正常游玩永远不会触发这个事件。
   */
  'debug:teleport': { col: number; row: number };
  /** 传送的扩展版：直接落位到任意世界格（跳过农田格换算）。同样仅测试使用 */
  'debug:warp': { x: number; y: number };
  /**
   * 玩家与邻居互动（点击场景里站着的 NPC）。
   *
   * 与 ui:dayAdvanceRequested 同样的分工：点击发生在场景层（要知道点到了谁），
   * 而对话框属于界面层，于是走总线把「和谁说话」这件事传过去，
   * 两层谁也不用认识谁。
   */
  'npc:interact': { npcId: string };
  /** 玩家点击村道旁的告示板：只读查看委托，交差仍须找发布邻居 */
  'ui:questBoardRequested': Record<string, never>;
  /** 玩家点击自家门口的出货箱：打开入箱面板 */
  'ui:deliveryBoxRequested': Record<string, never>;

  /**
   * 邻居对话框开合。
   * 与 shop:opened / shop:closed 同样的作用：界面层打开模态框时，
   * 下层场景必须冻结输入，否则对话框底下的地块仍会响应点击。
   */
  'dialogue:opened': { npcId: string; stage: number };
  'dialogue:closed': { npcId: string };

  /**
   * 丰收宴结算：秋分（第 40 日）推进时触发，弹出终局界面。
   * 与推进逻辑分离 —— session 判定「到了终局」并广播，
   * 界面层（UIScene）收到后 launch FestivalScene。
   */
  'festival:begin': Record<string, never>;
  /** 玩家在结算界面点了「重开」，交由编排层清档重开 */
  'festival:restart': Record<string, never>;
  /** 玩家在结算界面选择留在当前世界继续经营：只关结算界面，不清档、不重开 */
  'festival:continue': Record<string, never>;

  // ---- v2 改造：剧情 / 日程 / 记忆 / 鱼图鉴 / 宴席状态 ----

  /** 篇章发生切换（from → to）。系统层只广播，对话演出归界面层 */
  'story:actChanged': { from: string; to: string };
  /** 一次性剧情事件被触发（已触发的事件读档不重播） */
  'story:eventTriggered': { eventId: string; day: number };

  /** 某 NPC 的一条记忆被写入 */
  'npc:memoryAdded': { npcId: string; kind: string; text: string };
  /** NPC 所在区域变化（骨架预留，日程条件接入后再由系统广播） */
  'npc:locationChanged': { npcId: string; locationId: string };

  /** 钓到一条鱼（鱼图鉴与钓鱼线共用信号） */
  'fish:caught': { fishId: string; size: number };
  /** 首次发现某鱼种（图鉴里程碑） */
  'fish:discovered': { fishId: string };
  /** 鱼图鉴面板开合（界面模态，FarmScene 据此冻结地块输入） */
  'journal:opened': Record<string, never>;
  'journal:closed': Record<string, never>;

  /** 宴席邀请了一位村民入席 */
  'festival:invited': { npcId: string };
  /** 提交了一份宴席菜品 */
  'festival:dishSubmitted': { itemId: string; qty: number };
  /** 宴席结算出最终结果 */
  'festival:result': { result: string };

  /**
   * 玩家通过界面入口请求推进一日（底部工具栏的「下一天」按钮）。
   *
   * 为什么要在意这条：按钮在 UIScene、而推进逻辑需要农田整体重绘（在 FarmScene）。
   * 若让 UIScene 直接调场景层的方法，就变成「界面指挥场景」，方向是反的。
   * 走总线之后，两个场景都只是各自订阅自己关心的信号。
   */
  'ui:dayAdvanceRequested': Record<string, never>;

  /**
   * 左右两侧面板收起/展开（DOM 经营台 → 场景层）。
   *
   * 收起后中央画框会变宽（左 280→14、右 318→14），而相机 bounds 的
   * 安全内边距是按画框 rect 现算的 —— 不同步就会留下「画面能扩张、
   * 角色却仍被旧内边距挡在中间」的错位。DOM 层不直接改场景状态，
   * 只发一条「版面变了」，由 FarmScene 自己去重算。
   */
  'shell:layoutChanged': Record<string, never>;

  /**
   * 埋点指标面板的开合（流程表 5.6）。
   *
   * 与 shop:opened / dialogue:opened 同一类：面板是模态的，
   * 它盖住画面时下层场景必须冻结输入，否则主持人点「导出」那一下
   * 会顺带把底下的地块也点一遍 —— 凭空多出来的操作步数会污染正在采集的数据。
   */
  'metrics:opened': Record<string, never>;
  'metrics:closed': Record<string, never>;

  /**
   * 操作说明面板的开合（按 H，或点顶栏的「说明」）。
   *
   * 与上面几种模态同类：面板盖住画面时下层场景要冻结输入。
   * 这个面板尤其如此 —— 玩家多半是在「不知道该干嘛」时打开它，
   * 而那种状态下随手点在田里，很容易误锄掉一块地。
   */
  'help:opened': Record<string, never>;
  'help:closed': Record<string, never>;

  /**
   * 菜单面板的开合（底部「菜单」按钮）。
   *
   * 与上面几种模态同类：面板盖住画面时下层场景要冻结输入。
   * 菜单里放着「清档重开」，开着时绝不能让底下的地块还响应点击 ——
   * 一边弹菜单一边误锄一块地，是最糟的一类误操作。
   */
  'menu:opened': Record<string, never>;
  'menu:closed': Record<string, never>;

  /**
   * 制造面板（C）开合。与 shop / menu 同类：面板盖住画面时，
   * 下层场景必须冻结输入并暂停自动计时，否则面板背后地块会被误点、时间照走。
   */
  'craft:opened': Record<string, never>;
  'craft:closed': Record<string, never>;

  /** 音量面板开合：同上，模态浮层占用期间冻结下层输入与计时 */
  'volume:opened': Record<string, never>;
  'volume:closed': Record<string, never>;

  /** 时空管理面板开合：同上 */
  'slot:opened': Record<string, never>;
  'slot:closed': Record<string, never>;

  /**
   * 时空创建 / 重命名 DOM 模态弹窗开合（#313）。
   *
   * 弹窗是真实 HTML `<input>`，盖在 Phaser 画布之上。Phaser 输入监听挂在 window 层，
   * 画布之上那次点击仍会被命中测试送到下层全屏遮罩 / 槽行，连带触发关闭或误进入。
   * 因此弹窗占用期间，所属场景必须冻结自己的 Phaser 输入派发；关闭后恢复。
   */
  'slot-dialog:opened': Record<string, never>;
  'slot-dialog:closed': Record<string, never>;

  /** 流速下拉开合：同上 */
  'speed:opened': Record<string, never>;
  'speed:closed': Record<string, never>;

  /**
   * 界面路由切换：当前主界面 / 功能页发生变化（页面级路由骨架的统一导航事件）。
   *
   * 与各面板 `xxx:opened/closed` 互补：后者描述单个模态的开合，前者描述
   * 「当前走到了信息架构的哪一页」，供闸门、埋点与后续返回层级统一读取。
   * from / to 为路由 id（见 scenes/navigation.ts 的 ROUTES 表），domain 为任务域。
   */
  'route:changed': {
    from: string;
    to: string;
    domain: string;
  };
}

/** 全部合法事件名 */
export type EventName = keyof GameEventMap;
