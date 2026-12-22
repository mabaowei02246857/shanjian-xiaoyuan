import Phaser from 'phaser';

import { bus } from '../bus';
import {
  FONT_FAMILY,
  GRID_ORIGIN_Y,
  HOTBAR_SLOT,
  HOTBAR_Y,
  HUD_BAR_HEIGHT,
  MESSAGE_Y,
  TILE,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_WIDTH,
} from '../config';
import { baseCanvasZoom, onViewportChange, viewportCenterX, viewportHeight, viewportWidth } from '../layout';
import { DOORS, NPC_SPOTS, ORIGIN_X, REGIONS, REGION_HEIGHT, INTERIOR_REGION_IDS, regionAtPlayer, regionOfPixel } from '../data/worldMap';
import { HELP_SECTIONS } from '../data/help';
import { playerPos } from '../session';
import { domMetricsPanel } from '../dom/metricsPanel';
import { domSlotDialog } from '../dom/slotDialog';
import { animal, audio, buyAnimal, collectAnimalProduct, collection, craft, createNewSlot, createNewGamePlusSlot, delivery, deleteSlotById, economy, enterSlot, expandBarn, fishJournal, flags, hotbar, inventory, quest, relation, renameSlotById, restartGame, save, saveNow, sellAnimal, skill, time, upgrades } from '../context';
import type { SlotInfo } from '../systems/saveSystem';
import { RECIPES } from '../data/recipes';
import { FISHES, RARITY_COLOR, fishConditionText } from '../data/fish';
import { AUDIO_CHANNELS, CHANNEL_LABELS, formatVolume } from '../systems/audioSettings';
import type { AudioChannel } from '../systems/audioSettings';
import { ITEM_BY_ID, collectionTotalOf, type CollectionGroup, type ItemConfig } from '../data/items';
import { moodTier, speciesDef, type SpeciesId } from '../data/animals';
import { NPCS } from '../data/npcs';
import { SEASONS, TOTAL_DAYS } from '../data/seasons';
import { TOOLS, type ToolId } from '../data/tools';
import { judgeFestival } from '../systems/festivalSystem';
import { currentGuide, firstActionReward, type Milestone } from '../systems/onboardingGuide';
import { FARM_COLS, FARM_ROWS } from '../systems/farmSystem';
import { INVENTORY_SLOTS } from '../systems/inventorySystem';
import { SPEED_OPTIONS } from '../systems/timeSystem';
import { LEVEL_THRESHOLDS, SKILL_LABEL } from '../data/skills';
import { makeToolTextures, TOOL_ICON, TOOL_ICON_SOURCE_SIZE } from './art';
import { PRODUCE_ART, SEED_ART } from './art/cropArt';
import { ITEM_ART } from './art/itemArt';
import { qualityTextColor } from './art/quality';
import {
  BUTTON_W,
  HOTBAR_WIDTH,
  HUD_BOTTOM_H,
  SLOT_CENTER_Y,
  TOOL_SLOT,
  TOOL_STRIP_W,
  menuButtonX,
  slotCenterX,
  toolCenterX,
} from './bottomBarLayout';
import {
  MENU_PANEL_H,
  MENU_PANEL_W,
  MENU_PANEL_X,
  MENU_PANEL_Y,
  MENU_ROW_CENTER_X,
  menuRowCenterY,
} from './menuLayout';
import { addText, applyRenderScale, refreshTextResolution } from './renderScale';
import { UI, MOTION, addPanelFrame, addPill, maskIn, panelIn } from './ui/theme';
import { RouteStack, routeDef } from './navigation';

/**
 * 界面场景：HUD、时间条、提示信息、底部工具栏与操作按钮。
 *
 * 与 FarmScene 并行运行 —— 这样界面元素不随摄像机滚动（立项文档 5.2）。
 * 本场景同样不含任何业务规则：所有数值都来自订阅的事件，
 * 点击工具栏只是把选中结果交给系统层（HotbarSystem），不在这里改任何状态。
 *
 * 摊位与「下一天」的入口都收敛在本场景：
 *   - 摊位：按钮与 E 键指向同一个 toggleShop，避免两处各自开合导致状态不一致
 *   - 下一天：只发一个总线请求，推进逻辑在编排层、重绘在 FarmScene
 *
 * 本文件里所有文本都走 addText()，它按 RENDER_SCALE 提高文字纹理密度。
 * 直接写 this.add.text 会让文字在放大的画布上发虚 —— 这正是「画质低」的成因之一。
 */

// 暖木 UI：颜色一律取自设计令牌（scenes/ui/theme.ts），不在场景里另写十六进制
const BAR_BG = UI.colors.barBg;
const SLOT_BG = UI.colors.slot;
const SLOT_BG_IDLE = UI.colors.slotIdle;
const SLOT_BG_EMPTY = UI.colors.slotEmpty;
const SLOT_STROKE = UI.colors.stroke;
const SLOT_STROKE_SELECTED = UI.colors.strokeGold;
const SWATCH_SEED = 0x9ab779;
const SWATCH_PRODUCE = 0xd6a53d;

/** 图鉴面板标签：四个收集分组 + 成就页 */
type CollectionTab = CollectionGroup | 'achievements';

const COLLECTION_GROUP_LABEL: Record<CollectionGroup, string> = {
  crop: '作物',
  fish: '鱼',
  forage: '采集',
  processed: '加工',
};

const COLLECTION_TABS: ReadonlyArray<{ key: CollectionTab; label: string }> = [
  { key: 'crop', label: '作物' },
  { key: 'fish', label: '鱼' },
  { key: 'forage', label: '采集' },
  { key: 'processed', label: '加工' },
  { key: 'achievements', label: '成就' },
];


/**
 * 界面层深度：菜单是**入口**，从它打开的面板是**内容**。
 *
 * 两者原本都是 200，于是点开「说明」后菜单仍盖在说明书上（深度相同时
 * 按添加顺序绘制，谁后加谁在上面，但菜单的半透明遮罩与底板一起压着，
 * 实际读起来就是「一层菜单糊在内容上」）。
 * 分成两级后：内容恒在菜单之上；再配合「点项目即收菜单」，入口不会挡内容。
 */
const MENU_DEPTH = 200;
const PANEL_DEPTH = 210;

/**
 * 小地图（需求 15）的屏幕位置与缩放。
 *
 * 世界 1600×2688 → 取宽 80px，scale = 80/1600 = 0.05，高 134px；放在右上角顶栏之下。
 * 缩放必须按**世界宽度**算：以前按 960 算，那是旧世界宽度，
 * 世界加宽后按旧值画出来的小地图只有西边三分之二，东侧新地全在地图外。
 */
const MINIMAP_W = 140;
/** 户外可达链（2026-11-21 主人反馈「河边应该是最后的可达位置」）：
 *  院子 → 邻居村 → 河边，河边排在最末。室内（屋内 / 三邻居家）不是「走到的下一站」，
 *  改为父区域旁的侧标芯片，不再作为色带排在河边之后 —— 旧版把七区按世界行号竖排，
 *  河边夹在中间、下面还跟着三间室内，读起来像「河边之后还有路」，与可达顺序不符。 */
const MINIMAP_OUTDOOR: readonly string[] = ['yard', 'village', 'river'];
/** 户外色带占的宽度；右侧留给室内侧标 */
const MINIMAP_BAND_W = 104;
const MINIMAP_SCALE = MINIMAP_BAND_W / WORLD_WIDTH;
const MINIMAP_CHIP_X = MINIMAP_BAND_W + 6;
/** 侧标：挂在父区域色带旁（屋内挂院子，三邻居家挂邻居村；农田屏挂在院子旁）。 */
const MINIMAP_CHIPS: ReadonlyArray<{ id: string; label: string; band: number; frac: number }> = [
  { id: 'room', label: '屋', band: 0, frac: 0.5 },
  { id: 'field', label: '田', band: 0, frac: 0.16 },
  { id: 'n1', label: '陈', band: 1, frac: 0.25 },
  { id: 'n2', label: '云', band: 1, frac: 0.5 },
  { id: 'n3', label: '满', band: 1, frac: 0.75 },
  { id: 'cave', label: '矿', band: 1, frac: 0.92 },
];
const MINIMAP_H = Math.round(MINIMAP_SCALE * REGION_HEIGHT * MINIMAP_OUTDOOR.length);
const MINIMAP = {
  // 挪到左下角（2026-10-09）：原来贴右上角，半透明面板正好盖在角色和树上挡视线。
  // 左下角是空旷草地，没有可交互物，缩略图放那儿不挡任何东西。
  x: 12,
  y: VIEW_HEIGHT - MINIMAP_H - 12,
  w: MINIMAP_W,
  h: MINIMAP_H,
  scale: MINIMAP_SCALE,
};

/** 世界像素 → 小地图坐标：户外按可达链折行，室内落到对应侧标中心 */
function minimapXY(wx: number, wy: number): { x: number; y: number } {
  const rid = regionOfPixel(wy);
  const oi = MINIMAP_OUTDOOR.indexOf(rid);
  if (oi >= 0) {
    return {
      x: wx * MINIMAP_SCALE,
      y: (oi * REGION_HEIGHT + (wy - REGIONS[rid].top)) * MINIMAP_SCALE,
    };
  }
  const chip = MINIMAP_CHIPS.find((c) => c.id === rid);
  if (chip) {
    return {
      x: MINIMAP_CHIP_X + 14,
      y: (chip.band + chip.frac) * REGION_HEIGHT * MINIMAP_SCALE,
    };
  }
  return { x: wx * MINIMAP_SCALE, y: wy * MINIMAP_SCALE };
}

/** 工具栏整体宽度与按钮位置统一由 bottomBarLayout 提供 —— 测试也从那里读，
 *  避免界面改了而测试还在按旧坐标点，静默失效。 */

export class UIScene extends Phaser.Scene {
  private seasonText!: Phaser.GameObjects.Text;
  private moneyText!: Phaser.GameObjects.Text;
  private messageText!: Phaser.GameObjects.Text;
  private messageTween?: Phaser.Tweens.Tween;

  /** 自动计时的当日进度条（前景，随进度伸缩） */
  private dayProgressBar!: Phaser.GameObjects.Rectangle;
  /** 顶栏数字时刻表：第几天 · 当天已过比例 · 还剩几分钟（2026-10-09） */
  private dayTimeText!: Phaser.GameObjects.Text;
  /** 顶栏下的常驻目标提示（已改为收进帮助面板，见 festivalTitleText） */
  private festivalTitleText: Phaser.GameObjects.Text | null = null;

  // ---- 界面路由骨架（页面级路由，见 scenes/navigation.ts）----
  /** 当前界面导航栈：记录从主界面进入的层级，支持逐层返回 */
  private router = new RouteStack();

  // ---- 新手引导与常驻下一步目标（onboardingGuide）----
  /** 本会话已达成的新手里程碑（新开局 / 切时空清空，不进存档） */
  private guideMilestones = new Set<Milestone>();
  /** 顶栏下方常驻的「下一步」指引文字 */
  private guideText!: Phaser.GameObjects.Text;

  private slotRects: Phaser.GameObjects.Rectangle[] = [];
  private slotSwatches: Phaser.GameObjects.Rectangle[] = [];
  private slotLabels: Phaser.GameObjects.Text[] = [];
  private slotCounts: Phaser.GameObjects.Text[] = [];
  private slotIcons: Phaser.GameObjects.Image[] = [];
  /** 需要随摊位开合整体禁用的一批可点对象 */
  private clickables: Phaser.GameObjects.Rectangle[] = [];

  // ---- 制造面板（需求 13）----
  private craftPanel?: Phaser.GameObjects.Container;
  private craftRows: Array<{
    id: string;
    cost: Array<{ name: Phaser.GameObjects.Text; qty: Phaser.GameObjects.Text }>;
    button: Phaser.GameObjects.Rectangle;
    buttonLabel: Phaser.GameObjects.Text;
  }> = [];
  /** 制造面板可滚动内容层：配方行（名称/描述/材料/按钮）挂在这个容器里随滚动平移 */
  private craftContent!: Phaser.GameObjects.Container;
  private craftContentH = 0;
  private craftContentViewH = 0;
  private craftScroll = 0;
  private craftContentStartY = 0;
  private craftScrollBar?: Phaser.GameObjects.Rectangle;
  private craftScrollDragStart?: { y: number; scroll: number };

  // ---- 鱼图鉴面板（v2 N16）----
  private fishPanel?: Phaser.GameObjects.Container;
  private fishRows: Array<{ state: Phaser.GameObjects.Text }> = [];

  // ---- 图鉴与成就面板（A7 界面接入）----
  /** 分组标签键：四组收集 + 成就页 */
  private collectionTab: CollectionTab = 'crop';
  private collectionPanel?: Phaser.GameObjects.Container;
  private collectionHeader?: Phaser.GameObjects.Text;
  private collectionRows: Array<{ name: Phaser.GameObjects.Text; state: Phaser.GameObjects.Text }> = [];
  private collectionTabs: Array<{ rect: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; key: CollectionTab }> = [];

  // ---- 技能等级面板（B5 界面接入）：四条技能线等级 + 经验进度，纯展示无奖励 ----
  private skillPanel?: Phaser.GameObjects.Container;
  private skillRows: Array<{
    name: Phaser.GameObjects.Text;
    level: Phaser.GameObjects.Text;
    bar: Phaser.GameObjects.Rectangle;
    fill: Phaser.GameObjects.Rectangle;
    note: Phaser.GameObjects.Text;
  }> = [];

  // ---- 村道告示板（A5 界面接入）：只读，交差找发布邻居 ----
  private questPanel?: Phaser.GameObjects.Container;
  private questRows: Array<{
    day: number;
    status: string;
    muted: boolean;
    bg: Phaser.GameObjects.Rectangle;
    title: Phaser.GameObjects.Text;
    brief: Phaser.GameObjects.Text;
    meta: Phaser.GameObjects.Text;
    state: Phaser.GameObjects.Text;
  }> = [];

  // ---- 门口出货箱（A6 界面接入）：左列箱内待结算，右列背包可入箱 ----
  private deliveryPanel?: Phaser.GameObjects.Container;
  private deliveryPreview?: Phaser.GameObjects.Text;
  private deliveryRows: Array<{
    kind: 'box' | 'bag';
    itemId: string;
    qty: number;
    objects: Phaser.GameObjects.GameObject[];
    hit?: Phaser.GameObjects.Rectangle;
  }> = [];

  // ---- 牲畜信息面板（B3 阶段 2）：右键牲口打开，可收产物 / 售卖 ----
  private animalPanel?: Phaser.GameObjects.Container;
  /** 当前查看的牲口 id；null = 面板未指向任何牲口 */
  private animalPanelId: string | null = null;
  private animalTitle?: Phaser.GameObjects.Text;
  private animalMoodText?: Phaser.GameObjects.Text;
  private animalStatusText?: Phaser.GameObjects.Text;
  private animalProductText?: Phaser.GameObjects.Text;
  private animalCollectBtn?: Phaser.GameObjects.Rectangle;
  private animalCollectLabel?: Phaser.GameObjects.Text;
  private animalSellLabel?: Phaser.GameObjects.Text;

  // ---- 棚舍管理面板（阶段 3）：棚牌打开，添购牲口 / 扩舍 ----
  private barnPanel?: Phaser.GameObjects.Container;
  /** 当前面板指向的物种；null = 未打开 */
  private barnSpecies: SpeciesId | null = null;
  private barnTitle?: Phaser.GameObjects.Text;
  private barnCountText?: Phaser.GameObjects.Text;
  private barnBuyBtn?: Phaser.GameObjects.Rectangle;
  private barnBuyLabel?: Phaser.GameObjects.Text;
  private barnExpandBtn?: Phaser.GameObjects.Rectangle;
  private barnExpandLabel?: Phaser.GameObjects.Text;

  // ---- 音量设置面板（需求 9）----
  private volumePanel?: Phaser.GameObjects.Container;
  private volumeTexts = new Map<AudioChannel, Phaser.GameObjects.Text>();

  // ---- 小地图（需求 15）----
  private minimapPlayer?: Phaser.GameObjects.Arc;
  private minimapBox?: Phaser.GameObjects.Container;
  /** 右上角的「山间小院 · 某区域」标签（「一屏一区」后的所在地提示） */
  private regionText!: Phaser.GameObjects.Text;
  /** 上一次写进去的区域名，用来避免每帧 setText（那会重建文字纹理） */
  private regionLabel = '';

  // ---- 工具条（左侧竖排：干不同的活用不同的工具） ----
  private toolRects: Phaser.GameObjects.Rectangle[] = [];
  /**
   * **工具条** —— 屋里没有可干的活，这一列藏起来，把画面还给这间屋子本身。
   *
   * ⚠️ 只藏工具条，背包与菜单按钮**必须留着**（2026-10-03 修正）。
   * 最初藏的是「工具条 + 背包 + 菜单按钮」整组，理由是「屋里用不到」。
   * 结果玩家**开局就中招**：`PLAYER_SPAWN = (16, 23)` 落在屋内区域（第 20–39 行），
   * 于是第一屏空空的、背包也不见了，看起来像没加载出来。
   *
   * 判据还是那条：**每时每刻要用的留界面，想起来才查的进菜单**。
   * 锄头镰刀在屋里用不上 → 藏；背包（我有什么）与菜单（下一天 / 买种子）
   * 在屋里照样要用 → 留。
   */
  private toolBarObjects: Array<Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image | Phaser.GameObjects.Text> = [];
  /** 是否正躲在屋里（用于只在状态翻转时切显隐，避免每帧无谓 setVisible） */
  private hudHidden = false;
  private selectedTool: ToolId = 'hoe';

  // ---- 操作说明面板（H，或点顶栏的「说明」）----
  /** 压暗全屏的遮罩，点它即关闭 */
  private helpMask!: Phaser.GameObjects.Rectangle;
  private helpPanel!: Phaser.GameObjects.Container;
  /** 可滚动的内容层：节标题与行文字都挂在这个容器里，随滚动上下平移 */
  private helpContent!: Phaser.GameObjects.Container;
  /** 内容总高 / 内容可视高（设计像素） */
  private helpContentH = 0;
  private helpContentViewH = 0;
  /** 当前滚动偏移（≤0，0 在顶部） */
  private helpScroll = 0;
  /** 内容层初始 y（面板局部坐标），滚动偏移叠加在它上面 */
  private helpContentStartY = 0;
  /** 滚条（内容不超高时为 undefined） */
  private helpScrollBar?: Phaser.GameObjects.Rectangle;
  /** 拖拽滚动起点记录 */
  private helpScrollDragStart?: { y: number; scroll: number };

  // ---- 菜单面板（底部「菜单」按钮）----
  private menuMask!: Phaser.GameObjects.Rectangle;
  private menuPanel!: Phaser.GameObjects.Container;
  /** 底部 HUD 的底板（世界在这里截止，见 createHudBase）。测试会读它确认没被删 */
  private hudBase!: Phaser.GameObjects.Rectangle;
  /** 菜单头部那几行（节气 / 日期 / 流速 / 待播），打开时刷新 */
  private menuInfoTexts: Phaser.GameObjects.Text[] = [];
  /** 菜单里「流速」那一行的文字，切完流速要跟着变 */
  private menuSpeedLabel: Phaser.GameObjects.Text | null = null;
  /** 流速下拉浮层（null = 未展开） */
  private speedDropdown: Phaser.GameObjects.Container | null = null;

  // ---- 时空选择 / 管理面板（多平行时空）----
  /** 全屏遮罩。启动自动弹出时不可点它关闭（必须选一个时空才能玩） */
  private slotMask!: Phaser.GameObjects.Rectangle;
  private slotPanel!: Phaser.GameObjects.Container;
  /** 列表行容器：每次打开按当前槽位重建 */
  private slotRowsHolder?: Phaser.GameObjects.Container;
  /** 面板是否由启动流程自动弹出（true = 必须选一个才能关） */
  private slotMustChoose = false;
  /** 「删除时空」的二步确认：第一次点只亮警告，3 秒内再点才真的删 */
  private slotDeleteConfirm: { id: string; at: number } | null = null;
  /** 「回到标题」的二步确认：第一次点只亮警告，3 秒内再点才真的回程 */
  private titleReturnConfirm: { at: number } | null = null;
  /** 回程转场进行中：穿黑淡出到切场景完成前，拦截重复触发 */
  private returning = false;
  /** 导入存档用的隐藏文件选择框（懒创建，Phaser 无原生文件选择 API） */
  private saveFileInput?: HTMLInputElement;
  /** 登记所有关闭叉号：面板归属 + 坐标 + 命中区（供测试断言统一性） */
  private closeButtons: Array<{
    panel: Phaser.GameObjects.Container;
    name: string;
    x: number;
    y: number;
    hit: Phaser.GameObjects.Rectangle;
  }> = [];
  /** 正在建叉号的面板名（addCloseX 内部用） */
  private closeButtonOwner = '';

  private unsubscribers: Array<() => void> = [];

  /**
   * 随视口宽度重排的锚点。
   *
   * 界面的**纵向**布局是固定的（视口高度恒为 640 设计像素），所以只有横向要adapt。
   * 与其在 relayout 里逐个对象写死新坐标，不如记住「它原本在哪」和「它贴哪一边」：
   *   right  → 与右边缘的距离保持不变（金额、种子数、小地图、右侧按钮）
   *   center → 水平居中（提示条、底部工具栏整体）
   * 重排时统一加同一个位移量，天然幂等 —— 反复缩放窗口也不会越跑越偏。
   */
  private anchors: Array<{ obj: { x: number }; x0: number; mode: 'right' | 'center' | 'left' }> = [];

  /** 需要跟着视口拉伸宽度的横条（顶栏底、当日进度条） */
  private stretchy: Array<{ obj: Phaser.GameObjects.Rectangle; h: number }> = [];

  /**
   * 需要**重新求值**而不是简单平移的对象，例如底部工具栏。
   *
   * 为什么不能也走 anchor：`slotCenterX()` / `menuButtonX()` 内部已经按视口居中过了，
   * 再套一层「居中平移」等于把位移算两遍 —— 按钮会整体向右多偏 delta/2。
   * 症状是「地块点得中、按钮全都点不中」，因为地块在 FarmScene（不受影响）。
   * 这类对象登记成「重算」而不是「平移」，位置永远等于布局函数的返回值。
   */
  private respace: Array<() => void> = [];

  /** 把一个对象登记为「贴左边 / 贴右边 / 水平居中」 */
  private anchor<T extends { x: number }>(obj: T, mode: 'right' | 'center' | 'left'): T {
    this.anchors.push({ obj, x0: obj.x, mode });
    return obj;
  }

  /**
   * 面板右上角的关闭叉号（2026-10-04）。
   *
   * 之前每个面板的退出方式都不一样：说明/菜单靠点遮罩、摊位按 ESC、
   * 制造与音量**根本没有出口**（只能按 C / 音量键再按一次）——
   * 「同一个界面家族，关闭方式却要看说明书」本身就是可用性问题。
   * 统一成右上角一个叉号，位置与大小全都一样，形成肌肉记忆。
   *
   * 三个部件都做出来（底板 + 描边 + 叉），因为：
   *  - 底板 + 描边 → 在深色面板上能看清边界（13px 的裸叉在 0.96 底色上很淡）
   *  - 26×26 → 足够大，桌面端不会点不中
   *  - hover 变色 → 告诉玩家它可点
   */
  private addCloseX(
    panel: Phaser.GameObjects.Container,
    x: number,
    y: number,
    onClose: () => void,
  ): void {
    const bg = this.add.rectangle(x, y, 26, 26, SLOT_BG, 0.95).setOrigin(0.5, 0.5);
    bg.setStrokeStyle(1, SLOT_STROKE, 1);
    const x1 = addText(this, x, y, '×', {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color: UI.font.onDark,
    }).setOrigin(0.5, 0.5);
    const hit = this.add.rectangle(x, y, 30, 30, 0xffffff, 0.001).setOrigin(0.5, 0.5);
    hit.setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => onClose());
    // 悬停变亮：这是「这个真的能点」的最便宜的可供性提示
    hit.on('pointerover', () => {
      bg.setFillStyle(UI.colors.terracotta, 1);
      x1.setColor(UI.font.onDark);
    });
    hit.on('pointerout', () => {
      bg.setFillStyle(SLOT_BG, 0.95);
      x1.setColor(UI.font.onDark);
    });
    panel.add(bg);
    panel.add(x1);
    panel.add(hit);
    // 记下位置供测试断言「每个面板的叉号都在右上角」——
    // 「有没有」能靠截图看，「位置对不对、是不是同一个地方」只能靠数据
    this.closeButtons.push({ panel, name: this.closeButtonOwner, x, y, hit });
  }

  /**
   * 测试专用：已登记的关闭叉号，含**屏幕绝对坐标**。
   *
   * 必须加上容器的位移（anchor 会把面板容器按「贴右 / 居中」平移），
   * 否则报出去的是建面板时的设计坐标，与实际点击位置差一个 anchor 的量 ——
   * 点下去命不中，断言会一直判失败（而功能其实是好的）。
   */
  debugCloseButtons(): Array<{ panel: string; x: number; y: number }> {
    return this.closeButtons.map((b) => ({
      panel: b.name,
      x: b.x + b.panel.x,
      y: b.y + b.panel.y,
    }));
  }

  /** 测试专用：点某个面板的关闭叉号（走它自己的 emit，理由见 main.ts 的 clickClose） */
  debugClickClose(name: string): boolean {
    const b = this.closeButtons.find((x) => x.name === name);
    if (!b) return false;
    b.hit.emit('pointerdown');
    return true;
  }

  /** 测试专用：告示板每行的状态与置灰口径（不读屏幕像素） */
  debugQuestPanelRows(): Array<{ day: number; status: string; muted: boolean }> {
    return this.questRows.map((row) => ({ day: row.day, status: row.status, muted: row.muted }));
  }

  /** 测试专用：出货箱面板的行（index 用于走真实点击回调） */
  debugDeliveryRows(): Array<{ index: number; kind: 'box' | 'bag'; itemId: string; qty: number }> {
    return this.deliveryRows.map((row, index) => ({ index, kind: row.kind, itemId: row.itemId, qty: row.qty }));
  }

  /** 测试专用：点背包行放 1 份；左列箱内记录不可点，返回 false */
  debugClickDeliveryRow(index: number): boolean {
    const row = this.deliveryRows[index];
    if (!row?.hit) return false;
    row.hit.emit('pointerdown');
    return true;
  }

  /** 测试专用：底部底板在不在（世界漏到界面后面就是它被删了） */
  debugHudBase(): boolean {
    return this.hudBase.visible;
  }

  /** 测试专用：某个面板当前是否开着 */
  debugPanelOpen(id: string): boolean {
    if (id === 'craft') return this.craftPanel?.visible ?? false;
    if (id === 'volume') return this.volumePanel?.visible ?? false;
    if (id === 'help') return this.helpPanel?.visible ?? false;
    if (id === 'fish') return this.fishPanel?.visible ?? false;
    if (id === 'collection') return this.collectionPanel?.visible ?? false;
    if (id === 'skill') return this.skillPanel?.visible ?? false;
    if (id === 'quest') return this.questPanel?.visible ?? false;
    if (id === 'delivery') return this.deliveryPanel?.visible ?? false;
    return this.menuPanel?.visible ?? false;
  }

  /** 测试专用：流速下拉是否展开 */
  debugSpeedDropdownOpen(): boolean {
    return this.speedDropdown !== null;
  }

  /** 登记一个「位置由布局函数重新算出」的对象 */
  private respace1<T extends { x: number }>(obj: T, computeX: () => number): T {
    this.respace.push(() => {
      obj.x = computeX();
    });
    return obj;
  }

  /** 登记一个需要改宽度的横条 */
  private stretch(obj: Phaser.GameObjects.Rectangle): Phaser.GameObjects.Rectangle {
    this.stretchy.push({ obj, h: obj.height });
    return obj;
  }

  /**
   * 固定界面相机只用基础缩放（baseCanvasZoom），不乘用户缩放因子 userZoom。
   *
   * applyRenderScale 用的是 currentZoom()（基础 × userZoom），那是给世界场景
   * 放大看地用的；顶栏、工具栏、菜单贴在屏幕上，若跟着 userZoom 一起放大，
   * 默认最大档下可视高度只剩一半，顶栏和底栏会被推出屏幕。这里在
   * applyRenderScale 之后把相机压回基础缩放并重新居中。
   */
  private fixFixedCamera(): void {
    const cam = this.cameras.main;
    cam.setZoom(baseCanvasZoom());
    cam.centerOn(viewportCenterX(), viewportHeight() / 2);
  }

  /** 按当前视口宽度重排界面 */
  private relayout(): void {
    const delta = viewportWidth() - VIEW_WIDTH;
    for (const a of this.anchors) {
      a.obj.x = a.x0 + (a.mode === 'right' ? delta : a.mode === 'left' ? 0 : delta / 2);
    }
    for (const s of this.stretchy) {
      s.obj.setSize(viewportWidth(), s.h);
      // 贴着视口下沿的（origin 在下边的那几个）要重新定位 y ——
      // 视口高度变了还停在旧 y，底板就会离底甚至翻到中间
      if (s.obj.originY === 1) s.obj.setY(viewportHeight());
    }
    for (const fn of this.respace) fn();
  }

  constructor() {
    super('UIScene');
  }

  /**
   * 二次进入场景前清掉上一轮残留的界面对象引用与会话级 UI 状态。
   *
   * Phaser stop 场景只销毁显示对象、退订事件总线，并不重建场景实例 ——
   * 类字段（数组 / Map / 标量）会沿用到下一次 create。这里把累积型集合重置为空，
   * 避免渲染方法遍历到已销毁的旧 GameObject（对其 setColor 会因纹理源为 null 抛错）。
   * 纯玩法状态存在 world 内存里，不在这里动。
   */
  private resetTransientUiState(): void {
    this.slotRects = [];
    this.slotSwatches = [];
    this.slotLabels = [];
    this.slotCounts = [];
    this.slotIcons = [];
    this.clickables = [];
    this.craftRows = [];
    this.fishRows = [];
    this.collectionRows = [];
    this.collectionTabs = [];
    this.skillRows = [];
    this.questRows = [];
    this.deliveryRows = [];
    this.toolRects = [];
    this.toolBarObjects = [];
    this.menuInfoTexts = [];
    this.closeButtons = [];
    this.anchors = [];
    this.stretchy = [];
    this.respace = [];
    this.volumeTexts.clear();
    this.guideMilestones.clear();

    // 会话级 UI 标量复位（不涉及玩法存档）
    this.regionLabel = '';
    this.hudHidden = false;
    this.craftScroll = 0;
    this.helpScroll = 0;
    this.slotMustChoose = false;
    this.slotDeleteConfirm = null;
    this.titleReturnConfirm = null;
    this.returning = false;
    this.animalPanelId = null;
    this.barnSpecies = null;
  }

  create(): void {
    // 场景被 stop 后 Phaser 复用同一实例：类字段（数组 / Map / 标量）不会随 shutdown
    // 重置，上一轮创建的界面对象虽已销毁，引用却留在集合里。二次 create 先清干净，
    // 否则渲染方法会对着已销毁的 Text/Rectangle 调 setColor，内部纹理源为 null 抛错。
    this.resetTransientUiState();
    applyRenderScale(this);
    this.fixFixedCamera();
    this.scene.bringToTop();

    this.createTopBar();
    this.createGuide();
    this.createMessage();
    this.createHudBase();
    this.createHotbar();
    this.createToolBar();
    this.createMinimap();
    this.createVolumeControl();
    this.createCraftPanel();
    this.createFishPanel();
    this.createCollectionPanel();
    this.createSkillPanel();
    this.createQuestPanel();
    this.createDeliveryPanel();
    this.createAnimalPanel();
    this.createBarnPanel();
    this.createHelpPanel();
    this.bindHelpWheel();
    this.bindCraftWheel();
    this.createMenuPanel();
    this.createSlotPanel();
    this.createSpeedControl();
    this.bindShortcuts();

    // 先按当前视口摆一次，再订阅后续变化
    this.relayout();
    /**
     * 视口变化时**两件事都要做**：重排布局 + 重设相机缩放。
     *
     * ⚠️ 漏掉后者会表现成「浏览器放大后底部栏飘到半空中」（2026-10-03 实测）。
     * 因为缩放不是布局的一部分：`applyRenderScale` 要按**当前** zoom 重新
     * setZoom + centerOn，而 zoom 是从画布尺寸推出来的。浏览器放大 → 画布
     * CSS 尺寸变了 → zoom 变了 → 相机却还留着旧 zoom，于是整个界面被按旧倍率
     * 画在新尺寸的画布上：底部栏被推到画面外，顶栏字被放得巨大。
     *
     * `relayout()` 只动 anchors / stretchy / respace 三类**布局**对象，
     * 碰不到相机 —— 两者是并列的两步，缺一不可。
     */
    this.unsubscribers.push(
      onViewportChange(() => {
        applyRenderScale(this);
        this.fixFixedCamera();
        this.relayout();
        // 相机 zoom 变了，已有文本的纹理密度要按新 zoom 重渲，否则老文字仍是旧位图
        refreshTextResolution(this);
      }),
    );

    // 只订阅，不反向调用场景层 —— 层间通信全部经由事件总线
    this.unsubscribers.push(
      bus.on('time:changed', (p) => this.renderTime(p.day, p.seasonIndex)),
      bus.on('time:speedChanged', () => {
        // 流速文字现在住在菜单里（顶栏已精简），菜单开着就同步刷新
        if (this.menuPanel?.visible) {
          this.renderMenuInfo();
          this.refreshMenuSpeedLabel();
        }
      }),
      bus.on('money:changed', (p) => this.renderMoney(p.money)),
      bus.on('ui:message', (p) => this.showMessage(p.text, p.kind, p.ttlMs)),
      // 成就首次达成：弹一条解锁提示，比普通反馈稍久停留后自动淡出
      bus.on('achievement:unlocked', (p) =>
        this.showMessage(`成就达成 · ${p.label}`, 'success', 2800),
      ),
      // 技能跨档升级：弹一条升级提示（纯展示，不挂钩奖励）
      bus.on('skill:leveledUp', (p) =>
        this.showMessage(`技能升级 · ${SKILL_LABEL[p.skill]} Lv.${p.to}`, 'success', 2800),
      ),
      bus.on('inventory:changed', () => this.renderHotbar()),
      bus.on('selection:changed', () => this.renderHotbar()),
      bus.on('audio:volumeChanged', () => this.renderVolumePanel()),
      bus.on('inventory:changed', () => this.renderCraftPanel()),
      bus.on('craft:done', (p) => {
        this.renderCraftPanel();
        this.renderHotbar();
        // 首次打造任一农具升级（水壶 / 宽刃锄头 / 宽刃镰刀 / 锋利斧头）置位引导里程碑
        if (p.upgrade) this.markMilestone('upgradedTool');
      }),
      // 手持农具变化：本场景发出后自己也要刷新高亮（测试探针同样走这个事件）
      bus.on('tool:changed', (p) => {
        this.selectedTool = p.tool;
        this.renderToolSelection();
      }),
      // 目标提示依赖背包/货币/关系，三者任一变都要重算
      bus.on('inventory:changed', () => this.renderGoal()),
      bus.on('money:changed', () => this.renderGoal()),
      bus.on('relation:stageChanged', () => this.renderGoal()),
      // 新手引导：首次完成对应动作置位里程碑，并刷新常驻下一步指引
      bus.on('door:used', (p) => {
        if (p.kind === 'leave') this.markMilestone('leftHouse');
      }),
      bus.on('plot:acted', (p) => {
        if (p.action === 'till') this.markMilestone('tilled');
      }),
      bus.on('crop:planted', () => this.markMilestone('planted')),
      bus.on('crop:watered', () => this.markMilestone('watered')),
      bus.on('crop:harvested', () => this.markMilestone('harvested')),
      // 终局进度依赖背包与关系，任一变化都重算常驻指引
      bus.on('inventory:changed', () => this.renderGuide()),
      bus.on('relation:stageChanged', () => this.renderGuide()),
      // 操作被拒：给一句橙色 warn 提示，说明这一下为什么没生效
      bus.on('plot:actionRejected', (p) => {
        this.showMessage(p.reason || '这里还做不了', 'warn', 2000);
      }),
      bus.on('slot:entered', () => this.resetGuide()),
      bus.on('game:restarted', () => this.resetGuide()),
      bus.on('slot:entered', () => this.closeAnimalPanel()),
      bus.on('game:restarted', () => this.closeAnimalPanel()),
      bus.on('slot:entered', () => this.closeBarnPanel()),
      bus.on('game:restarted', () => this.closeBarnPanel()),
      bus.on('game:restarted', () => this.renderGoal()),
      bus.on('shop:opened', () => this.setBottomInteractive(false)),
      bus.on('shop:closed', () => this.setBottomInteractive(true)),
      // 点击场景里的邻居 → 开对话框。对话框是界面层的东西，
      // 与摊位一样收在本场景里启停，场景层只负责告诉我们「点了谁」
      bus.on('npc:interact', (p) => this.openDialogue(p.npcId)),
      // 右键牲口 → 开信息面板；收产物后面板刷新，售出后关闭面板
      bus.on('animal:inspect', (p) => this.openAnimalPanel(p.animalId)),
      bus.on('animal:collected', () => this.refreshAnimalPanelIfOpen()),
      bus.on('animal:sold', () => this.closeAnimalPanel()),
      // 棚牌点击 → 开棚舍管理面板；添购 / 扩舍后面板刷新
      bus.on('barn:manage', (p) => this.openBarnPanel(p.species)),
      bus.on('animal:bought', () => this.refreshBarnPanelIfOpen()),
      bus.on('animal:expanded', () => this.refreshBarnPanelIfOpen()),
      // 村道告示板：只读查看最近委托；交差在对应邻居的对话框里完成
      bus.on('ui:questBoardRequested', () => this.toggleQuestPanel(true)),
      bus.on('quest:posted', () => this.refreshQuestPanelIfOpen()),
      bus.on('quest:fulfilled', () => this.refreshQuestPanelIfOpen()),
      bus.on('inventory:changed', () => this.refreshQuestPanelIfOpen()),
      bus.on('slot:entered', () => this.toggleQuestPanel(false)),
      bus.on('game:restarted', () => this.toggleQuestPanel(false)),
      // 出货箱：点箱开面板；入箱/隔夜结算/背包变化时同步刷新
      bus.on('ui:deliveryBoxRequested', () => this.toggleDeliveryPanel(true)),
      bus.on('delivery:deposited', () => this.refreshDeliveryPanelIfOpen()),
      bus.on('delivery:settled', () => this.refreshDeliveryPanelIfOpen()),
      bus.on('inventory:changed', () => this.refreshDeliveryPanelIfOpen()),
      bus.on('slot:entered', () => this.toggleDeliveryPanel(false)),
      bus.on('game:restarted', () => this.toggleDeliveryPanel(false)),
      // 秋分终局：开结算；结算里点「重开」则清档重开
      bus.on('festival:begin', () => this.openFestival()),
      bus.on('festival:restart', () => {
        this.scene.stop('FestivalScene');
        restartGame();
      }),
      // 看完结局选择留在当前世界继续经营：只关结算界面，存档与进度原样保留
      bus.on('festival:continue', () => {
        this.scene.stop('FestivalScene');
      }),
    );

    // 时空命名/改名 DOM 弹窗占用期间，冻结本场景自身的 Phaser 输入派发；
    // 否则 window 级指针监听会把画布之上那次点击送到下层全屏遮罩/槽行，
    // 连带触发「点空白关闭」或误进入槽位，表现为一点输入框弹窗就消失。
    this.unsubscribers.push(
      bus.on('slot-dialog:opened', () => {
        this.input.enabled = false;
      }),
      bus.on('slot-dialog:closed', () => {
        this.input.enabled = true;
      }),
    );

    // UIScene 启动晚于 FarmScene 的首次广播，这里按当前状态补一次初始渲染
    this.renderTime(time.currentDay, time.currentSeasonIndex);
    this.renderMoney(economy.money);
    this.renderHotbar();

    // 读档/刷新时若已站在秋分（第 40 日），直接把丰收宴结算补出来。
    // 否则玩家若在推进到第 40 天的那一刻不在屏幕前（自动计时会自己走完），
    // 结算就永远错过了 —— 而第 40 天再点「下一天」只会被 isFinalDay 拦住。
    if (time.currentDay >= TOTAL_DAYS) this.openFestival();

    // 多平行时空的「选槽」职责已上移到启动级标题页（TitleScene）：玩家在进农场前
    // 就选好了这次进哪个世界，这里不再强制弹时空列表。需要切换 / 新建 / 删除时空，
    // 由玩家从菜单「时空管理」主动进入。

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
    });
  }

  // -------------------------------------------------------------------------
  // 顶部信息栏
  // -------------------------------------------------------------------------

  /** 每帧更新：自动计时的当日进度条 + 小地图上的玩家点（都只改坐标/缩放，不重建对象） */
  update(): void {
    // 进度条宽 = 背景宽 × 进度；用 scaleX 而非 setDisplaySize 避免每帧重算锚点
    this.dayProgressBar.setScale(time.dayProgress, 1);
    // 时刻表：第几天 · 当天过了几成 · 还剩几分钟（按当前流速换算）
    const pct = Math.round(time.dayProgress * 100);
    const leftMin = Math.ceil(time.msUntilNextDay / 60000);
    this.dayTimeText.setText(`第 ${time.currentDay} 天 · 过了 ${pct}% · 约剩 ${leftMin} 分`);
    this.updateMinimap();
  }

  /** 当日进度条（H3 自变量的界面入口） */
  private createSpeedControl(): void {
    // 流速按钮已从顶栏移除（顶栏精简）：切换入口在菜单的「流速 N 分/日」一行，
    // 当前流速也显示在菜单头部。self.speedText 仍在（renderSpeed 会写它），
    // 只是不再挂到可见的按钮上。

    // 当日进度条：顶栏底部一条 3px 细线，填满即自动进入下一天
    const barY = HUD_BAR_HEIGHT - 2;
    // 底槽（进度为空时可见的暗线）与前进度条都要横贯整个视口
    this.stretch(this.add.rectangle(0, barY, VIEW_WIDTH, 3, UI.colors.progressBg, 0.35).setOrigin(0, 0.5));
    this.dayProgressBar = this.stretch(
      this.add.rectangle(0, barY, VIEW_WIDTH, 3, UI.colors.progress, 0.9).setOrigin(0, 0.5),
    );
  }

  private createTopBar(): void {
    // 顶栏三段胶囊 —— 3A HUD 的经典三区：情境（左）/ 目标与时间（中）/ 资源（右）。
    // 底条保持半透明：角色走到屏幕顶行时仍透得出来（「已到边界」必须可读）。
    this.stretch(this.add.rectangle(0, 0, VIEW_WIDTH, HUD_BAR_HEIGHT, BAR_BG, 0.96).setOrigin(0, 0));
    this.stretch(
      this.add
        .rectangle(0, HUD_BAR_HEIGHT - 1, VIEW_WIDTH, 1, UI.colors.strokeGold, 0.48)
        .setOrigin(0, 0),
    );

    // 左：小院题签 + 节气，一眼先认出“这是山间小院”，再看时令。
    addPill(this, { x: 12, y: 6, w: 214, h: 30 });
    this.add.rectangle(24, 21, 6, 15, UI.colors.good, 1).setAngle(-28);
    this.add.rectangle(31, 18, 5, 12, UI.colors.strokeGold, 0.9).setAngle(26);
    this.seasonText = addText(this, 42, 13, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: UI.font.green,
    });

    // 中：当日进度胶囊（第几天 · 过了几成 · 还剩几分钟）
    const dayW = 306;
    this.anchor(addPill(this, { x: VIEW_WIDTH / 2 - dayW / 2, y: 7, w: dayW, h: 27 }), 'center');
    this.dayTimeText = this.anchor(
      addText(this, VIEW_WIDTH / 2, 13, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.onDark,
      }).setOrigin(0.5, 0),
      'center',
    );

    // 右：金钱胶囊（金币点 + 数值）
    const moneyW = 112;
    this.anchor(addPill(this, { x: VIEW_WIDTH - 20 - moneyW, y: 6, w: moneyW, h: 30 }), 'right');
    const coin = this.anchor(
      this.add.circle(VIEW_WIDTH - 20 - moneyW + 14, 20, 4.5, UI.colors.coin, 1),
      'right',
    );
    coin.setStrokeStyle(1, 0x8a6a1e, 1);
    this.moneyText = this.anchor(
      addText(this, VIEW_WIDTH - 34, 15, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: UI.font.gold,
      }).setOrigin(1, 0),
      'right',
    );
  }

  /**
   * 「丰收宴进度」不再常驻在画面上（界面精简诉求），改放在帮助面板
   * （按 H 打开的菜单式提示框）的「秋分丰收宴」节里动态显示。
   *
   * 这一行标题在面板每次打开、以及相关状态变化时刷新，回答「我还差几件事」。
   */
  /** 由当前状态重算丰收宴进度文案 */
  private festivalProgressLabel(): string {
    const r = judgeFestival(inventory, relation, flags.waterwheel, NPCS.map((n) => n.id));
    const done = r.requirements.filter((x) => x.met).length;
    return done === 3 ? '秋分丰收宴（已就绪）' : `秋分丰收宴（已达成 ${done}/3）`;
  }

  /** 刷新帮助面板里的丰收宴节标题（面板开着时状态变化要跟着变） */
  private renderGoal(): void {
    if (this.festivalTitleText) {
      this.festivalTitleText.setText(this.festivalProgressLabel());
    }
  }

  // -------------------------------------------------------------------------
  // 提示条
  // -------------------------------------------------------------------------

  private createMessage(): void {
    this.messageText = this.anchor(
      addText(this, VIEW_WIDTH / 2, MESSAGE_Y, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: UI.font.onDark,
        backgroundColor: '#24352ae6',
        padding: { x: 15, y: 8 },
      }).setOrigin(0.5, 0),
      'center',
    );

    // 文本为空时 Phaser 仍会绘制 backgroundColor，因此先隐藏，有消息时再显示
    this.messageText.setVisible(false);
  }

  // -------------------------------------------------------------------------
  // 常驻「下一步」指引（新手引导与终局目标追踪）
  // -------------------------------------------------------------------------

  private createGuide(): void {
    // 顶栏正下方一条居中胶囊，常驻显示「现在该做什么」；半透明，不挡住角色
    this.guideText = this.anchor(
      addText(this, VIEW_WIDTH / 2, HUD_BAR_HEIGHT + 8, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: UI.font.onDark,
        backgroundColor: '#24352acc',
        padding: { x: 12, y: 6 },
      }).setOrigin(0.5, 0),
      'center',
    );
    this.renderGuide();
  }

  /** 置位一个新手里程碑；首次达成时给一句正向反馈并重算指引 */
  private markMilestone(m: Milestone): void {
    if (this.guideMilestones.has(m)) return;
    this.guideMilestones.add(m);
    const reward = firstActionReward(m);
    if (reward) this.showMessage(reward, 'info', 2600);
    this.renderGuide();
  }

  /** 切时空 / 重开：清空本会话里程碑并回到初始指引 */
  private resetGuide(): void {
    this.guideMilestones.clear();
    // 读到已有进度的存档（第 2 天起）：新手机早已完成，直接跳到终局指引，
    // 否则老存档一进来还在教“切到锄头、选种子”，挡视野又出戏。
    if (time.currentDay > 1) {
      for (const m of ['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool'] as Milestone[]) {
        this.guideMilestones.add(m);
      }
    }
    this.renderGuide();
  }

  /** 由里程碑与终局判定重算常驻指引文案 */
  private renderGuide(): void {
    const festival = judgeFestival(inventory, relation, flags.waterwheel, NPCS.map((n) => n.id));
    // 读档时序兜底：resetGuide 跑在 setDay 之前时 currentDay 还是 1，
    // 等到日期加载进来（第 2 天起）再补置位新手段，避免老存档从头教学
    if (time.currentDay > 1 && this.guideMilestones.size === 0) {
      for (const m of ['leftHouse', 'tilled', 'planted', 'watered', 'harvested', 'upgradedTool'] as Milestone[]) {
        this.guideMilestones.add(m);
      }
    }
    const step = currentGuide(this.guideMilestones, festival);
    this.guideText.setText(step.text);
  }

  // -------------------------------------------------------------------------
  // 底部工具栏与操作按钮
  // -------------------------------------------------------------------------

  /**
   * 底部 HUD 的**底板**（2026-10-08）。
   *
   * 相机下移之后，世界内容会一直延伸到屏幕最下沿 —— 而工具格与背包格之间
   * 有缝隙，草地会从缝里露出来（截图里能看到）。没有底板时，
   * 界面像是「浮」在世界上而不是「切」在世界上。
   *
   * 铺满**整条视口宽度**而不是只铺工具+背包的宽度：底板的作用是
   * 「世界在这里截止」，只铺中间一段的话两端的世界仍然伸到底。
   *
   * 高度比 HUD_BOTTOM_H 多 1px：贴底那一行要盖住，不能漏出缝。
   * 不透明（0.97）：底下是草地，半透明会让世界透上来。
   */
  private createHudBase(): void {
    const h = HUD_BOTTOM_H + 1;
    // 底板深度 -1：画在所有 HUD 元素**下面**（工具格/背包格都是默认 0），
    // 否则它会把格子盖掉
    const base = this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, h, BAR_BG, 0.99).setOrigin(0, 1).setDepth(-1),
    );
    this.hudBase = base;
    // 登记成「要跟着视口高度重算」：画布铺满窗口后视口高会变，
    // 写死 y 会让底板离底或离顶（这正是之前「底部栏飘到半空中」的同类问题）
    // 顶部一条浅木压边：让底板与世界的交界是一条明确的线，而不是渐变
    this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, 1, UI.colors.strokeGold, 0.36).setOrigin(0, 0).setDepth(-1),
    );
  }

  private createHotbar(): void {
    // 格子内的排版一律按**格子尺寸的比例**算，不写死像素。
    //
    // 之前全是写死的（色块 y −15、宽 SLOT−20，数量 y +15，字号 11 / 12）。
    // 格子从 52 缩到 40 之后，这些固定偏移就顶到了格子边缘 —— 数字与色块
    // 看着要溢出格子、彼此也挤在一起。以 52 为基准等比缩放后，
    // 格子再改尺寸，内部排版自动跟上，不用回来改一串魔数。
    //
    // 字号不做**线性**缩放：格子缩 23% 若字号也缩 23%，11px 会掉到 8px 看不清。
    // 这里只让它小幅跟随（0.6 + 0.4·k），并设下限保底。
    const SLOT_BASE = 52;
    const k = HOTBAR_SLOT / SLOT_BASE;
    const swatchW = HOTBAR_SLOT * 0.62;
    const swatchDy = HOTBAR_SLOT * 0.29;
    const labelSize = Math.max(9, Math.round(11 * (0.6 + 0.4 * k)));
    const countSize = Math.max(10, Math.round(12 * (0.6 + 0.4 * k)));
    const countDx = HOTBAR_SLOT * 0.1;
    const countDy = HOTBAR_SLOT * 0.29;
    // 物品图标（种子袋 / 成品）：源图 96×96，缩到格内 0.6 边长，摆在上半区
    const iconSize = HOTBAR_SLOT * 0.6;
    const iconScale = iconSize / 96;
    const iconDy = HOTBAR_SLOT * 0.16;

    // 背包组背板：8 个格子收进一块带描边的面板，而不是 8 个漂浮的方格
    const bagPlate = this.respace1(
      this.add.rectangle(slotCenterX(0) - HOTBAR_SLOT / 2 - 8, SLOT_CENTER_Y(), HOTBAR_WIDTH + 16, HOTBAR_SLOT + 12, UI.colors.barSoft, 0.9),
      () => slotCenterX(0) - HOTBAR_SLOT / 2 - 8,
    );
    bagPlate.setStrokeStyle(1, UI.colors.strokeDark, 0.8);

    for (let i = 0; i < INVENTORY_SLOTS; i += 1) {
      const cx = slotCenterX(i);

      // 位置一律由 slotCenterX(i) 现算 —— 它内部已按视口居中，
      // 因此这里只能登记为「重算」，不能再套平移锚点（会算两遍，见 respace 的注释）
      const rect = this.respace1(
        this.add.rectangle(cx, SLOT_CENTER_Y(), HOTBAR_SLOT, HOTBAR_SLOT, SLOT_BG_IDLE, 0.92),
        () => slotCenterX(i),
      );
      rect.setStrokeStyle(1, SLOT_STROKE, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => this.onSlotClicked(i));
      // 悬停预览：未选中的格子悬停时给一圈浅金描边，选中态仍由 renderHotbar 管理
      rect.on('pointerover', () => {
        const slot = inventory.entries()[i];
        const isSelected =
          slot !== undefined &&
          (hotbar.selectedSeedItemId === slot.itemId || hotbar.selectedFertilizerItemId === slot.itemId);
        if (!isSelected) rect.setStrokeStyle(2, SLOT_STROKE_SELECTED, 0.7);
      });
      rect.on('pointerout', () => this.renderHotbar());

      // 色块在文字之上、背景之下：用颜色一眼区分种子与收成
      const swatch = this.respace1(
        this.add
          .rectangle(cx, SLOT_CENTER_Y() - swatchDy, swatchW, 8 * k, SWATCH_SEED)
          .setVisible(false),
        () => slotCenterX(i),
      );

      // 物品插画图标：有专属图标的作物物品用它替代色块；其余物品仍回落色块
      const icon = this.respace1(
        this.add
          .image(cx, SLOT_CENTER_Y() - iconDy, SEED_ART.C01.key)
          .setScale(iconScale)
          .setVisible(false),
        () => slotCenterX(i),
      );

      const label = this.respace1(
        addText(this, cx, SLOT_CENTER_Y() + 2 * k, '', {
          fontFamily: FONT_FAMILY,
          fontSize: `${labelSize}px`,
          color: UI.font.onDark,
          align: 'center',
        }).setOrigin(0.5, 0.5),
        () => slotCenterX(i),
      );

      const count = this.respace1(
        addText(this, cx + HOTBAR_SLOT / 2 - countDx, SLOT_CENTER_Y() + countDy, '', {
          fontFamily: FONT_FAMILY,
          fontSize: `${countSize}px`,
          color: UI.font.gold,
        }).setOrigin(1, 0.5),
        () => slotCenterX(i) + HOTBAR_SLOT / 2 - countDx,
      );

      this.slotRects[i] = rect;
      this.slotSwatches[i] = swatch;
      this.slotLabels[i] = label;
      this.slotCounts[i] = count;
      this.slotIcons[i] = icon;
      this.clickables.push(rect);
    }

    // 底部只留一个「菜单」按钮：下一天 / 货郎 / 清档重开 / 说明 / 音量全收进去。
    // 原本这一条是三个按钮横向排开，占了近 300 px —— 而屏幕下缘就是区域下缘，
    // 它直接压住了鸡舍、果园最下一排树和出门要走的路（见 menuLayout.ts 的注释）。
    // 背包与这个按钮**任何区域都常驻**（屋里也要看背包、也要点下一天）
    this.clickables.push(this.createButton(menuButtonX, '菜单', () => this.toggleMenuPanel()));
  }

  /**
   * 工具条（左侧竖排五格）。
   *
   * 「干不同的活用不同的工具」—— 工具不对，系统层会拒绝动作并提示该用哪件。
   * 排列即快捷键顺序（1–5），格子上角标数字；选中格金色描边。
   * 放左侧竖排而不是底部横排：底部横排已被背包（8 格）与三个按钮占满，
   * 再挤一行会破坏指向时间模型定下的格距；左侧 144px 留白正好容纳一列。
   */
  /**
   * 工具条：底部整条的**左段**（2026-10-08 从左侧竖排改成底部横排）。
   *
   * 原来它在左侧竖着排（y 196~412），单独吃掉左半边一大块世界面积 ——
   * 而底部横排的右侧本来就是空的。合进底部之后，左右两侧全让给世界，
   * 工具与背包也一眼能对上（与参考的星露谷一致）。
   *
   * 格尺寸与背包格相同（TOOL_SLOT = HOTBAR_SLOT）：两段并排才像一条，
   * 大小不一会显得是两个不相干的控件拼在一起。
   */
  private createToolBar(): void {
    const icons = makeToolTextures(this);

    // 「工具」两个字标签已删：竖排格子 + 数字角标 + 选中描边本身已经说明它是什么，
    // 那两个字只是画面上的噪声（判据见 data/help.ts「看一次就够的信息进面板」）。
    // 工具组背板：与背包组同规格的一块面板，两段并排才像一整条
    const toolPlate = this.respace1(
      this.add.rectangle(toolCenterX(0) - TOOL_SLOT / 2 - 8, SLOT_CENTER_Y(), TOOL_STRIP_W + 16, TOOL_SLOT + 12, UI.colors.barSoft, 0.9),
      () => toolCenterX(0) - TOOL_SLOT / 2 - 8,
    );
    toolPlate.setStrokeStyle(1, UI.colors.strokeDark, 0.8);
    // 背板随工具条一起显隐：否则进屋藏起格子图标后，会留下一排空背板槽
    this.toolBarObjects.push(toolPlate);

    TOOLS.forEach((tool, i) => {
      const cy = SLOT_CENTER_Y();
      const centerX = (): number => toolCenterX(i);

      const rect = this.respace1(
        this.add.rectangle(centerX(), cy, TOOL_SLOT, TOOL_SLOT, SLOT_BG_IDLE, 0.92),
        centerX,
      );
      rect.setStrokeStyle(1, SLOT_STROKE, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => this.selectTool(tool.id));
      // 悬停预览：未选中的工具悬停时给一圈浅金描边
      rect.on('pointerover', () => {
        if (tool.id !== this.selectedTool) rect.setStrokeStyle(2, SLOT_STROKE_SELECTED, 0.7);
      });
      rect.on('pointerout', () => this.renderToolSelection());

      const icon = this.makeToolIcon(tool.id, centerX(), cy, icons[tool.id]);

      // 快捷键角标：让「按数字键换工具」可被发现，而不是藏在说明书里
      const badge = addText(
        this,
        centerX() + TOOL_SLOT / 2 - 5,
        cy - TOOL_SLOT / 2 + 5,
        String(i + 1),
        {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: UI.font.gold,
        },
      ).setOrigin(0.5, 0.5);

      this.toolRects[i] = rect;
      this.clickables.push(rect);
      this.toolBarObjects.push(rect, icon, badge);
      // 图标与角标也跟着重排：respace 回调里一并改，否则视口一变就错位
      this.respace.push(() => {
        icon.setX(centerX());
        badge.setX(centerX() + TOOL_SLOT / 2 - 5);
        badge.setY(SLOT_CENTER_Y() - TOOL_SLOT / 2 + 5);
      });
    });

    // Q 循环换工具键标：与数字角标同一套字号/金色，放在工具组背板右侧、
    // 与背包组的空隙靠工具一侧；语义属整组工具（循环到下一件），不挂在某一格上。
    // 含义说明仍收在帮助面板（data/help.ts），角标只负责「这个键存在」可被发现。
    const qBadgeX = (): number => toolCenterX(TOOLS.length - 1) + TOOL_SLOT / 2 + 13;
    const qBadge = addText(
      this,
      qBadgeX(),
      SLOT_CENTER_Y(),
      'Q',
      {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.gold,
      },
    ).setOrigin(0.5, 0.5);
    this.toolBarObjects.push(qBadge);
    this.respace.push(() => {
      qBadge.setX(qBadgeX());
      qBadge.setY(SLOT_CENTER_Y());
    });

    this.renderToolSelection();
  }

  /**
   * 工具格里的图标：优先用插画素材（豆包生成的 160px 透明底卡通图），
   * 纹理缺失时回退 `makeToolTextures` 的 22×22 程序化小图。
   *
   * 插画是「画」不是「像素格」，过滤方式要 LINEAR，否则缩到 32px 后描边
   * 会起锯齿；尺寸按源图边长等比缩，不用 setDisplaySize 硬拉。
   */
  private makeToolIcon(tool: ToolId, x: number, y: number, fallbackKey: string): Phaser.GameObjects.Image {
    const asset = TOOL_ICON[tool];
    if (asset && this.textures.exists(asset.key)) {
      this.textures.get(asset.key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      const size = Math.round(TOOL_SLOT * 0.76);
      return this.add.image(x, y, asset.key).setScale(size / TOOL_ICON_SOURCE_SIZE);
    }
    return this.add.image(x, y, fallbackKey).setScale(1.05);
  }

  /**
   * 鱼图鉴面板（v2 N16）：八种鱼出现的条件与自己的收获记录。
   *
   * 打开时就地刷新（P 键或菜单「鱼图鉴」）—— 图鉴数据只增不减，
   * 不需要每帧同步；关闭时广播 journal:closed，FarmScene 恢复地块输入。
   */
  private createFishPanel(): void {
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 430;
    const rowH = 40;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 64;
    const ph = 34 + rowH * FISHES.length;

    addPanelFrame(this, panel, px, py, pw, ph, { headerH: 30 });
    panel.add(
      addText(this, px + 14, py + 7, '鱼图鉴 · 河边八种', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      }),
    );
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleFishPanel(false));

    const seasonName = (id: string): string => SEASONS.find((s) => s.id === id)?.name ?? id;

    FISHES.forEach((fish, i) => {
      const ry = py + 36 + i * rowH;
      panel.add(
        this.add.rectangle(px + 10, ry - 6, pw - 20, 1, UI.colors.paperLine, 0.7).setOrigin(0, 0),
      );
      const color = `#${RARITY_COLOR[fish.rarity].toString(16).padStart(6, '0')}`;
      panel.add(
        addText(this, px + 14, ry, fish.name, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          color,
        }),
      );
      panel.add(
        addText(this, px + 14, ry + 18, fishConditionText(fish, seasonName), {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: UI.font.dim,
        }),
      );
      const state = addText(this, px + pw - 16, ry + 4, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: UI.font.dim,
      }).setOrigin(1, 0);
      panel.add(state);
      this.fishRows.push({ state });
    });

    this.fishPanel = panel;
    this.renderFishPanel();
  }

  /** 传值则显式开关（叉号用），不传则取反 */
  toggleFishPanel(open?: boolean): void {
    if (!this.fishPanel) return;
    const next = open ?? !this.fishPanel.visible;
    if (next === this.fishPanel.visible) return;
    if (next) {
      panelIn(this, this.fishPanel);
      this.renderFishPanel();
    } else {
      this.fishPanel.setVisible(false);
    }
    bus.emit(next ? 'journal:opened' : 'journal:closed', {});
  }

  /** 按当前图鉴数据刷新每行的发现状态与最佳尺寸 */
  private renderFishPanel(): void {
    FISHES.forEach((fish, i) => {
      const row = this.fishRows[i];
      if (!row) return;
      const found = fishJournal.has(fish.id);
      const size = fishJournal.sizeOf(fish.id);
      row.state.setText(found ? `已发现 · 最佳 ${size ?? '—'} cm` : '未发现');
      row.state.setColor(found ? '#4f7f8d' : UI.font.dim);
    });
  }

  // ---- 图鉴与成就面板（A7 界面接入）----

  private createCollectionPanel(): void {
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 460;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 52;
    const headerH = 30;
    const tabH = 28;
    const rowH = 28;
    const maxRows = 15;
    const ph = headerH + tabH + 10 + rowH * maxRows + 10;

    addPanelFrame(this, panel, px, py, pw, ph, { headerH });
    panel.add(
      addText(this, px + 14, py + 7, '图鉴 · 成就', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      }),
    );
    this.closeButtonOwner = 'collection';
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleCollectionPanel(false));

    // 标签行：四个收集分组 + 成就页，横排五个小按钮
    const tw = (pw - 28 - 4 * 6) / 5;
    const tabY = py + headerH + 6;
    COLLECTION_TABS.forEach((tab) => {
      const i = COLLECTION_TABS.indexOf(tab);
      const tx = px + 14 + i * (tw + 6);
      const rect = this.add.rectangle(tx + tw / 2, tabY + tabH / 2, tw, tabH - 6, UI.colors.panelSoft, 0.96);
      rect.setStrokeStyle(1, UI.colors.paperLine, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => this.switchCollectionTab(tab.key));
      const label = addText(this, tx + tw / 2, tabY + tabH / 2, tab.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.text,
      }).setOrigin(0.5, 0.5);
      panel.add(rect);
      panel.add(label);
      this.collectionTabs.push({ rect, label, key: tab.key });
    });

    this.collectionHeader = addText(this, px + 14, py + headerH + tabH + 4, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.goldInk,
    });
    panel.add(this.collectionHeader);

    this.collectionPanel = panel;
    this.renderCollectionPanel();
  }

  /** 切换标签页并就地重绘列表 */
  private switchCollectionTab(key: CollectionTab): void {
    if (key === this.collectionTab) return;
    this.collectionTab = key;
    this.renderCollectionPanel();
  }

  /** 按当前标签刷新标签高亮与列表行 */
  private renderCollectionPanel(): void {
    if (!this.collectionPanel) return;
    const panel = this.collectionPanel;

    // 清掉上一页的列表行（标签按钮常驻，不销毁）
    for (const row of this.collectionRows) {
      panel.remove(row.name, true);
      panel.remove(row.state, true);
    }
    this.collectionRows = [];
    this.refreshCollectionTabs();

    const pw = 460;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 52;
    const headerH = 30;
    const tabH = 28;
    const rowH = 28;
    const listY = py + headerH + tabH + 22;

    if (this.collectionTab === 'achievements') {
      const achs = collection.achievements();
      const doneCount = achs.filter((a) => a.done).length;
      this.collectionHeader?.setText(`成就 ${doneCount}/${achs.length}`);
      achs.forEach((ach, i) => {
        const ry = listY + i * rowH;
        const name = addText(this, px + 14, ry, ach.label, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.text,
        });
        const state = addText(this, px + pw - 16, ry, ach.done ? '已达成' : '未达成', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: ach.done ? UI.font.goldInk : UI.font.dim,
        }).setOrigin(1, 0);
        panel.add(name);
        panel.add(state);
        this.collectionRows.push({ name, state });
      });
      return;
    }

    const group = this.collectionTab;
    const ids = collectionTotalOf(group);
    const prog = collection.progress()[group];
    const collected = new Set(collection.collectedIds);
    this.collectionHeader?.setText(`${COLLECTION_GROUP_LABEL[group]} ${prog.collected}/${prog.total}`);
    ids.forEach((id, i) => {
      const ry = listY + i * rowH;
      const meta = ITEM_BY_ID.get(id);
      const name = addText(this, px + 14, ry, meta?.name ?? id, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.text,
      });
      const got = collected.has(id);
      const state = addText(this, px + pw - 16, ry, got ? '已收录' : '未收录', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: got ? '#4f7f8d' : UI.font.dim,
      }).setOrigin(1, 0);
      panel.add(name);
      panel.add(state);
      this.collectionRows.push({ name, state });
    });
  }

  /** 刷新标签按钮的选中/未选中外观 */
  private refreshCollectionTabs(): void {
    for (const t of this.collectionTabs) {
      const active = t.key === this.collectionTab;
      t.rect.setFillStyle(active ? UI.colors.panelMuted : UI.colors.panelSoft, active ? 1 : 0.96);
      t.rect.setStrokeStyle(active ? 2 : 1, active ? UI.colors.strokeGold : UI.colors.paperLine, 0.9);
      t.label.setColor(active ? UI.font.goldInk : UI.font.text);
      t.label.setFontStyle(active ? 'bold' : 'normal');
    }
  }

  /** 传值则显式开关（叉号用），不传则取反 */
  toggleCollectionPanel(open?: boolean): void {
    if (!this.collectionPanel) return;
    const next = open ?? !this.collectionPanel.visible;
    if (next === this.collectionPanel.visible) return;
    if (next) {
      this.renderCollectionPanel();
      panelIn(this, this.collectionPanel);
    } else {
      this.collectionPanel.setVisible(false);
    }
    bus.emit(next ? 'journal:opened' : 'journal:closed', {});
  }

  // ---- 技能等级面板（B5 界面接入）：四条技能线等级 + 经验进度，纯展示无奖励 ----

  private createSkillPanel(): void {
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 430;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 64;
    const headerH = 30;
    const rowH = 58;
    const rows = skill.progress();
    const ph = headerH + 10 + rowH * rows.length;

    addPanelFrame(this, panel, px, py, pw, ph, { headerH });
    panel.add(
      addText(this, px + 14, py + 7, '技能 · 成长', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      }),
    );
    this.closeButtonOwner = 'skill';
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleSkillPanel(false));

    this.skillPanel = panel;
    this.renderSkillPanel();
  }

  /** 按当前技能进度重绘每行的等级、进度条与备注 */
  private renderSkillPanel(): void {
    if (!this.skillPanel) return;
    const panel = this.skillPanel;

    for (const row of this.skillRows) {
      panel.remove(row.name, true);
      panel.remove(row.level, true);
      panel.remove(row.bar, true);
      panel.remove(row.fill, true);
      panel.remove(row.note, true);
    }
    this.skillRows = [];

    const pw = 430;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 64;
    const headerH = 30;
    const rowH = 58;
    const barW = pw - 28;
    const listY = py + headerH + 10;

    skill.progress().forEach((entry, i) => {
      const ry = listY + i * rowH;
      const name = addText(this, px + 14, ry, entry.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      });
      const level = addText(this, px + pw - 16, ry, `Lv. ${entry.level + 1}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.goldInk,
      }).setOrigin(1, 0);

      const bar = this.add
        .rectangle(px + 14, ry + 24, barW, 10, UI.colors.progressBg, 1)
        .setOrigin(0, 0);
      const currentFloor = LEVEL_THRESHOLDS[entry.level] ?? 0;
      const nextFloor = LEVEL_THRESHOLDS[entry.level + 1] ?? currentFloor;
      const span = Math.max(1, nextFloor - currentFloor);
      const pct = entry.maxed
        ? 1
        : Math.max(0, Math.min(1, (entry.xp - currentFloor) / span));
      const fill = this.add
        .rectangle(px + 14, ry + 24, barW * pct, 10, UI.colors.progress, 1)
        .setOrigin(0, 0);

      const noteText = entry.maxed
        ? '已满级'
        : `经验 ${entry.xp} · 再获 ${entry.toNext} 点升级`;
      const note = addText(this, px + 14, ry + 38, noteText, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      });

      panel.add([name, level, bar, fill, note]);
      this.skillRows.push({ name, level, bar, fill, note });
    });
  }

  /** 传值则显式开关（叉号用），不传则取反；复用 journal 只读面板闸门 */
  toggleSkillPanel(open?: boolean): void {
    if (!this.skillPanel) return;
    const next = open ?? !this.skillPanel.visible;
    if (next === this.skillPanel.visible) return;
    if (next) {
      this.renderSkillPanel();
      panelIn(this, this.skillPanel);
    } else {
      this.skillPanel.setVisible(false);
    }
    bus.emit(next ? 'journal:opened' : 'journal:closed', {});
  }

  // -------------------------------------------------------------------------
  // 村道告示板（A5 界面接入）
  // 只读展示最近 6 条委托；已交付 / 已过期整行置灰。
  // 交差入口刻意不放在这里：玩家备齐物品后，要找发布委托的邻居交谈。
  // -------------------------------------------------------------------------

  private createQuestPanel(): void {
    const pw = 520;
    const ph = 482;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 56;
    const headerH = 30;
    const panel = this.add.container(0, 0).setVisible(false).setDepth(60);
    this.questPanel = panel;
    this.anchor(panel, 'center');
    addPanelFrame(this, panel, px, py, pw, ph, { headerH });
    panel.add(
      addText(this, px + 14, py + 7, '村道告示板', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.goldInk,
      }),
    );
    this.closeButtonOwner = 'quest';
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleQuestPanel(false));
    panel.add(
      addText(this, px + 14, py + headerH + 9, '只读 · 备齐物品后，到发布委托的邻居跟前交谈交付', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      }),
    );
    panel.add(
      addText(this, px + 14, py + ph - 25, '已完成与已过期保留最近记录，统一灰色置灰', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      }),
    );
  }

  private refreshQuestPanelIfOpen(): void {
    if (this.questPanel?.visible) this.renderQuestPanel();
  }

  private renderQuestPanel(): void {
    const panel = this.questPanel;
    if (!panel) return;
    for (const row of this.questRows) {
      panel.remove(row.title, true);
      panel.remove(row.brief, true);
      panel.remove(row.meta, true);
      panel.remove(row.state, true);
      panel.remove(row.bg, true);
    }
    this.questRows = [];

    const pw = 520;
    const rowH = 64;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 56;
    const entries = quest.board().slice(0, 6);
    entries.forEach((entry, i) => {
      const npc = NPCS.find((n) => n.id === entry.template.npcId);
      const item = ITEM_BY_ID.get(entry.template.itemId);
      const status = entry.expired ? '已过期' : entry.done ? '已交付' : '待交付';
      const muted = status !== '待交付';
      const color = muted ? UI.font.disabled : UI.font.text;
      const y = py + 74 + i * rowH;
      const bg = this.add
        .rectangle(px + 12, y, pw - 24, rowH - 6, muted ? UI.colors.panelMuted : UI.colors.panelSoft, muted ? 0.58 : 0.92)
        .setOrigin(0, 0);
      bg.setStrokeStyle(1, muted ? UI.colors.panelMuted : UI.colors.paperLine, 0.8);
      const title = addText(this, px + 22, y + 7, `第 ${entry.day} 日 · ${npc?.name ?? '邻居'}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        fontStyle: 'bold',
        color,
      });
      const brief = addText(this, px + 22, y + 25, entry.template.brief, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color,
        wordWrap: { width: pw - 142, useAdvancedWrap: true },
        lineSpacing: 1,
      });
      const have = inventory.countOf(entry.template.itemId);
      const progress = status === '待交付' ? ` · 持有 ${have}/${entry.template.qty}` : '';
      const meta = addText(
        this,
        px + 22,
        y + 43,
        `${item?.name ?? entry.template.itemId} ×${entry.template.qty}${progress} · 报酬 ${entry.template.rewardMoney} 文`,
        { fontFamily: FONT_FAMILY, fontSize: '10px', color: muted ? UI.font.disabled : UI.font.dim },
      );
      const state = addText(this, px + pw - 28, y + 20, status, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        fontStyle: 'bold',
        color,
      }).setOrigin(1, 0);
      panel.add([bg, title, brief, meta, state]);
      this.questRows.push({ day: entry.day, status, muted, bg, title, brief, meta, state });
    });
  }

  private toggleQuestPanel(open?: boolean): void {
    const panel = this.questPanel;
    if (!panel) return;
    const next = open ?? !panel.visible;
    if (next === panel.visible) return;
    if (next) {
      this.renderQuestPanel();
      panelIn(this, panel);
      bus.emit('journal:opened', {});
    } else {
      panel.setVisible(false);
      bus.emit('journal:closed', {});
    }
  }

  // -------------------------------------------------------------------------
  // 门口出货箱（A6 界面接入）
  // 左列箱内待结算、右列背包可入箱（两列排布，覆盖木箱扩容后的 16 格）。
  // 入箱只是暂存，换日由 DeliverySystem 统一按牌价结算，不在面板里当场给钱。
  // -------------------------------------------------------------------------

  private createDeliveryPanel(): void {
    const pw = 620;
    const ph = 470;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 56;
    const headerH = 30;
    const panel = this.add.container(0, 0).setVisible(false).setDepth(60);
    this.deliveryPanel = panel;
    this.anchor(panel, 'center');
    addPanelFrame(this, panel, px, py, pw, ph, { headerH });
    panel.add(
      addText(this, px + 14, py + 7, '门口出货箱', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.goldInk,
      }),
    );
    this.closeButtonOwner = 'delivery';
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleDeliveryPanel(false));

    panel.add(
      addText(this, px + 18, py + 68, '箱内待结算', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        fontStyle: 'bold',
        color: UI.font.text,
      }),
    );
    panel.add(
      addText(this, px + 320, py + 68, '背包可放入（点一行放 1 份）', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        fontStyle: 'bold',
        color: UI.font.text,
      }),
    );
    panel.add(
      this.add
        .rectangle(px + 306, py + 70, 1, ph - 136, UI.colors.paperLine, 0.9)
        .setOrigin(0, 0),
    );
    this.deliveryPreview = addText(this, px + 18, py + ph - 52, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      fontStyle: 'bold',
      color: UI.font.goldInk,
    });
    panel.add(this.deliveryPreview);
    panel.add(
      addText(this, px + 320, py + ph - 52, '入箱后不当场入账 · 换日按牌价自动结算', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      }),
    );
  }

  private refreshDeliveryPanelIfOpen(): void {
    if (this.deliveryPanel?.visible) this.renderDeliveryPanel();
  }

  private renderDeliveryPanel(): void {
    const panel = this.deliveryPanel;
    if (!panel) return;
    for (const row of this.deliveryRows) {
      for (const obj of row.objects) panel.remove(obj, true);
    }
    this.deliveryRows = [];

    const pw = 620;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 56;
    const rowH = 30;
    const listY = py + 92;
    const colW = 134;
    const boxXs = [px + 18, px + 158];
    const bagXs = [px + 320, px + 460];

    const drawRow = (
      kind: 'box' | 'bag',
      itemId: string,
      qty: number,
      index: number,
      x: number,
      y: number,
    ): void => {
      const item = ITEM_BY_ID.get(itemId);
      const name = item?.name ?? itemId;
      const objects: Phaser.GameObjects.GameObject[] = [];
      const bg = this.add
        .rectangle(x, y, colW, rowH - 4, kind === 'bag' ? UI.colors.panelSoft : UI.colors.panelMuted, kind === 'bag' ? 0.92 : 0.7)
        .setOrigin(0, 0);
      bg.setStrokeStyle(1, kind === 'bag' ? UI.colors.paperLine : UI.colors.panelMuted, 0.85);
      objects.push(bg);

      const nameColor =
        kind === 'bag' ? (qualityTextColor(itemId) ?? UI.font.text) : UI.font.dim;
      const left = addText(this, x + 8, y + 7, `${name} ×${qty}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: nameColor,
      });
      objects.push(left);
      if (kind === 'box') {
        const total = (item?.price ?? 0) * qty;
        const right = addText(this, x + colW - 7, y + 7, `${total} 文`, {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: UI.font.goldInk,
        }).setOrigin(1, 0);
        objects.push(right);
      }

      let hit: Phaser.GameObjects.Rectangle | undefined;
      if (kind === 'bag') {
        hit = bg;
        hit.setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => bg.setFillStyle(UI.colors.panel, 1));
        hit.on('pointerout', () => bg.setFillStyle(UI.colors.panelSoft, 0.92));
        hit.on('pointerdown', () => {
          const r = delivery.deposit(itemId, 1);
          if (!r.ok) {
            bus.emit('ui:message', { text: r.reason ?? '放不进出货箱', kind: 'warn' });
            return;
          }
          bus.emit('ui:message', { text: `放进出货箱：${name} ×1（换日结算）`, kind: 'success' });
          this.renderDeliveryPanel();
        });
      }

      panel.add(objects);
      this.deliveryRows.push({ kind, itemId, qty, objects, hit });
      void index;
    };

    const boxEntries = delivery.entries().slice(0, 16);
    boxEntries.forEach((entry, i) => {
      drawRow('box', entry.itemId, entry.qty, i, boxXs[Math.floor(i / 8)], listY + (i % 8) * rowH);
    });
    if (boxEntries.length === 0) {
      const empty = addText(this, boxXs[0] + 8, listY + 8, '箱子空着 —— 从右边背包放点收成进来', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      });
      panel.add(empty);
      this.deliveryRows.push({ kind: 'box', itemId: '', qty: 0, objects: [empty] });
    }

    const bagEntries = inventory.entries().filter((e) => {
      const kind = ITEM_BY_ID.get(e.itemId)?.kind;
      return kind === 'produce' || kind === 'material';
    });
    bagEntries.slice(0, 16).forEach((entry, i) => {
      drawRow('bag', entry.itemId, entry.count, i, bagXs[Math.floor(i / 8)], listY + (i % 8) * rowH);
    });
    if (bagEntries.length === 0) {
      const empty = addText(this, bagXs[0] + 8, listY + 8, '背包里没有可入箱的收成或物资', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      });
      panel.add(empty);
      this.deliveryRows.push({ kind: 'bag', itemId: '', qty: 0, objects: [empty] });
    }

    this.deliveryPreview?.setText(`隔夜预计入账：+${delivery.pendingTotal()} 文（${delivery.pendingCount()} 份）`);
  }

  private toggleDeliveryPanel(open?: boolean): void {
    const panel = this.deliveryPanel;
    if (!panel) return;
    const next = open ?? !panel.visible;
    if (next === panel.visible) return;
    if (next) {
      this.renderDeliveryPanel();
      panelIn(this, panel);
      bus.emit('journal:opened', {});
    } else {
      panel.setVisible(false);
      bus.emit('journal:closed', {});
    }
  }

  // ---- 牲畜信息面板（B3 阶段 2）----

  /**
   * 右键牲口弹出的信息面板：展示心情档位、今日饲喂状态与可收产物，
   * 底部两个按钮分别收产物、整只出栏售卖。面板是模态浮层，打开时广播
   * `animal:panel:opened`，FarmScene 收到后冻结下层输入。
   */
  private createAnimalPanel(): void {
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 300;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 80;
    const ph = 150;

    addPanelFrame(this, panel, px, py, pw, ph, { headerH: 28 });
    panel.add(
      addText(this, px + 14, py + 7, '牲口 · 生长情况', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      }),
    );
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleAnimalPanel(false));

    this.animalTitle = addText(this, px + 14, py + 34, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.goldInk,
    });
    panel.add(this.animalTitle);

    this.animalMoodText = addText(this, px + 14, py + 56, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.dim,
    });
    panel.add(this.animalMoodText);

    this.animalStatusText = addText(this, px + 14, py + 78, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.dim,
    });
    panel.add(this.animalStatusText);

    this.animalProductText = addText(this, px + 14, py + 96, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.dim,
    });
    panel.add(this.animalProductText);

    const bw = 120;
    const bh = 24;
    const by = py + 124;

    // 收取产物：有配额才亮
    const collectBtn = this.add.rectangle(px + 14 + bw / 2, by, bw, bh, SLOT_BG_EMPTY, 0.95);
    collectBtn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    collectBtn.setInteractive({ useHandCursor: true });
    collectBtn.on('pointerdown', () => this.doCollectAnimal());
    panel.add(collectBtn);
    const collectLabel = addText(this, px + 14 + bw / 2, by, '收取产物', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.onDarkDim,
    }).setOrigin(0.5, 0.5);
    panel.add(collectLabel);
    this.animalCollectBtn = collectBtn;
    this.animalCollectLabel = collectLabel;

    // 整只售卖：售价取物种档案 sellPrice
    const sellBtn = this.add.rectangle(px + pw - 14 - bw / 2, by, bw, bh, SLOT_BG_EMPTY, 0.95);
    sellBtn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    sellBtn.setInteractive({ useHandCursor: true });
    sellBtn.on('pointerdown', () => this.doSellAnimal());
    panel.add(sellBtn);
    const sellLabel = addText(this, px + pw - 14 - bw / 2, by, '售卖', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.onDarkDim,
    }).setOrigin(0.5, 0.5);
    panel.add(sellLabel);
    this.animalSellLabel = sellLabel;

    this.animalPanel = panel;
  }

  /** 右键场景牲口 → 定位并打开对应面板；查无此畜（已售出）给提示 */
  private openAnimalPanel(animalId: string): void {
    const snap = animal.byId(animalId);
    if (!snap) {
      this.showMessage('这只牲口不在栏里了', 'warn');
      return;
    }
    this.animalPanelId = animalId;
    if (!this.animalPanel) return;
    this.renderAnimalPanel();
    panelIn(this, this.animalPanel);
    this.animalPanel.setDepth(PANEL_DEPTH);
    bus.emit('animal:panel:opened', { animalId });
  }

  /** 传值则显式开关（叉号用），不传则取反 */
  toggleAnimalPanel(open?: boolean): void {
    if (!this.animalPanel) return;
    const next = open ?? !this.animalPanel.visible;
    if (next === this.animalPanel.visible) return;
    if (next) {
      this.renderAnimalPanel();
      panelIn(this, this.animalPanel);
    } else {
      this.animalPanel.setVisible(false);
      this.animalPanelId = null;
    }
    bus.emit(next ? 'animal:panel:opened' : 'animal:panel:closed', {});
  }

  /** 关闭面板（售出 / 切换时空等路径调用）；已关则幂等返回 */
  private closeAnimalPanel(): void {
    if (!this.animalPanel || !this.animalPanel.visible) return;
    this.animalPanel.setVisible(false);
    this.animalPanelId = null;
    bus.emit('animal:panel:closed', {});
  }

  /** 面板正开着时按最新数据刷新；没开则不动 */
  private refreshAnimalPanelIfOpen(): void {
    if (this.animalPanel?.visible) this.renderAnimalPanel();
  }

  /** 按当前牲口快照刷新标题、心情、饲喂状态、产物与两个按钮可用态 */
  private renderAnimalPanel(): void {
    if (!this.animalPanel) return;
    const snap = this.animalPanelId ? animal.byId(this.animalPanelId) : null;
    if (!snap) {
      this.closeAnimalPanel();
      return;
    }

    const def = speciesDef(snap.species);
    const tier = moodTier(snap.mood);
    const seq = snap.id.split('-')[1] ?? '';
    const productName = ITEM_BY_ID.get(snap.productItemId)?.name ?? '产物';

    this.animalTitle?.setText(`${def.label}${seq ? ` · ${seq} 号` : ''}`);
    this.animalMoodText?.setText(`心情：${tier.label}（${snap.mood}/5）· ${tier.desc}`);
    this.animalStatusText?.setText(snap.fedToday ? '今日已喂' : '今日未喂');
    this.animalProductText?.setText(snap.yield > 0 ? `可收：${productName} ×${snap.yield}` : '今日暂无可收产物');

    const canCollect = snap.yield > 0;
    this.animalCollectBtn?.setFillStyle(canCollect ? UI.colors.good : SLOT_BG_EMPTY, canCollect ? 1 : 0.6);
    this.animalCollectBtn?.setStrokeStyle(1, canCollect ? UI.colors.strokeGold : SLOT_STROKE, canCollect ? 1 : 0.6);
    this.animalCollectLabel?.setColor(canCollect ? UI.font.onDark : UI.font.onDarkDim);

    this.animalSellLabel?.setText(`售卖 · ${def.sellPrice} 文`);
  }

  /** 收走当前牲口当日产物并入包；失败保留配额并提示原因 */
  private doCollectAnimal(): void {
    if (!this.animalPanelId) return;
    const r = collectAnimalProduct(this.animalPanelId);
    if (r.ok) {
      const item = ITEM_BY_ID.get(r.itemId);
      this.showMessage(`收了 ${item?.name ?? '产物'} ×${r.qty}`, 'success');
      this.renderHotbar();
    } else {
      this.showMessage(r.reason, 'warn');
    }
    this.renderAnimalPanel();
  }

  /** 整只出栏售卖；成功后面板关闭（立绘由场景层 animal:sold 事件移除） */
  private doSellAnimal(): void {
    if (!this.animalPanelId) return;
    const r = sellAnimal(this.animalPanelId);
    if (r.ok) {
      this.showMessage(`卖掉 ${r.label}，得 ${r.sellPrice} 文`, 'success');
      this.closeAnimalPanel();
    } else {
      this.showMessage(r.reason, 'warn');
    }
  }

  // ---- 棚舍管理面板（阶段 3）：棚牌打开，添购牲口 / 扩舍 ----

  /**
   * 棚舍管理面板：按物种展示现有只数 / 棚容量，两个按钮分别添购一只、扩舍一档。
   * 与牲口信息面板同属模态浮层；购买 / 扩舍的校验与扣款在编排层完成。
   */
  private createBarnPanel(): void {
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 300;
    const px = (VIEW_WIDTH - pw) / 2;
    const py = 110;
    const ph = 176;

    addPanelFrame(this, panel, px, py, pw, ph, { headerH: 28 });
    panel.add(
      addText(this, px + 14, py + 7, '棚舍管理', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.text,
      }),
    );
    this.addCloseX(panel, px + pw - 16, py + 15, () => this.toggleBarnPanel(false));

    this.barnTitle = addText(this, px + 14, py + 36, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.goldInk,
    });
    panel.add(this.barnTitle);

    this.barnCountText = addText(this, px + 14, py + 60, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.dim,
    });
    panel.add(this.barnCountText);

    const bw = 120;
    const bh = 26;
    const buyY = py + 96;
    const expandY = py + 132;

    const buyBtn = this.add.rectangle(px + 14 + bw / 2, buyY, bw, bh, SLOT_BG_EMPTY, 0.95);
    buyBtn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    buyBtn.setInteractive({ useHandCursor: true });
    buyBtn.on('pointerdown', () => this.doBuyBarn());
    panel.add(buyBtn);
    this.barnBuyLabel = addText(this, px + 14 + bw / 2, buyY, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.onDarkDim,
    }).setOrigin(0.5, 0.5);
    panel.add(this.barnBuyLabel);
    this.barnBuyBtn = buyBtn;

    const expandBtn = this.add.rectangle(px + pw - 14 - bw / 2, expandY, bw, bh, SLOT_BG_EMPTY, 0.95);
    expandBtn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    expandBtn.setInteractive({ useHandCursor: true });
    expandBtn.on('pointerdown', () => this.doExpandBarn());
    panel.add(expandBtn);
    this.barnExpandLabel = addText(this, px + pw - 14 - bw / 2, expandY, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.onDarkDim,
    }).setOrigin(0.5, 0.5);
    panel.add(this.barnExpandLabel);
    this.barnExpandBtn = expandBtn;

    this.barnPanel = panel;
  }

  /** 棚牌热区 → 打开对应物种的管理面板 */
  private openBarnPanel(species: SpeciesId): void {
    this.barnSpecies = species;
    if (!this.barnPanel) return;
    this.renderBarnPanel();
    panelIn(this, this.barnPanel);
    this.barnPanel.setDepth(PANEL_DEPTH);
  }

  toggleBarnPanel(open?: boolean): void {
    if (!this.barnPanel) return;
    const next = open ?? !this.barnPanel.visible;
    if (next === this.barnPanel.visible) return;
    if (next) {
      this.renderBarnPanel();
      panelIn(this, this.barnPanel);
    } else {
      this.barnPanel.setVisible(false);
      this.barnSpecies = null;
    }
  }

  private closeBarnPanel(): void {
    if (!this.barnPanel || !this.barnPanel.visible) return;
    this.barnPanel.setVisible(false);
    this.barnSpecies = null;
  }

  /** 面板正开着时按最新数据刷新；没开则不动 */
  private refreshBarnPanelIfOpen(): void {
    if (this.barnPanel?.visible) this.renderBarnPanel();
  }

  /** 按当前物种刷新标题、容量与两个按钮可用态 */
  private renderBarnPanel(): void {
    if (!this.barnPanel || !this.barnSpecies) return;
    const def = speciesDef(this.barnSpecies);
    const count = animal.countOf(this.barnSpecies);
    const capacity = animal.capacityOf(this.barnSpecies);
    const canBuy = count < capacity;
    const canExpand = animal.canExpand(this.barnSpecies);

    this.barnTitle?.setText(`${def.label}棚`);
    this.barnCountText?.setText(`在栏 ${count} / ${capacity} 只（封顶 ${def.maxCapacity}）`);

    this.barnBuyLabel?.setText(canBuy ? `添购 · ${def.buyPrice} 文` : '棚已满');
    this.barnBuyBtn?.setFillStyle(canBuy ? UI.colors.good : SLOT_BG_EMPTY, canBuy ? 1 : 0.6);
    this.barnBuyBtn?.setStrokeStyle(1, canBuy ? UI.colors.strokeGold : SLOT_STROKE, canBuy ? 1 : 0.6);
    this.barnBuyLabel?.setColor(canBuy ? UI.font.onDark : UI.font.onDarkDim);

    this.barnExpandLabel?.setText(canExpand ? `扩舍 · ${def.expandCost} 文` : '已到封顶');
    this.barnExpandBtn?.setFillStyle(canExpand ? UI.colors.terracotta : SLOT_BG_EMPTY, canExpand ? 1 : 0.6);
    this.barnExpandBtn?.setStrokeStyle(1, canExpand ? UI.colors.strokeGold : SLOT_STROKE, canExpand ? 1 : 0.6);
    this.barnExpandLabel?.setColor(canExpand ? UI.font.onDark : UI.font.onDarkDim);
  }

  /** 添购一只当前物种；成功后刷新面板与热栏，立绘由场景层 animal:bought 补画 */
  private doBuyBarn(): void {
    if (!this.barnSpecies) return;
    const r = buyAnimal(this.barnSpecies);
    if (r.ok) {
      this.showMessage(`添了一只${r.label}，花了 ${r.buyPrice} 文`, 'success');
      this.renderHotbar();
    } else {
      this.showMessage(r.reason, 'warn');
    }
    this.renderBarnPanel();
  }

  /** 扩舍一档；成功后刷新面板 */
  private doExpandBarn(): void {
    if (!this.barnSpecies) return;
    const r = expandBarn(this.barnSpecies);
    if (r.ok) {
      this.showMessage(`${r.label}棚扩到 ${r.capacity} 只容量，花了 ${r.expandCost} 文`, 'success');
    } else {
      this.showMessage(r.reason, 'warn');
    }
    this.renderBarnPanel();
  }

  /**
   * 制造面板（需求 13）：顶栏「制造」按钮（或按 C）打开。
   *
   * 每一行显示配方的材料需求与当前库存，材料够了按钮才亮 —— 玩家一眼知道
   * 「还差什么」，而不是点了才被告知。材料本身来自清理杂物（见 farmSystem）。
   */
  private createCraftPanel(): void {
    // 顶栏不再放「制造」按钮（顶栏精简：只留季节与钱）。
    // 入口移到菜单里的「制造 C」一行；C 键仍然直接开合。

    // 面板横向居中（原早期贴右锚点残留，顶栏精简后入口已挪进菜单，不再跟右侧按钮走）
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const pw = 330;
    const px = (VIEW_WIDTH - pw) / 2;

    // 13 条配方；行高回到可读的 40，内容超高时收进内容层做内部滚动（同说明面板机制，
    // 见 craftContent / setCraftScroll），面板本体钳进一屏、不压顶栏与工具栏。
    const headH = 24;
    const bottomPad = 12;
    const panelTop = HUD_BAR_HEIGHT + 8;
    const panelBottomLimit = HOTBAR_Y - 8;
    const maxPanelH = panelBottomLimit - panelTop;
    const contentViewH = Math.max(140, maxPanelH - headH - bottomPad);
    const rowH = 40;
    const COST_COL_W = 118;

    // 内容层先挂上来，条目按局部坐标排布；内容总高 = 行高 × 配方数。
    const content = this.add.container(0, 0);
    panel.add(content);

    RECIPES.forEach((recipe, i) => {
      const ry = i * rowH;
      content.add(addText(this, 12, ry, recipe.name, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.goldInk,
      }));
      content.add(addText(this, 12, ry + 14, recipe.desc, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: UI.font.dim,
      }));

      // 材料按固定列宽摆放：每列内材料名左对齐、拥有/需求右对齐，两列数量上下对齐
      const costCells = recipe.cost.map((_c, ci) => {
        const colX = 12 + ci * COST_COL_W;
        const name = addText(this, colX, ry + 27, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: UI.font.dim,
        });
        const qty = addText(this, colX + COST_COL_W - 4, ry + 27, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: UI.font.dim,
        }).setOrigin(1, 0);
        content.add(name);
        content.add(qty);
        return { name, qty };
      });

      const bw = 62;
      const bx = pw - bw / 2 - 10;
      const by = ry + 9;
      const button = this.add.rectangle(bx, by, bw, 22, SLOT_BG_EMPTY, 0.95);
      button.setStrokeStyle(1, SLOT_STROKE, 0.9);
      button.setInteractive({ useHandCursor: true });
      button.on('pointerdown', () => this.doCraft(recipe.id));
      content.add(button);

      const buttonLabel = addText(this, bx, by, '制造', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.onDarkDim,
      }).setOrigin(0.5, 0.5);
      content.add(buttonLabel);

      this.craftRows.push({ id: recipe.id, cost: costCells, button, buttonLabel });
    });

    const contentH = rowH * RECIPES.length;
    const panelH = Math.min(headH + contentH + bottomPad, maxPanelH);
    // 纵向居中后再夹进安全区：上不压顶栏、下不压工具栏（居中算偏下时上收）
    const py = Math.min(panelBottomLimit - panelH, Math.max(panelTop, (viewportHeight() - panelH) / 2));
    const scrollable = contentH > contentViewH;
    const contentX = px + 12;
    const contentY = py + headH;
    content.setPosition(contentX, contentY);

    // 层级：底板要画在内容层之下。先把内容层摘离，画完底板再追加回来，
    // 否则不透明底板会把整层条目盖住（Phaser 按加入顺序叠放）。
    panel.remove(content, false);
    addPanelFrame(this, panel, px, py, pw, panelH, { headerH: headH });
    panel.add(content);

    panel.add(addText(this, px + 12, py + 6, '制造 · 杂物材料与农产品加工', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.text,
    }));
    this.closeButtonOwner = 'craft';
    this.addCloseX(panel, px + pw - 14, py + 12, () => this.toggleCraftPanel(false));

    // 裁剪同说明面板：不用几何遮罩（挂在平移容器内裁剪坐标不稳），改为滚动时按
    // 可视区逐对象显隐，见 applyCraftVisibility。
    const maskH = Math.min(contentViewH, contentH);

    this.craftPanel = panel;
    this.craftContent = content;
    this.craftContentH = contentH;
    this.craftContentViewH = contentViewH;
    this.craftContentStartY = contentY;
    this.craftScroll = 0;

    // 滚条：仅内容超高时出现
    if (scrollable) {
      const barW = 6;
      const barH = Math.max(26, Math.round(contentViewH * (contentViewH / contentH)));
      const bar = this.add
        .rectangle(px + pw - 12, py + headH, barW, barH, UI.colors.stroke, 0.6)
        .setOrigin(0, 0);
      panel.add(bar);
      this.craftScrollBar = bar;
    } else {
      this.craftScrollBar = undefined;
    }

    // 透明拖拽热区，覆盖内容可视区；按住上下拖动即可翻页
    const hit = this.add
      .rectangle(contentX, contentY, pw - 16, maskH, 0xffffff, 0.001)
      .setOrigin(0, 0);
    panel.add(hit);
    // 热区必须压在 content（配方行 + 制造按钮）之下：它是 panel 最后加入的子级，
    // 留在最上层会被 Phaser 顶层优先命中，把按钮的 pointerdown 一并截走，表现为
    // 面板能打开、配方按钮却点不动（2026-11-29 真机复现：真实点击鱼饵 0→0，
    // 绕过层级 emit 则 0→3，回调链路本身正常）。
    panel.moveBelow<Phaser.GameObjects.GameObject>(hit, content);
    hit.setInteractive({ useHandCursor: true, draggable: true });
    this.input.setDraggable(hit);
    hit.on('dragstart', () => {
      this.craftScrollDragStart = { y: this.input.activePointer.y, scroll: this.craftScroll };
    });
    hit.on('drag', (_pointer: Phaser.Input.Pointer, _dx: number, dragY: number) => {
      if (!this.craftScrollDragStart) return;
      this.setCraftScroll(this.craftScrollDragStart.scroll + dragY);
    });

    this.renderCraftPanel();
  }

  /** 传值则显式开关（右上角叉号用），不传则取反 */
  toggleCraftPanel(open?: boolean): void {
    if (!this.craftPanel) return;
    const next = open ?? !this.craftPanel.visible;
    if (next === this.craftPanel.visible) return;
    if (next) {
      this.setCraftScroll(0);
      panelIn(this, this.craftPanel);
      this.renderCraftPanel();
    } else {
      this.craftPanel.setVisible(false);
    }
    bus.emit(next ? 'craft:opened' : 'craft:closed', {});
  }

  /**
   * 操作说明面板（按 H 或点顶栏的「说明」）。
   *
   * 存在的理由：在此之前这些说明是**散在场景里**的 —— 每块路牌后面缀着
   * 「（右键 / F）」、门垫上写着「家（右键 / F）」、屋里一行「出门 → 院子」、
   * 工具条上还挂一个「工具」标签。各自都有一点道理，叠在一起就把画面填满了。
   *
   * 收进面板的判据（见 data/help.ts）：**看一次就够的信息进面板，
   * 每时每刻都要用的信息留在界面上。**
   *
   * 面板是模态的：打开时广播 help:opened，FarmScene 收到后冻结地块输入。
   * 这个面板尤其需要 —— 玩家多半是在「不知道该干嘛」时打开它，
   * 而那种状态下随手点在田里很容易误锄掉一块地。
   */
  private createHelpPanel(): void {
    // 顶栏**不再**放「说明」按钮（2026-10-02 顶栏精简：只留季节与钱）。
    // 入口移到菜单里的「说明 H」一行；H 键仍然直接开合，不受影响。

    // 遮罩压暗全屏，点它即关
    this.helpMask = this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, viewportHeight(), 0x000000, 0.62).setOrigin(0, 0),
    ).setVisible(false);
    this.helpMask.setInteractive({ useHandCursor: true });
    this.helpMask.on('pointerdown', () => this.toggleHelpPanel(false));

    const pw = 620;
    const lineH = 19;
    const headH = 30;
    const bottomPad = 12;
    // 右列说明文字的可用宽：内容层左缩进 16 + 键值列 134 + 右内边距 16
    const whatWrapW = pw - 16 - 134 - 16;

    // 面板高度钳进一屏：上不压顶栏、下不压工具栏。内容超高时不把面板撑出
    // 屏外，而是收进内容层做内部滚动（见 helpContent / setHelpScroll）。
    const panelTop = HUD_BAR_HEIGHT + 8;
    const panelBottomLimit = HOTBAR_Y - 8;
    const maxPanelH = panelBottomLimit - panelTop;
    const contentViewH = Math.max(140, maxPanelH - headH - bottomPad);

    const px = VIEW_WIDTH / 2 - pw / 2;

    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    panel.setDepth(PANEL_DEPTH);

    // 内容层先挂上来，排布时按换行后的实际高度累加；内容总高要等排完才知道。
    const content = this.add.container(0, 0);
    panel.add(content);

    // 排布说明条目。右列长句按 whatWrapW 自动折行，行高随换行行数撑开，
    // 避免长句溢出面板右缘被遮罩裁掉；左列按键名短，始终顶对齐该行。
    let y = 0;
    for (const sec of HELP_SECTIONS) {
      // 「秋分丰收宴」这一节的标题带实时进度 —— 面板成了进度信息的
      // 菜单式入口（界面精简诉求：不再常驻在画面上）
      const isFestival = sec.title.includes('秋分丰收宴');
      const titleText = addText(this, 0, y, isFestival ? this.festivalProgressLabel() : sec.title, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.greenInk,
      });
      content.add(titleText);
      if (isFestival) this.festivalTitleText = titleText;
      y += 20;

      for (const row of sec.rows) {
        const keysTxt = addText(this, 6, y, row.keys, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.goldInk,
        });
        const whatTxt = addText(this, 134, y, row.what, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.dim,
          wordWrap: { width: whatWrapW, useAdvancedWrap: true },
        });
        content.add(keysTxt);
        content.add(whatTxt);
        const lineCount = Math.max(1, Math.ceil(whatTxt.height / lineH));
        y += Math.max(lineH, lineCount * lineH);
      }
      y += 6;
    }
    const contentH = y;

    const panelH = Math.min(headH + contentH + bottomPad, maxPanelH);
    const py = Math.max(panelTop, (viewportHeight() - panelH) / 2);
    const scrollable = contentH > contentViewH;
    const contentX = px + 16;
    const contentY = py + headH;
    content.setPosition(contentX, contentY);

    // 层级：底板要画在内容层之下。先把内容层摘离，画完底板再追加回来，
    // 否则不透明底板会把整层文字盖住（Phaser 按加入顺序叠放）。
    panel.remove(content, false);
    addPanelFrame(this, panel, px, py, pw, panelH, { headerH: headH });
    panel.add(content);

    panel.add(
      addText(this, px + 16, py + 8, '操作说明', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: UI.font.text,
      }),
    );
    this.closeButtonOwner = 'help';
    this.addCloseX(panel, px + pw - 16, py + 16, () => this.toggleHelpPanel(false));

    // 裁剪：不用几何遮罩（Phaser 对挂在平移容器内的遮罩矩形裁剪坐标不稳，
    // 实测会把整层裁空），改为滚动时按可视区动态显隐条目，见 setHelpScroll。
    const maskH = Math.min(contentViewH, contentH);

    this.helpPanel = panel;
    this.helpContent = content;
    this.helpContentH = contentH;
    this.helpContentViewH = contentViewH;
    this.helpContentStartY = contentY;
    this.helpScroll = 0;

    // 滚条：仅内容超高时出现
    if (scrollable) {
      const barW = 6;
      const barH = Math.max(26, Math.round(contentViewH * (contentViewH / contentH)));
      const bar = this.add
        .rectangle(px + pw - 12, py + headH, barW, barH, UI.colors.stroke, 0.6)
        .setOrigin(0, 0);
      panel.add(bar);
      this.helpScrollBar = bar;
    } else {
      this.helpScrollBar = undefined;
    }

    // 透明拖拽热区，覆盖内容可视区；按住上下拖动即可翻页
    const hit = this.add
      .rectangle(contentX, contentY, pw - 16, maskH, 0xffffff, 0.001)
      .setOrigin(0, 0);
    panel.add(hit);
    hit.setInteractive({ useHandCursor: true, draggable: true });
    this.input.setDraggable(hit);
    hit.on('dragstart', () => {
      this.helpScrollDragStart = { y: this.input.activePointer.y, scroll: this.helpScroll };
    });
    hit.on('drag', (_pointer: Phaser.Input.Pointer, _dx: number, dragY: number) => {
      if (!this.helpScrollDragStart) return;
      this.setHelpScroll(this.helpScrollDragStart.scroll + dragY);
    });
  }

  /**
   * 滚动说明内容层。v 为目标偏移（≤0，0 在顶部），自动夹在
   * [可视高 − 内容高, 0]；滚条位置随偏移同步。
   */
  private setHelpScroll(v: number): void {
    if (!this.helpContent) return;
    const maxScroll = this.helpContentViewH - this.helpContentH;
    this.helpScroll = Math.min(0, Math.max(maxScroll, v));
    this.helpContent.y = this.helpContentStartY + this.helpScroll;
    this.applyHelpVisibility();
    if (this.helpScrollBar) {
      const span = this.helpContentH - this.helpContentViewH;
      const ratio = span <= 0 ? 0 : -this.helpScroll / span;
      const travel = this.helpContentViewH - this.helpScrollBar.height;
      this.helpScrollBar.y = this.helpContentStartY + ratio * travel;
    }
  }

  /**
   * 按当前滚动偏移，只留在可视区内的条目可见，区外的隐藏。
   * 替代几何遮罩：Phaser 对挂在平移面板容器内的遮罩矩形，裁剪坐标不稳，
   * 实测会把整层裁空；逐对象按位置显隐不依赖遮罩，行为可预测。
   */
  private applyHelpVisibility(): void {
    if (!this.helpContent) return;
    const viewH = this.helpContentViewH;
    for (const obj of this.helpContent.list) {
      const t = obj as Phaser.GameObjects.Text;
      const top = t.y + this.helpScroll;
      const h = t.height || 19;
      t.setVisible(top + h > 0 && top < viewH);
    }
  }

  /** 说明面板滚轮翻页：面板打开时拦截滚轮，平移内容层而不是缩放世界 */
  private bindHelpWheel(): void {
    const canvas = this.game.canvas;
    const onWheel = (e: WheelEvent): void => {
      if (!this.helpPanel?.visible) return;
      e.preventDefault();
      // 上滚（deltaY<0）回顶部方向，下滚看下方；步长略大于一行
      const step = e.deltaY < 0 ? 38 : -38;
      this.setHelpScroll(this.helpScroll + step);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      canvas.removeEventListener('wheel', onWheel);
    });
  }

  /**
   * 滚动制造内容层。v 为目标偏移（≤0，0 在顶部），自动夹在
   * [可视高 − 内容高, 0]；滚条位置随偏移同步。机制同说明面板 setHelpScroll。
   */
  private setCraftScroll(v: number): void {
    if (!this.craftContent) return;
    const maxScroll = this.craftContentViewH - this.craftContentH;
    this.craftScroll = Math.min(0, Math.max(maxScroll, v));
    this.craftContent.y = this.craftContentStartY + this.craftScroll;
    this.applyCraftVisibility();
    if (this.craftScrollBar) {
      const span = this.craftContentH - this.craftContentViewH;
      const ratio = span <= 0 ? 0 : -this.craftScroll / span;
      const travel = this.craftContentViewH - this.craftScrollBar.height;
      this.craftScrollBar.y = this.craftContentStartY + ratio * travel;
    }
  }

  /**
   * 按当前滚动偏移，只留在可视区内的条目可见，区外的隐藏。
   * 同说明面板：不用几何遮罩（平移容器内裁剪坐标不稳），逐对象按位置显隐。
   * 配方按钮是可交互矩形，隐藏时一并禁用热区，避免看不到的按钮仍被点中。
   */
  private applyCraftVisibility(): void {
    if (!this.craftContent) return;
    const viewH = this.craftContentViewH;
    for (const obj of this.craftContent.list) {
      const t = obj as Phaser.GameObjects.Text;
      const top = t.y + this.craftScroll;
      const h = t.height || 19;
      const vis = top + h > 0 && top < viewH;
      t.setVisible(vis);
      if (obj.type === 'Rectangle') {
        const r = obj as Phaser.GameObjects.Rectangle;
        if (vis) {
          if (!r.input) r.setInteractive({ useHandCursor: true });
        } else {
          r.disableInteractive();
        }
      }
    }
  }

  /** 制造面板滚轮翻页：面板打开时拦截滚轮，平移内容层而不是缩放世界 */
  private bindCraftWheel(): void {
    const canvas = this.game.canvas;
    const onWheel = (e: WheelEvent): void => {
      if (!this.craftPanel?.visible) return;
      e.preventDefault();
      // 上滚（deltaY<0）回顶部方向，下滚看下方；步长略大于一行
      const step = e.deltaY < 0 ? 40 : -40;
      this.setCraftScroll(this.craftScroll + step);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      canvas.removeEventListener('wheel', onWheel);
    });
  }

  /**
   * 菜单面板（底部「菜单」按钮）。
   *
   * 把「时间 / 下一天 / 货郎 / 说明 / 音量 / 清档重开」收在一起，
   * 好让底部那条只留背包格 —— 少压住院子里的鸡舍、果园和出门的路。
   * （完整理由见 menuLayout.ts 的注释）
   *
   * 头部顺带显示节气、第几日与当前流速：这几项本来散在顶栏和速度控件里，
   * 既然玩家是「想看状态」才打开菜单，就一并摆在这里。
   */
  private createMenuPanel(): void {
    this.menuMask = this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, viewportHeight(), 0x000000, 0.62).setOrigin(0, 0),
    ).setVisible(false);
    this.menuMask.setInteractive({ useHandCursor: true });
    this.menuMask.on('pointerdown', () => this.toggleMenuPanel(false));

    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    panel.setDepth(MENU_DEPTH);

    // 坐标按 960 基准写死，横向居中交给容器的 anchor('center') ——
    // 这里若再居中一次就会算两遍（详见 menuLayout.ts 的注释）
    const px = MENU_PANEL_X;
    const py = MENU_PANEL_Y;

    addPanelFrame(this, panel, px, py, MENU_PANEL_W, MENU_PANEL_H, { headerH: 32 });

    panel.add(
      addText(this, px + 16, py + 10, '菜单', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: UI.font.text,
        fontStyle: 'bold',
      }),
    );
    this.closeButtonOwner = 'menu';
    this.addCloseX(panel, px + MENU_PANEL_W - 16, py + 20, () => this.toggleMenuPanel(false));

    // 头部状态四行：节气·第几日 / 距秋分 / 流速 / 待播。每次打开刷新。
    // 这几项原本散在顶栏（日期、待播）与速度控件（流速）里 —— 顶栏精简后统一到这里
    const infoY = py + 32;
    for (let i = 0; i < 4; i += 1) {
      const t = addText(this, px + 16, infoY + i * 14, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: UI.font.dim,
      });
      panel.add(t);
      this.menuInfoTexts.push(t);
    }

    // 行按钮：坐标一律走 menuLayout，测试点的是同一份数。
    // 「说明」「音量」「制造」各开自己的面板、流速要留在菜单里循环切换 ——
    // 点了任何一项都**收回菜单**（2026-10-04）。
    //
    // 原来有一份 keepOpen 白名单，说明/音量/制造/流速点完不收，于是：
    // 菜单停在 depth 200，而弹出的面板在它下面 —— 玩家点完「说明」，
    // 看到的是一层菜单压着说明书，「读不清」就是这么来的。
    //
    // 菜单是**入口**，面板才是内容。入口完成使命就该让位，
    // 需要再点「菜单」开一次即可（比在一层半透明菜单底下找内容省事得多）。
    // keepOpen：点完不立刻收菜单的行（2026-10-04）。
    // 菜单项本身点完就收是对的（那是「跳转」），但**下拉选择器**不是跳转 ——
    // 点了「流速」只是展开选项，展开期间菜单必须留着，否则选项列表跟着一起消失。
    const rows: Array<{ label: string; onClick: () => void; keepOpen?: boolean }> = [
      { label: '下一天', onClick: () => bus.emit('ui:dayAdvanceRequested', {}) },
      { label: '货郎 E（买卖）', onClick: () => this.toggleShop() },
      { label: '制造 C', onClick: () => this.toggleCraftPanel() },
      { label: '鱼图鉴 P', onClick: () => this.toggleFishPanel() },
      { label: '说明 H', onClick: () => this.toggleHelpPanel() },
      {
        label: '小地图 M',
        onClick: () => {
          if (this.minimapBox) this.minimapBox.setVisible(!this.minimapBox.visible);
        },
      },
      { label: '音量', onClick: () => this.toggleVolumePanel() },
      {
        // 流速：下拉选择（2026-10-04）。原来是「点一下循环 6→12→24」——
        // 想从 6 调到 24 要点三下，而玩家无法预知会跳到哪里、
        // 也没有「看一眼所有选项」的机会。三个固定档位就该像下拉菜单那样列出来。
        label: `流速 ${time.speed} 分/日 ▾`,
        keepOpen: true,
        onClick: () => this.toggleSpeedDropdown(),
      },
      {
        // 多平行时空：不再删档重来，而是打开时空管理 —— 切换 / 新建 / 删除平行世界
        label: '时空管理',
        onClick: () => this.openSlotPanel(false),
      },
      { label: '导出存档', onClick: () => this.exportSave() },
      { label: '导入存档', onClick: () => this.importSave() },
      // keepOpen：二步确认期间菜单不能关，否则第一次点完菜单收起、第二次点不到同一行
      { label: '回到标题', keepOpen: true, onClick: () => this.requestReturnToTitle() },
    ];

    rows.forEach((row, i) => {
      const cy = menuRowCenterY(i);
      const cx = MENU_ROW_CENTER_X;
      const w = MENU_PANEL_W - 32;

      // 行高 34（行距 35，仅留 1px 缝）：原来 30 高在行与行之间留出 5px 空隙，
      // 点在缝里会落到全屏遮罩上把菜单关掉，表现为「按钮点不灵敏、点穿了」。
      const rect = this.add.rectangle(cx, cy, w, 34, UI.colors.panelSoft, 0.96);
      rect.setStrokeStyle(1, UI.colors.paperLine, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => {
        // 先收菜单再执行动作：openXxx() 里可能同步 setVisible，
        // 反过来收会把刚开的面板又关掉。但 keepOpen 的行（流速下拉）不收。
        this.closeSpeedDropdown();
        if (!row.keepOpen) this.toggleMenuPanel(false);
        row.onClick();
      });
      // 行悬停：列表型按钮必须有 hover，否则鼠标用户没有「指到了」的确认感
      rect.on('pointerover', () => {
        rect.setFillStyle(UI.colors.panelMuted, 1);
        rect.setStrokeStyle(2, UI.colors.strokeGold, 0.9);
      });
      rect.on('pointerout', () => {
        rect.setFillStyle(UI.colors.panelSoft, 0.96);
        rect.setStrokeStyle(1, UI.colors.paperLine, 0.9);
      });
      panel.add(rect);

      const label = addText(this, cx, cy, row.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.text,
        fontStyle: 'bold',
      }).setOrigin(0.5, 0.5);
      panel.add(label);
      if (row.label.startsWith('流速')) this.menuSpeedLabel = label;
    });

    this.menuPanel = panel;
  }

  /** 切完流速后，菜单里那一行要显示新的值 */
  private refreshMenuSpeedLabel(): void {
    this.menuSpeedLabel?.setText(`流速 ${time.speed} 分/日`);
  }

  /**
   * 流速下拉浮层（2026-10-04）。
   *
   * 为什么不是「点一下循环」：三个固定档位是**有限枚举**，
   * 有限枚举就该一次列全 —— 玩家要能从 6 一步跳到 24，
   * 而循环切换既要点对次数、又无法预知会跳到哪里。
   *
   * 浮层挂在菜单容器之外、但深度高于菜单：菜单一旦收起它也得跟着收
   * （toggleMenuPanel / closeSpeedDropdown 都会调）。
   */
  toggleSpeedDropdown(): void {
    if (this.speedDropdown) {
      this.closeSpeedDropdown();
      return;
    }

    const rowIndex = 5; // 「流速」是菜单第 6 行
    const cx = MENU_ROW_CENTER_X;
    // 向上弹：菜单下半部分被屏幕下缘切掉，往下展开会跑出可视区
    const itemH = 30;
    const cy = menuRowCenterY(rowIndex) - 8 - (itemH * SPEED_OPTIONS.length) / 2;

    const box = this.anchor(this.add.container(0, 0), 'center');
    box.setDepth(PANEL_DEPTH + 10);
    this.speedDropdown = box;
    panelIn(this, box);
    bus.emit('speed:opened', {});

    const h = itemH * SPEED_OPTIONS.length + 8;
    const w = MENU_PANEL_W - 32;
    const bg = this.add.rectangle(cx, cy, w, h, UI.colors.barBg, 0.99).setOrigin(0.5, 0.5);
    bg.setStrokeStyle(1, SLOT_STROKE_SELECTED, 0.95);
    box.add(bg);

    SPEED_OPTIONS.forEach((opt, i) => {
      const y = cy - h / 2 + 4 + itemH * (i + 0.5);
      const on = opt === time.speed;
      const r = this.add.rectangle(cx, y, w - 8, itemH - 4, on ? UI.colors.slotSelected : UI.colors.slotEmpty, 0.98);
      r.setStrokeStyle(1, on ? SLOT_STROKE_SELECTED : SLOT_STROKE, on ? 1 : 0.6);
      r.setInteractive({ useHandCursor: true });
      r.on('pointerdown', () => {
        time.setSpeed(opt);
        this.renderMenuInfo();
        this.refreshMenuSpeedLabel();
        this.showMessage(`时间流速：${opt} 分钟 / 游戏日`, 'info');
        // 选完就收：下拉的标准行为，也避免浮层一直压着菜单
        this.closeSpeedDropdown();
        this.toggleMenuPanel(false);
      });
      box.add(r);
      box.add(
        addText(this, cx, y, `${opt} 分钟 / 游戏日${on ? '  ✓' : ''}`, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.onDark,
        }).setOrigin(0.5, 0.5),
      );
    });
  }

  /** 收起流速下拉（幂等：没展开时什么都不做） */
  private closeSpeedDropdown(): void {
    if (!this.speedDropdown) return;
    this.speedDropdown.destroy(true);
    this.speedDropdown = null;
    bus.emit('speed:closed', {});
  }

  // -------------------------------------------------------------------------
  // 平行时空：选择 / 新建 / 删除
  // -------------------------------------------------------------------------

  /**
   * 时空选择面板：全屏遮罩 + 居中列表。
   *
   * 启动时若有 ≥2 个时空会自动弹出（mustChoose=true，遮罩与叉号都关不掉，
   * 必须选一个才能开始）；从菜单「时空管理」打开时可随时关掉继续玩当前世界。
   */
  private createSlotPanel(): void {
    this.slotMask = this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, viewportHeight(), 0x000000, 0.68).setOrigin(0, 0),
    ).setVisible(false);
    this.slotMask.setInteractive({ useHandCursor: true });
    this.slotMask.on('pointerdown', () => {
      if (!this.slotMustChoose) this.closeSlotPanel();
    });

    const w = 300;
    const h = 430;
    const px = (960 - w) / 2;
    const py = (640 - h) / 2;

    this.slotPanel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    this.slotPanel.setDepth(PANEL_DEPTH + 10);

    addPanelFrame(this, this.slotPanel, px, py, w, h, { headerH: 34 });

    this.slotPanel.add(
      addText(this, px + 16, py + 12, '选择一个时空', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: UI.font.text,
      }),
    );
    this.closeButtonOwner = 'slots';
    this.addCloseX(this.slotPanel, px + w - 16, py + 22, () => {
      if (this.slotMustChoose) {
        this.showMessage('先选一个时空再开始', 'warn');
        return;
      }
      this.closeSlotPanel();
    });

    // 列表行容器：每次打开按当前槽位重建
    this.slotRowsHolder = this.add.container(px + 12, py + 46);
    this.slotPanel.add(this.slotRowsHolder);

    // 底部通栏「创建新时空」按钮：点开 DOM 模态弹窗（名字输入 + 二周目继承可选项）
    const btnW = w - 24;
    const btnY = py + h - 46;
    const createBtn = this.add.rectangle(px + 12, btnY, btnW, 32, SLOT_BG, 0.95).setOrigin(0, 0);
    createBtn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    createBtn.setInteractive({ useHandCursor: true });
    createBtn.on('pointerdown', () => this.openCreateDialog());
    this.slotPanel.add(createBtn);
    this.slotPanel.add(
      addText(this, px + 12 + btnW / 2, btnY + 16, '＋ 创建新时空', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.onDark,
      }).setOrigin(0.5, 0.5),
    );
  }

  /** 重建时空列表（打开面板、增删槽后调用） */
  private refreshSlotRows(): void {
    this.slotRowsHolder?.removeAll(true);
    if (!this.slotRowsHolder) return;

    save.listSlots().forEach((slot, i) => {
      const y = i * 40;
      const row = this.add.rectangle(138, y, 276, 36, UI.colors.panelSoft, 0.94);
      row.setStrokeStyle(1, UI.colors.paperLine, 0.9);
      row.setInteractive({ useHandCursor: true });
      row.on('pointerdown', () => this.enterChosenSlot(slot));
      row.on('pointerover', () => row.setFillStyle(UI.colors.panelMuted, 1));
      row.on('pointerout', () => row.setFillStyle(UI.colors.panelSoft, 0.94));
      this.slotRowsHolder!.add(row);

      this.slotRowsHolder!.add(
        addText(this, 10, y - 8, `${slot.name} · 第 ${slot.day ?? 1} 天`, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.text,
        }),
      );
      const sub = slot.savedAt
        ? `最后进入 ${new Date(slot.savedAt).toLocaleDateString()}`
        : '尚未开始';
      this.slotRowsHolder!.add(
        addText(this, 10, y + 6, sub, {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: UI.font.dim,
        }),
      );

      // 改名小按钮（✎）：独立热区，阻止冒泡，避免同时触发整行进入
      const rename = addText(this, 232, y, '✎', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.goldInk,
      }).setOrigin(0.5, 0.5);
      rename.setInteractive({ useHandCursor: true });
      rename.on('pointerdown', (p: Phaser.Input.Pointer) => {
        p.event.stopPropagation();
        this.openRenameDialog(slot);
      });
      this.slotRowsHolder!.add(rename);

      // 删除小按钮（✕）
      const del = addText(this, 256, y, '✕', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#a74e3f',
      }).setOrigin(0.5, 0.5);
      del.setInteractive({ useHandCursor: true });
      del.on('pointerdown', (p: Phaser.Input.Pointer) => {
        p.event.stopPropagation();
        this.removeSlot(slot);
      });
      this.slotRowsHolder!.add(del);
    });
  }

  /** 选了某个时空：切过去并重绘世界，然后关面板 */
  private enterChosenSlot(slot: SlotInfo): void {
    enterSlot(slot.id);
    this.showMessage(`进入「${slot.name}」`, 'success');
    this.closeSlotPanel();
  }

  /** 删除一个时空；若删的是当前世界，编排层会自动切到别的时空 */
  private removeSlot(slot: SlotInfo): void {
    // 二步确认：删除会连进度一起抹掉，不能「手一滑就没了一个世界」。
    // 第一次点只给警告并记下 3 秒窗口；窗口内再点同一行才真正删除。
    const now = this.time.now;
    const pending = this.slotDeleteConfirm;
    if (!pending || pending.id !== slot.id || now - pending.at > 3000) {
      this.slotDeleteConfirm = { id: slot.id, at: now };
      this.showMessage(`再点一次 ✕ 确认删除「${slot.name}」`, 'warn', 3000);
      return;
    }
    this.slotDeleteConfirm = null;
    deleteSlotById(slot.id);
    this.showMessage(`已删除「${slot.name}」`, 'info');
    this.refreshSlotRows();
  }

  /** 导出当前激活槽为 JSON 文件下载；无激活槽（刚开新档未落盘）则提示 */
  private exportSave(): void {
    const json = save.exportJSON();
    if (!json) {
      this.showMessage('当前没有可导出的存档', 'warn');
      return;
    }
    const filename = `山间小院-第${time.currentDay}天.json`;
    const ok = this.downloadSaveFile(filename, json, 'application/json');
    this.showMessage(ok ? '存档已导出为 JSON 文件' : '导出失败，浏览器拦截了下载', ok ? 'success' : 'warn');
  }

  /** 触发隐藏文件选择框，从 JSON 文件导入为一个新时空（不覆盖现有进度、不自动切入） */
  private importSave(): void {
    const input = this.ensureSaveFileInput();
    // 重复选同一个文件不会再触发 change，先把 value 清空再打开选择框
    input.value = '';
    input.click();
  }

  /**
   * 菜单「回到标题」入口：先做二步确认，确认后再走 {@link returnToTitle}。
   * 比照删时空口径——第一次点只亮警告并记下 3 秒窗口；窗口内再点同一行才真回程，
   * 超时未再点则窗口作废，留在农场。
   */
  private requestReturnToTitle(): void {
    if (this.returning) return;
    const now = this.time.now;
    const pending = this.titleReturnConfirm;
    if (!pending || now - pending.at > 3000) {
      this.titleReturnConfirm = { at: now };
      this.showMessage('再点一次「回到标题」确认返回标题页', 'warn', 3000);
      return;
    }
    this.titleReturnConfirm = null;
    this.returnToTitle();
  }

  /**
   * 退回标题 / 存档选择页（2026-12-01）。
   *
   * 此前进农场后是单向链路：标题页 → 农场，没有回程入口，想换时空只能刷新页面。
   * 这里把整条链路反向收一遍：
   *   1. 先落盘当前槽，本次进度不丢；
   *   2. 停掉并行的浮层场景（商店 / 对话 / 丰收宴）；
   *   3. 广播 title:returned，DOM 外壳隐藏并清掉模态遮罩；
   *   4. Farm 与本 UI 两个并行相机一起淡出穿黑，完成后停音效 / 农场 / 本 UI，再 start 标题页。
   * 下次在标题页选槽进农场时，FarmScene/UIScene/SfxScene 会重新 create，
   * enterSlot 用持久存档覆盖内存 world，不会串档。
   */
  private returnToTitle(): void {
    if (this.returning) return;
    this.returning = true;

    // 先落盘：此时 world 内存仍是当前槽，停场景前把进度写回持久存档
    saveNow();

    // 并行浮层场景先收掉，避免农场停了它们还挂在标题页底下
    for (const name of ['ShopScene', 'DialogueScene', 'FestivalScene']) {
      if (this.scene.isActive(name)) this.scene.stop(name);
    }

    // 反向隐藏 HUD 外壳（清模态遮罩），见 gameShell.ts 的 title:returned 订阅
    bus.emit('title:returned', {});

    // 穿黑转场：并行场景各有独立相机，只淡出 Farm 相机时叠加的菜单 / HUD（UI 相机）
    // 还会亮着，故两个相机一起淡出。等两路淡出都完成再切场景；带超时兜底，
    // 万一 fade 完成事件不触发也强制切走，避免卡在黑场（参照区域切换的 deadline 口径）。
    const farm = this.scene.get('FarmScene');
    const farmCam = farm ? farm.cameras.main : null;
    const uiCam = this.cameras.main;
    const faded: Promise<void>[] = [];
    if (farmCam) {
      faded.push(new Promise<void>((resolve) => farmCam.once('camerafadeoutcomplete', () => resolve())));
    }
    if (uiCam) {
      faded.push(new Promise<void>((resolve) => uiCam.once('camerafadeoutcomplete', () => resolve())));
    }
    farmCam?.fadeOut(MOTION.splashOutMs, 0x000000, 1);
    uiCam?.fadeOut(MOTION.splashOutMs, 0x000000, 1);

    const finish = Promise.race([
      Promise.all(faded),
      new Promise<void>((resolve) => this.time.delayedCall(MOTION.splashOutMs + 600, () => resolve())),
    ]);
    finish.then(() => {
      this.scene.stop('SfxScene');
      this.scene.stop('FarmScene');
      this.scene.stop('UIScene');
      this.scene.start('TitleScene');
    });
  }

  /** 懒创建一次隐藏的 <input type="file">，Phaser 没有原生文件选择 API */
  private ensureSaveFileInput(): HTMLInputElement {
    if (this.saveFileInput) return this.saveFileInput;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const r = save.importJSON(raw, file.name.replace(/\.json$/i, ''));
        if (r.ok) {
          this.showMessage(`已导入「${r.slot.name}」，可在时空管理中进入`, 'success');
          this.refreshSlotRows();
        } else {
          this.showMessage(r.reason, 'warn');
        }
      };
      reader.onerror = () => this.showMessage('读取存档文件失败', 'warn');
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    this.saveFileInput = input;
    return input;
  }

  /** Blob + 临时 <a> 触发文件下载（file:// 单文件版同样有效） */
  private downloadSaveFile(filename: string, text: string, mime: string): boolean {
    try {
      const blob = new Blob([text], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch {
      return false;
    }
  }

  /** 打开「创建新时空」DOM 弹窗：名字输入 + 二周目继承可选项 */
  private openCreateDialog(): void {
    const canPlus = save.listSlots().length > 0;
    domSlotDialog.openCreate({
      canPlus,
      plusDisabledHint: '还没有存档作为母局，二周目暂不可用。',
      onConfirm: (name, plus) => {
        const r = plus ? createNewGamePlusSlot(name) : createNewSlot(name);
        if (!r.ok) return { ok: false, reason: r.reason };
        this.showMessage(plus ? `已开启二周目「${name}」` : `已创建「${name}」`, 'success');
        this.closeSlotPanel();
        return { ok: true };
      },
    });
  }

  /** 打开「重命名时空」DOM 弹窗，改名不影响进度 */
  private openRenameDialog(slot: SlotInfo): void {
    domSlotDialog.openRename({
      currentName: slot.name,
      onConfirm: (name) => {
        const ok = renameSlotById(slot.id, name);
        if (!ok) return { ok: false, reason: '名字为空或超过 12 个字' };
        this.showMessage(`已改名为「${name}」`, 'success');
        this.refreshSlotRows();
        return { ok: true };
      },
    });
  }

  openSlotPanel(mustChoose: boolean): void {
    this.slotMustChoose = mustChoose;
    this.slotDeleteConfirm = null;
    this.refreshSlotRows();
    maskIn(this, this.slotMask, 0.68);
    panelIn(this, this.slotPanel);
    this.slotPanel.setDepth(PANEL_DEPTH + 10);
    this.enterRoute('slot');
    bus.emit('slot:opened', {});
  }

  private closeSlotPanel(): void {
    this.slotDeleteConfirm = null;
    domSlotDialog.close();
    this.slotPanel.setVisible(false);
    this.slotMask.setVisible(false);
    this.leaveRoute();
    bus.emit('slot:closed', {});
  }

  /** 测试专用：时空面板是否开着 */
  debugSlotPanelOpen(): boolean {
    return this.slotPanel?.visible ?? false;
  }

  /**
   * 测试专用：面板第 i 行（时空条目）的**世界坐标**。
   *
   * 为什么必须由场景算：那一行的位置 = `slotRowsHolder` 的位置 + 行内偏移，
   * 而 holder 挂在 `slotPanel` 容器里、容器又按 anchor 整体居中。
   * e2e 自己推这套公式，布局一改就**静默点空** ——
   * 症状是「点了没反应」，很容易误判成功能坏了（2026-10-13 踩过：
   * 按截图比例猜的坐标点不中，第一反应竟然是「切换坏了」）。
   */
  debugSlotRowPoint(i: number): { x: number; y: number } | null {
    const holder = this.slotRowsHolder;
    if (!holder || !this.slotPanel.visible) return null;
    // 每行对象个数随行内按钮（改名 ✎ / 删除 ✕）增减，不能按固定步长索引；
    // 底板是每行第一个 Rectangle，按类型收集后取第 i 个最稳。
    const rects = holder.list.filter((o) => o.type === 'Rectangle');
    const row = rects[i] as Phaser.GameObjects.Rectangle | undefined;
    if (!row) return null;
    const p = row.getWorldPoint(new Phaser.Math.Vector2(0, 0));
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }

  /** 测试专用：开合时空面板（force=true 强制开） */
  debugToggleSlotPanel(force?: boolean): void {
    if (force === true) {
      this.openSlotPanel(false);
      return;
    }
    if (this.slotPanel.visible) this.closeSlotPanel();
  }

  /**
   * 进入某路由：压导航栈并广播 route:changed。
   * 面板真正的开合仍由各 toggle 方法执行，路由层只登记层级与回溯。
   */
  private enterRoute(id: string): void {
    const from = this.router.current();
    this.router.navigate(id);
    bus.emit('route:changed', { from, to: id, domain: routeDef(id).domain });
  }

  /** 离开当前路由：弹栈并广播退回到的新路由。 */
  private leaveRoute(): void {
    const from = this.router.current();
    const to = this.router.back();
    bus.emit('route:changed', { from, to, domain: routeDef(to).domain });
  }

  /** 当前所在路由 id（供探针 / 闸门 / 后续返回层级读取）。 */
  currentRoute(): string {
    return this.router.current();
  }

  /** 开合菜单。传值则为显式设置，不传则取反 */
  toggleMenuPanel(open?: boolean): void {
    const next = open ?? !this.menuPanel.visible;
    if (next === this.menuPanel.visible) return;

    if (!next) {
      this.closeSpeedDropdown(); // 菜单一收，下拉必须跟着走
      // 菜单收起时作废回程二次确认：否则第一次点过「回到标题」后关掉菜单，
      // 确认态还留在实例上，重开菜单再点会跳过警告直接回程。
      this.titleReturnConfirm = null;
    }
    if (next) {
      maskIn(this, this.menuMask, 0.62);
      panelIn(this, this.menuPanel);
      this.renderMenuInfo();
      this.menuPanel.setDepth(MENU_DEPTH);
    } else {
      // 关闭零延迟：立即隐藏，不让「关上」占玩家时间
      this.menuPanel.setVisible(false);
      this.menuMask.setVisible(false);
    }
    if (next) this.enterRoute('menu'); else this.leaveRoute();
    bus.emit(next ? 'menu:opened' : 'menu:closed', {});
  }

  /** 测试专用：菜单此刻是否开着（点菜单项后应当自动收回） */
  debugMenuOpen(): boolean {
    return this.menuPanel?.visible ?? false;
  }

  /** 测试专用：说明面板此刻是否开着 */
  debugHelpOpen(): boolean {
    return this.helpPanel?.visible ?? false;
  }

  /** 测试专用：说明面板滚动状态（偏移 ≤0；内容高 / 可视高 / 子对象数） */
  debugHelpScroll(): { scroll: number; contentH: number; viewH: number; children: number } {
    return {
      scroll: this.helpScroll,
      contentH: this.helpContentH,
      viewH: this.helpContentViewH,
      children: this.helpContent?.list.length ?? 0,
    };
  }

  /** 测试专用：制造面板滚动状态（偏移 ≤0；内容高 / 可视高 / 子对象数） */
  debugCraftScroll(): { scroll: number; contentH: number; viewH: number; children: number } {
    return {
      scroll: this.craftScroll,
      contentH: this.craftContentH,
      viewH: this.craftContentViewH,
      children: this.craftContent?.list.length ?? 0,
    };
  }

  /**
   * 测试专用：提示条的不透明度。
   * 应当能淡到 **0**（原实现停在 0.3，那层半透明残影一直压在背包上方）。
   */
  debugMessageAlpha(): number {
    return this.messageText.alpha;
  }

  /**
   * 测试专用：提示条**当前写着什么**。
   *
   * 为什么需要读文字而不只是读 alpha：像「太远了，走过去再操作」这类拒绝，
   * 玩法状态**一点都没变**（地块没动、背包没变、次数没减），
   * 光看状态完全分不出「没反应」和「被拒绝了」——
   * 而这两者的排查方向完全不同。读一句话就能立刻区分。
   */
  debugMessageText(): string {
    return this.messageText.visible ? this.messageText.text : '';
  }

  /** 菜单头部的状态行：节气·第几日 / 距秋分 / 流速 / 待播 */
  private renderMenuInfo(): void {
    const season = time.currentSeason;
    const pending = this.pendingSeedName();
    const lines = [
      `${season.name} · 第 ${time.currentDay} 日 / ${TOTAL_DAYS}`,
      `距离秋分还有 ${Math.max(0, TOTAL_DAYS - time.currentDay)} 日`,
      `1 日 = ${time.speed} 分钟`,
      pending ? `待播：${pending}` : '待播：未选种子',
    ];
    this.menuInfoTexts.forEach((t, i) => t.setText(lines[i] ?? ''));
  }

  /** 当前选中的待播种子名（原本显示在顶栏，顶栏精简后挪进菜单） */
  private pendingSeedName(): string {
    const id = hotbar.selectedSeedItemId;
    if (!id) return '';
    return ITEM_BY_ID.get(id)?.name ?? '';
  }

  /** 开合说明面板。传值则为显式设置，不传则取反 */
  toggleHelpPanel(open?: boolean): void {
    const next = open ?? !this.helpPanel.visible;
    if (next === this.helpPanel.visible) return;

    if (next) {
      this.setHelpScroll(0);
      maskIn(this, this.helpMask, 0.62);
      panelIn(this, this.helpPanel);
      // 遮罩跟着面板走：后开的那个要压在上面，否则关掉再开时会被别的面板盖住
      this.helpPanel.setDepth(PANEL_DEPTH);
    } else {
      this.helpPanel.setVisible(false);
      this.helpMask.setVisible(false);
    }

    if (next) this.enterRoute('help'); else this.leaveRoute();
    bus.emit(next ? 'help:opened' : 'help:closed', {});
  }

  /** 按当前库存刷新每行的材料文字与按钮可用状态 */
  private renderCraftPanel(): void {
    for (const row of this.craftRows) {
      const recipe = RECIPES.find((r) => r.id === row.id);
      if (!recipe) continue;

      // 已升级过的能力不再可造（避免材料白花）
      const done = recipe.outcome.kind === 'toolUpgrade' && upgrades[recipe.outcome.upgrade];
      const check = craft.check(recipe);

      const costColor = check.ok ? UI.font.greenInk : '#a04e3b';
      recipe.cost.forEach((c, ci) => {
        const have = inventory.countOf(c.itemId);
        const name = ITEM_BY_ID.get(c.itemId)?.name ?? '材料';
        const cell = row.cost[ci];
        if (!cell) return;
        cell.name.setText(name);
        cell.qty.setText(`${have}/${c.qty}`);
        cell.name.setColor(costColor);
        cell.qty.setColor(costColor);
      });
      // 成本项少于列数时，多余的材料格清空，避免上一条配方的文字残留
      for (let ci = recipe.cost.length; ci < row.cost.length; ci += 1) {
        row.cost[ci].name.setText('');
        row.cost[ci].qty.setText('');
      }

      const usable = check.ok && !done;
      row.button.setFillStyle(usable ? UI.colors.good : SLOT_BG_EMPTY, usable ? 1 : 0.6);
      row.button.setStrokeStyle(1, usable ? UI.colors.strokeGold : SLOT_STROKE, usable ? 1 : 0.6);
      row.buttonLabel.setText(done ? '已完成' : '制造');
      row.buttonLabel.setColor(usable ? UI.font.onDark : UI.font.onDarkDim);
    }
  }

  private doCraft(recipeId: string): void {
    const result = craft.craft(recipeId);
    if (result.ok) {
      this.showMessage(result.message ?? '造好了', 'success');
      this.renderHotbar();
    } else {
      this.showMessage(result.reason ?? '造不了', 'warn');
    }
    this.renderCraftPanel();
  }

  /**
   * 音量控制（需求 9）：顶栏一个「音量」按钮，点开是四条通道的档位面板。
   *
   * 用「−/+ 档位」而不是连续滑块：档位只有 0/25/50/75/100 五级，
   * 键盘、触屏、鼠标都好操作，而且每一下都有明确反馈（滑块在中途很难精确重复）。
   * 面板本身是临时层，点开后浮在画面右侧，不改变任何常驻布局。
   */
  private createVolumeControl(): void {
    // 顶栏不再放「音量」按钮（顶栏精简：只留季节与钱）。
    // 入口移到菜单里的「音量」一行。

    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    const px = (VIEW_WIDTH - 300) / 2;
    const py = 44;
    const pw = 300;
    const rowH = 30;

    addPanelFrame(this, panel, px, py, pw, 26 + rowH * AUDIO_CHANNELS.length, { headerH: 22 });

    // 标题 + 关闭叉号（2026-10-04）。原来这块只有 4 行滑条、没有标题也没有出口，
    // 玩家不知道它是什么、也不知道怎么关 —— 只能再按一次音量键。
    panel.add(addText(this, px + 12, py + 5, '音量', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: UI.font.text,
    }));
    this.closeButtonOwner = 'volume';
    this.addCloseX(panel, px + pw - 14, py + 12, () => this.toggleVolumePanel(false));

    AUDIO_CHANNELS.forEach((ch, i) => {
      const y = py + 20 + i * rowH;
      panel.add(addText(this, px + 14, y - 7, CHANNEL_LABELS[ch], {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.text,
      }));

      const mkBtn = (bx: number, label: string, delta: number) => {
        const r = this.add.rectangle(bx, y, 24, 20, SLOT_BG_EMPTY, 0.95);
        r.setStrokeStyle(1, SLOT_STROKE, 0.9);
        r.setInteractive({ useHandCursor: true });
        r.on('pointerdown', () => {
          // 按档位增减：先取当前值，再走一档
          const cur = audio.get(ch);
          const steps = [0, 0.25, 0.5, 0.75, 1];
          const idx = Math.max(0, steps.indexOf(cur));
          const nextIdx = Math.min(steps.length - 1, Math.max(0, idx + delta));
          audio.set(ch, steps[nextIdx]);
        });
        panel.add(r);
        panel.add(addText(this, bx, y, label, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          color: UI.font.onDark,
        }).setOrigin(0.5, 0.5));
      };

      mkBtn(px + 150, '−', -1);
      mkBtn(px + 182, '＋', 1);

      const val = addText(this, px + pw - 46, y - 7, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: UI.font.goldInk,
      });
      panel.add(val);
      this.volumeTexts.set(ch, val);
    });

    panel.add(addText(this, px + 14, py + 14 + rowH * AUDIO_CHANNELS.length - 4, '改动即时生效', {
      fontFamily: FONT_FAMILY,
      fontSize: '10px',
      color: UI.font.greenInk,
    }));

    this.volumePanel = panel;
    this.renderVolumePanel();
  }

  /** 传值则显式开关（右上角叉号用），不传则取反 */
  toggleVolumePanel(open?: boolean): void {
    if (!this.volumePanel) return;
    const next = open ?? !this.volumePanel.visible;
    if (next === this.volumePanel.visible) return;
    if (next) {
      panelIn(this, this.volumePanel);
      this.renderVolumePanel();
    } else {
      this.volumePanel.setVisible(false);
    }
    if (next) this.enterRoute('volume'); else this.leaveRoute();
    bus.emit(next ? 'volume:opened' : 'volume:closed', {});
  }

  /** 把设置里的当前档位写到面板上 */
  private renderVolumePanel(): void {
    for (const [ch, text] of this.volumeTexts) {
      text.setText(formatVolume(audio.get(ch)));
    }
  }

  /**
   * 小地图（需求 15）：右上角一张世界缩略图，实时标出玩家位置与周边。
   *
   * 画在 UIScene 而不是 FarmScene —— 界面场景的定位就是「设计坐标即屏幕坐标」，
   * 而世界场景带相机滚动，固定屏幕的元素还要额外补偿滚动（先试过，坐标会飘）。
   * 数据只有三个来源：区域高度（config）、门户与邻居（FarmScene 导出的表）、
   * 玩家位置（session 的 playerPos，格坐标 × TILE 即世界像素）。
   */
  private createMinimap(): void {
    const { w, h, scale } = MINIMAP;
    // 整块小地图放进一个容器；2026-10-09 起可左键拖动到屏幕任意位置，
    // 不再注册 anchor（位置由玩家拖定，resize 时不强制拉回边角）。
    const box = this.add.container(MINIMAP.x, MINIMAP.y);
    const g = this.add.graphics();
    box.add(g);

    // 底板与边框
    g.fillStyle(UI.colors.panel, 0.94);
    g.fillRect(-3, -3, w + 6, h + 6);
    g.lineStyle(1, UI.colors.ink, 0.9);
    g.strokeRect(-0.5, -0.5, w + 1, h + 1);

    // 户外可达链色带：院子→邻居村→河边（河边最后）。室内不画色带，画侧标芯片。
    const bandColor: Record<string, number> = {
      yard: 0x5b7a4a,
      room: 0x6b5238,
      village: 0x7d6a3a,
      river: 0x2f6f8f,
      n1: 0x6b5238,
      n2: 0x745a3c,
      n3: 0x5f4c34,
      field: 0x8f7b3f,
      cave: 0x5a6058,
    };
    MINIMAP_OUTDOOR.forEach((id, i) => {
      g.fillStyle(bandColor[id] ?? 0x5b7a4a, 0.95);
      g.fillRect(0, i * REGION_HEIGHT * scale, MINIMAP_BAND_W, REGION_HEIGHT * scale);
    });
    // 侧标芯片 + 单字标签（屋/田/陈/云/满），挂在父区域旁。
    // 「田」不是室内，但同样是**从院子推开一扇门才到的一屏** —— 用侧标而不是
    // 再排一条色带，河边仍是户外可达链的最后一站（2026-11-21）。
    for (const c of MINIMAP_CHIPS) {
      const cy = (c.band + c.frac) * REGION_HEIGHT * scale;
      g.fillStyle(bandColor[c.id] ?? 0x6b5238, 0.95);
      g.fillRect(MINIMAP_CHIP_X, cy - 5, 28, 10);
      g.lineStyle(1, UI.colors.ink, 0.6);
      g.strokeRect(MINIMAP_CHIP_X + 0.5, cy - 4.5, 27, 9);
      const t = addText(this, MINIMAP_CHIP_X + 14, cy, c.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '8px',
        color: UI.font.onDark,
      }).setOrigin(0.5, 0.5);
      box.add(t);
    }

    // 自家农田：按**世界坐标**画（ORIGIN_X），不是按视口居中 ——
    // 世界加宽后两者不再相等，按视口居中画出来的农田会偏到东边去
    const gridW = FARM_COLS * TILE;
    g.fillStyle(0x8a6a45, 0.9);
    g.fillRect(ORIGIN_X * scale, GRID_ORIGIN_Y * scale, gridW * scale, FARM_ROWS * TILE * scale);

    // 门 / 路牌（金点）与邻居（蓝点）：只画户外的，室内门由侧标芯片代表
    g.fillStyle(0xffd54f, 1);
    for (const d of DOORS) {
      if (INTERIOR_REGION_IDS.includes(regionOfPixel(d.at.y * TILE))) continue;
      const p = minimapXY((d.at.x + 0.5) * TILE, (d.at.y + 0.5) * TILE);
      g.fillRect(p.x - 1, p.y - 1, 3, 3);
    }
    g.fillStyle(0x9ed4ea, 1);
    for (const spot of NPC_SPOTS) {
      const p = minimapXY((spot.x + 0.5) * TILE, (spot.y + 0.5) * TILE);
      g.fillCircle(p.x, p.y, 1.6);
    }

    // 玩家点（每帧更新位置）
    this.minimapPlayer = this.add.circle(0, 0, 2.8, 0xffffff, 1).setStrokeStyle(1, 0x1a2a12, 0.9);
    box.add(this.minimapPlayer);
    // 区域名（把原来写的「小地图」三个字换掉 —— 那块图自己说明了用途，
    // 而「我现在在哪一屏」才是玩家需要确认的信息）。
    // 右对齐到小地图右边缘，名字长一点也不会戳出屏幕
    this.regionText = addText(this, w, -16, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '10px',
      color: UI.font.onDark,
    }).setOrigin(1, 0);
    box.add(this.regionText);

    // 左键拖动：按住小地图拖到屏幕任意位置（2026-10-09）
    box.setSize(w, h);
    box.setInteractive({ useHandCursor: true, draggable: true });
    this.input.setDraggable(box);
    box.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
      box.setPosition(dragX, dragY);
    });

    // M 键隐藏/显示小地图（H 已被「说明」占用）
    this.minimapBox = box;
    // 初始不显示小地图（用户要求），按 M 可随时唤出
    box.setVisible(false);
    this.input.keyboard?.on('keydown-M', () => {
      box.setVisible(!box.visible);
    });

    this.updateMinimap();
  }

  /** 每帧把玩家点挪到当前世界位置（只改两个坐标，开销可忽略） */
  private updateMinimap(): void {
    if (!this.minimapPlayer) return;
    // 容器内的相对坐标（容器自己负责贴右边缘）；室内落到侧标芯片中心
    const mp = minimapXY((playerPos.x + 0.5) * TILE, (playerPos.y + 0.5) * TILE);
    this.minimapPlayer.setPosition(mp.x, mp.y);

    // 区域名跟着玩家走。**直接由 playerPos 推出，不另设一个「当前区域」状态** ——
    // 两份状态就要同步，而这份标签是最不需要独立状态的东西
    const region = playerPos.y * TILE;
    const spec = REGIONS[regionAtPlayer(region)];
    if (spec.name !== this.regionLabel) {
      this.regionLabel = spec.name;
      this.regionText.setText(`山间小院 · ${spec.name}`);
    }

    // 工具条只在**户外**显示，进屋即隐。背包与菜单按钮任何区域都留着 ——
    // 屋里用不到锄头镰刀，但「我有什么」和「下一天」在屋里照样要看。
    // （曾经把整组底部界面都藏掉，结果出生点就在屋里 —— 玩家开局第一屏是空的。）
    // 矿洞虽按室内处理（脚步声 / 小地图侧标），但它是采矿作业场景、要拿锄头敲矿石，
    // 工具条必须留；只有纯起居室（自家屋 / 邻居屋）才把农具工具条藏起来。
    const inRoom = spec.id !== 'cave' && INTERIOR_REGION_IDS.includes(spec.id);
    if (inRoom !== this.hudHidden) {
      this.hudHidden = inRoom;
      for (const obj of this.toolBarObjects) obj.setVisible(!inRoom);
    }
  }

  /**
   * 测试专用：界面某一部分当前是否可见。
   *
   * @param what 'tool'（默认）= 左侧工具条，屋内应为 false；
   *             'bag' = 背包格，**任何区域都应为 true**。
   *             两者拆开是因为它们的需求相反 —— 屋里用不到锄头镰刀，
   *             但「我有什么」在屋里照样要看。
   */
  debugHudVisible(what: 'tool' | 'bag' = 'tool'): boolean {
    if (what === 'bag') {
      const rect = this.slotRects[0];
      return !!rect && rect.visible;
    }
    return !this.hudHidden;
  }

  /** 选中工具：统一走这一个事件 —— 场景层与高亮都由它驱动 */
  private selectTool(id: ToolId): void {
    bus.emit('tool:changed', { tool: id });
    const tool = TOOLS.find((t) => t.id === id);
    if (tool) this.showMessage(`${tool.name} · ${tool.desc}`, 'info');
  }

  private renderToolSelection(): void {
    TOOLS.forEach((tool, i) => {
      const rect = this.toolRects[i];
      const selected = tool.id === this.selectedTool;
      // 选中态不能只靠 1px 描边：像素风小格子里「亮底 + 粗金边」才一眼可读
      rect.setFillStyle(selected ? UI.colors.slotSelected : SLOT_BG_IDLE, selected ? 1 : 0.92);
      rect.setStrokeStyle(
        selected ? 3 : 1,
        selected ? SLOT_STROKE_SELECTED : SLOT_STROKE,
        selected ? 1 : 0.9,
      );
    });
  }

  /**
   * 通用按钮，返回可点矩形以便统一做交互开关。
   *
   * 收的是**布局函数**而不是一个数值：按钮的横向位置随视口居中而变，
   * 传数值就只能定格在创建那一刻，窗口一改尺寸就歪。
   */
  private createButton(xOf: () => number, label: string, onClick: () => void): Phaser.GameObjects.Rectangle {
    const centerX = (): number => xOf() + BUTTON_W / 2;

    // 主按钮：底部唯一的动作入口用「金色主按钮」与槽位拉开层级（3A 的 CTA 规范）
    const rect = this.respace1(
      this.add.rectangle(centerX(), SLOT_CENTER_Y(), BUTTON_W, HOTBAR_SLOT, UI.colors.terracotta, 0.98),
      centerX,
    );
    rect.setStrokeStyle(2, SLOT_STROKE_SELECTED, 1);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', onClick);
    rect.on('pointerover', () => rect.setFillStyle(0xc8734d, 1));
    rect.on('pointerout', () => rect.setFillStyle(UI.colors.terracotta, 0.98));

    this.respace1(
      addText(this, centerX(), SLOT_CENTER_Y(), label, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.onDark,
        fontStyle: 'bold',
      }).setOrigin(0.5, 0.5),
      centerX,
    );

    return rect;
  }

  /**
   * 快捷键。
   *
   * E 开合摊位 —— 与主流农场游戏（星露谷以 E 作交互键）一致，
   * 且 E 就在 WASD 上方一行，左手不必离开家键区。
   * 原先用 B（键盘右下角）与 T，按一次都要挪整只手，实测反馈很差。
   *
   * 「下一天」不设快捷键：改由按钮触发，鼠标即可走完全流程。
   */
  /** UI 是否正被面板/模态占用：占用期间不切工具，免得玩家在面板后误改状态 */
  private isUiBusy(): boolean {
    return Boolean(
      this.menuPanel?.visible ||
        this.helpPanel?.visible ||
        this.slotPanel?.visible ||
        this.craftPanel?.visible ||
        this.volumePanel?.visible ||
        this.speedDropdown ||
        this.scene.isActive('ShopScene') ||
        this.scene.isActive('DialogueScene') ||
        domMetricsPanel.isOpen() ||
        this.scene.isActive('FestivalScene'),
    );
  }

  /** 按顺序循环切换农具（Q）。数字键要求背位置，循环切换给「下一件」一个低门槛入口 */
  private cycleTool(dir: 1 | -1): void {
    if (this.isUiBusy()) return;
    const idx = TOOLS.findIndex((t) => t.id === this.selectedTool);
    const next = TOOLS[(idx + dir + TOOLS.length) % TOOLS.length];
    if (next) this.selectTool(next.id);
  }

  private bindShortcuts(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    kb.on('keydown-E', () => this.toggleShop());
    // C 打开制造面板（需求 13）
    kb.on('keydown-C', () => this.toggleCraftPanel());
    kb.on('keydown-P', () => this.toggleFishPanel());
    // H 开合操作说明。界面上原本散落的说明文字都收进了那里（见 data/help.ts）
    kb.on('keydown-H', () => this.toggleHelpPanel());
    // F10 开合埋点指标面板（流程表 5.6）。
    // 刻意不做成工具栏按钮：面板是给主持人看的仪表盘，出现在被试的界面上
    // 不只是干扰，还会直接泄露四张任务卡的内容 —— 任务三的测试就废了
    kb.on('keydown-F10', () => this.toggleMetrics());
    // Q 按顺序换农具：数字键要求记住位置，循环切换给「下一件」一个不用背的入口
    kb.on('keydown-Q', () => this.cycleTool(1));

    // 数字键 1–6 切换农具 —— 与工具条上的角标一一对应。
    // ⚠️ 这里一度只列到 '5'，而工具栏有 **6** 件（第六件是鱼竿）——
    // 于是「按 6 换鱼竿」没有任何反应，钓鱼线整条都进不去。
    // 工具条的角标是按 TOOLS 的长度生成的，所以角标写着 6 而按键无响应，
    // 玩家只会以为自己按错了。数量一律从 TOOLS 推，不要再手写一份。
    //
    // 用通用 keydown 判 event.key，而不是 keydown-SIX 这类派生事件名：
    // 后者对数字键在部分键盘布局下并不可靠
    kb.on('keydown', (event: KeyboardEvent) => {
      const idx = TOOLS.map((_, i) => String(i + 1)).indexOf(event.key);
      if (idx < 0) return;
      // 面板/模态开着时不换工具：在菜单、说明、商店里顺手按个数字，
      // 底下那块地的工具就变了 —— 玩家点「说明」时瞄到键盘是常事
      if (this.isUiBusy()) return;
      const tool = TOOLS[idx];
      if (tool) this.selectTool(tool.id);
    });
  }

  /**
   * 开合货郎摊位。开合状态与 shop:opened / shop:closed 事件一一对应，
   * 由 ShopScene 自己在 create / shutdown 时广播，保证不会出现
   * 「事件说开了但场景没开」这类不一致。
   */
  private toggleShop(): void {
    if (this.scene.isActive('ShopScene')) this.scene.stop('ShopScene');
    else this.scene.launch('ShopScene');
  }

  /**
   * 开合埋点指标面板。与 toggleShop 同一套写法 ——
   * 「面板开着」这件事以场景自身是否活跃为准，界面上不另存一份状态，
   * 免得出现「按钮说开着、面板其实已经关了」这类不一致。
   */
  private toggleMetrics(): void {
    // v2 DOM 试点：指标面板已迁到 DOM 覆盖层（src/dom/metricsPanel.ts），
    // 不再 launch Phaser 场景；开关仍由它广播 metrics:opened/closed。
    domMetricsPanel.toggle();
  }

  /**
   * 打开邻居对话框。
   * 已在对话中就直接忽略 —— 否则连点两次会叠出两层对话框，
   * 关闭时只关掉一层、另一层留在屏幕上，看起来像卡住了。
   */
  private openDialogue(npcId: string): void {
    if (this.scene.isActive('DialogueScene')) return;
    this.scene.launch('DialogueScene', { npcId });
  }

  private openFestival(): void {
    if (this.scene.isActive('FestivalScene')) return;
    this.scene.launch('FestivalScene');
  }

  private onSlotClicked(index: number): void {
    const slot = inventory.entries()[index];
    if (!slot) return;
    const item = ITEM_BY_ID.get(slot.itemId);

    // 只有种子可选为「待播」；点到收成时给一句解释，而不是无声无息
    if (item?.kind === 'produce') {
      this.showMessage(`${item.name}是收成，按 E 去货郎那儿卖掉`, 'info');
      return;
    }
    // 物资（纤维 / 石料 / 木料）不可播种，但更要解释清楚它能干什么 ——
    // 木料只有「清枯枝」一个来源，不说明用途，玩家会以为捡了个没用的东西。
    // 用途写在物品表里（items.ts 的 desc），这里只负责把它显示出来。
    if (item?.kind === 'material') {
      this.showMessage(`${item.name}：${item.desc ?? '按 C 打开制造面板看看能做什么'}`, 'info');
      return;
    }
    // 肥料是待施肥的消耗品：选中后点在生长中的作物上施肥
    if (item?.kind === 'fertilizer') {
      hotbar.selectFertilizer(slot.itemId);
      return;
    }
    hotbar.select(slot.itemId);
  }

  // -------------------------------------------------------------------------
  // 渲染
  // -------------------------------------------------------------------------

  private renderTime(_day: number, seasonIndex: number): void {
    const season = SEASONS[seasonIndex];
    this.seasonText.setText(`山间小院 · ${season.name} · ${season.palette}`);
    // 日期不再画在顶栏（顶栏只留季节与钱）—— 它在菜单头部显示。
    // 菜单开着时同步刷新，避免「菜单里还是昨天的日期」
    if (this.menuPanel?.visible) this.renderMenuInfo();
  }

  private renderMoney(money: number): void {
    this.moneyText.setText(`${money} 文`);
  }

  private renderHotbar(): void {
    const slots = inventory.entries();
    const selectedSeed = hotbar.selectedSeedItemId;
    const selectedFert = hotbar.selectedFertilizerItemId;

    for (let i = 0; i < INVENTORY_SLOTS; i += 1) {
      const rect = this.slotRects[i];
      const swatch = this.slotSwatches[i];
      const label = this.slotLabels[i];
      const count = this.slotCounts[i];
      const icon = this.slotIcons[i];
      const slot = slots[i];

      if (!slot) {
        rect.setFillStyle(SLOT_BG_EMPTY, 0.5);
        rect.setStrokeStyle(1, SLOT_STROKE, 0.45);
        swatch.setVisible(false);
        icon.setVisible(false);
        label.setText('');
        label.setColor(UI.font.onDark);
        count.setText('');
        continue;
      }

      const item = ITEM_BY_ID.get(slot.itemId);
      const isSeed = item?.kind === 'seed';
      const isSelected =
        (selectedSeed !== null && slot.itemId === selectedSeed) ||
        (selectedFert !== null && slot.itemId === selectedFert);

      rect.setFillStyle(isSelected ? UI.colors.slotSelected : SLOT_BG_IDLE, 0.95);
      rect.setStrokeStyle(
        isSelected ? 2 : 1,
        isSelected ? SLOT_STROKE_SELECTED : SLOT_STROKE,
        isSelected ? 1 : 0.9,
      );

      // 作物种子 / 成品有专属插画图标：格内上半显示图标，不再铺纯色块；
      // 鱼饵、鱼、物资、采集与加工品没有专属图，回落种子绿 / 收成金色块。
      const iconKey = item ? this.cropIconKey(item) : null;
      if (iconKey && this.textures.exists(iconKey)) {
        icon.setTexture(iconKey);
        icon.setVisible(true);
        swatch.setVisible(false);
      } else {
        icon.setVisible(false);
        // 种子用深绿、收成用金黄：与地块上成熟作物的颜色形成呼应
        swatch.setFillStyle(isSeed ? SWATCH_SEED : SWATCH_PRODUCE);
        swatch.setVisible(true);
      }

      label.setText(item?.name ?? slot.itemId);
      // 优质 / 极品收成名称着银 / 金色，普通档沿用热栏默认亮色
      label.setColor(qualityTextColor(slot.itemId) ?? UI.font.onDark);
      count.setText(String(slot.count));
    }

    // 待播种子不再画在顶栏（顶栏只留季节与钱）—— 它在菜单头部显示。
    // 换了种子时若菜单正开着，一并刷新
    if (this.menuPanel?.visible) this.renderMenuInfo();
  }

  /** 物品对应的插画图标 key；未收录物品（鱼饵 / 鱼 / 其余物资采集加工品）返回 null（回落色块） */
  private cropIconKey(item: ItemConfig): string | null {
    const itemArt = ITEM_ART[item.id];
    if (itemArt) return itemArt.key;
    if (item.kind === 'seed') return SEED_ART[item.cropId]?.key ?? null;
    if (item.kind === 'produce' && /^C\d{2}$/.test(item.cropId)) {
      return PRODUCE_ART[item.cropId]?.key ?? null;
    }
    return null;
  }

  /**
   * 摊位打开时禁用底部的点击。
   * 用 `input.enabled` 而非重新 setInteractive —— 后者会重复叠加监听器，
   * 表现为「点一次按钮触发两次」，是这类开关最容易踩的坑。
   */
  private setBottomInteractive(enabled: boolean): void {
    for (const obj of this.clickables) {
      if (obj.input) obj.input.enabled = enabled;
    }
  }

  private showMessage(text: string, kind: 'info' | 'success' | 'warn', ttlMs = 2200): void {
    const color = kind === 'success' ? '#a5d6a7' : kind === 'warn' ? '#ffcc80' : '#ffffff';

    this.messageText.setText(text);
    this.messageText.setColor(color);
    this.messageText.setAlpha(1);
    this.messageText.setVisible(true);

    this.messageTween?.remove();
    // 淡到**完全消失**（原来停在 alpha 0.3）。这条提示压在背包上方，
    // 长期留一层半透明文字会一直挡着那一格 —— 玩家看到背包里少了东西、
    // 又被一句残影糊住，读起来像显示 bug。淡出后还要 setVisible(false)，
    // 否则不可见但仍参与布局与命中。
    this.messageTween = this.tweens.add({
      targets: this.messageText,
      alpha: 0,
      delay: ttlMs,
      duration: 600,
      ease: 'Quad.easeIn',
      onComplete: () => this.messageText.setVisible(false),
    });
  }
}
