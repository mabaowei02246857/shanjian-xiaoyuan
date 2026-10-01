import Phaser from 'phaser';

import { bus } from '../bus';
import {
  FONT_FAMILY,
  GRID_ORIGIN_Y,
  HOTBAR_SLOT,
  HUD_BAR_HEIGHT,
  MESSAGE_Y,
  TILE,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config';
import { onViewportChange, viewportHeight, viewportWidth } from '../layout';
import { DOORS, NPC_SPOTS, ORIGIN_X, REGIONS, REGION_BANDS, regionAtPlayer } from '../data/worldMap';
import { HELP_SECTIONS } from '../data/help';
import { playerPos } from '../session';
import { audio, craft, economy, flags, hotbar, inventory, relation, restartGame, time, upgrades } from '../context';
import { RECIPES } from '../data/recipes';
import { AUDIO_CHANNELS, CHANNEL_LABELS, formatVolume } from '../systems/audioSettings';
import type { AudioChannel } from '../systems/audioSettings';
import { ITEM_BY_ID } from '../data/items';
import { NPCS } from '../data/npcs';
import { SEASONS, TOTAL_DAYS } from '../data/seasons';
import { TOOLS, type ToolId } from '../data/tools';
import { judgeFestival } from '../systems/festivalSystem';
import { FARM_COLS, FARM_ROWS } from '../systems/farmSystem';
import { INVENTORY_SLOTS } from '../systems/inventorySystem';
import { SPEED_OPTIONS } from '../systems/timeSystem';
import type { TimeSpeedMinutes } from '../systems/timeSystem';
import { makeToolTextures } from './art';
import {
  BUTTON_W,
  SLOT_CENTER_Y,
  dayButtonX,
  restartButtonX,
  shopButtonX,
  slotCenterX,
} from './bottomBarLayout';
import { addText, applyRenderScale } from './renderScale';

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

const BAR_BG = 0x111a12;
const SLOT_BG = 0x1d2a1c;
const SLOT_BG_EMPTY = 0x162016;
const SLOT_STROKE = 0x3c523a;
const SLOT_STROKE_SELECTED = 0xffd54f;
const SWATCH_SEED = 0x2e7d32;
const SWATCH_PRODUCE = 0xf9a825;
const COLOR_PANEL_UI = 0x1a2417;

/**
 * 小地图（需求 15）的屏幕位置与缩放。
 *
 * 世界 1600×2688 → 取宽 80px，scale = 80/1600 = 0.05，高 134px；放在右上角顶栏之下。
 * 缩放必须按**世界宽度**算：以前按 960 算，那是旧世界宽度，
 * 世界加宽后按旧值画出来的小地图只有西边三分之二，东侧新地全在地图外。
 */
const MINIMAP_W = 80;
const MINIMAP_SCALE = MINIMAP_W / WORLD_WIDTH;
const MINIMAP = {
  x: VIEW_WIDTH - 92,
  y: 54,
  w: MINIMAP_W,
  // 高度由同一份缩放推出，世界再改宽度时这里自动跟上
  h: Math.round(MINIMAP_SCALE * WORLD_HEIGHT),
  scale: MINIMAP_SCALE,
};

/** 工具栏整体宽度与按钮位置统一由 bottomBarLayout 提供 —— 测试也从那里读，
 *  避免界面改了而测试还在按旧坐标点，静默失效。 */

export class UIScene extends Phaser.Scene {
  private seasonText!: Phaser.GameObjects.Text;
  private dayText!: Phaser.GameObjects.Text;
  private moneyText!: Phaser.GameObjects.Text;
  private seedText!: Phaser.GameObjects.Text;
  private messageText!: Phaser.GameObjects.Text;
  private messageTween?: Phaser.Tweens.Tween;

  /** 流速按钮（H3 自变量入口） */
  private speedText!: Phaser.GameObjects.Text;
  /** 自动计时的当日进度条（前景，随进度伸缩） */
  private dayProgressBar!: Phaser.GameObjects.Rectangle;
  /** 顶栏下的常驻目标提示（丰收宴三项条件进度） */
  private goalText!: Phaser.GameObjects.Text;

  private slotRects: Phaser.GameObjects.Rectangle[] = [];
  private slotSwatches: Phaser.GameObjects.Rectangle[] = [];
  private slotLabels: Phaser.GameObjects.Text[] = [];
  private slotCounts: Phaser.GameObjects.Text[] = [];
  /** 需要随摊位开合整体禁用的一批可点对象 */
  private clickables: Phaser.GameObjects.Rectangle[] = [];

  // ---- 制造面板（需求 13）----
  private craftPanel?: Phaser.GameObjects.Container;
  private craftRows: Array<{
    id: string;
    cost: Phaser.GameObjects.Text;
    button: Phaser.GameObjects.Rectangle;
    buttonLabel: Phaser.GameObjects.Text;
  }> = [];

  // ---- 音量设置面板（需求 9）----
  private volumePanel?: Phaser.GameObjects.Container;
  private volumeTexts = new Map<AudioChannel, Phaser.GameObjects.Text>();

  // ---- 小地图（需求 15）----
  private minimapPlayer?: Phaser.GameObjects.Arc;
  /** 右上角的「山间小院 · 某区域」标签（「一屏一区」后的所在地提示） */
  private regionText!: Phaser.GameObjects.Text;
  /** 上一次写进去的区域名，用来避免每帧 setText（那会重建文字纹理） */
  private regionLabel = '';

  // ---- 工具条（左侧竖排：干不同的活用不同的工具） ----
  private toolRects: Phaser.GameObjects.Rectangle[] = [];
  private selectedTool: ToolId = 'hoe';

  // ---- 操作说明面板（H，或点顶栏的「说明」）----
  /** 压暗全屏的遮罩，点它即关闭 */
  private helpMask!: Phaser.GameObjects.Rectangle;
  private helpPanel!: Phaser.GameObjects.Container;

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
  private anchors: Array<{ obj: { x: number }; x0: number; mode: 'right' | 'center' }> = [];

  /** 需要跟着视口拉伸宽度的横条（顶栏底、当日进度条） */
  private stretchy: Array<{ obj: Phaser.GameObjects.Rectangle; h: number }> = [];

  /**
   * 需要**重新求值**而不是简单平移的对象，例如底部工具栏。
   *
   * 为什么不能也走 anchor：`slotCenterX()` / `dayButtonX()` 内部已经按视口居中过了，
   * 再套一层「居中平移」等于把位移算两遍 —— 按钮会整体向右多偏 delta/2。
   * 症状是「地块点得中、按钮全都点不中」，因为地块在 FarmScene（不受影响）。
   * 这类对象登记成「重算」而不是「平移」，位置永远等于布局函数的返回值。
   */
  private respace: Array<() => void> = [];

  /** 把一个对象登记为「贴右边」或「水平居中」 */
  private anchor<T extends { x: number }>(obj: T, mode: 'right' | 'center'): T {
    this.anchors.push({ obj, x0: obj.x, mode });
    return obj;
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

  /** 按当前视口宽度重排界面 */
  private relayout(): void {
    const delta = viewportWidth() - VIEW_WIDTH;
    for (const a of this.anchors) {
      a.obj.x = a.x0 + (a.mode === 'right' ? delta : delta / 2);
    }
    for (const s of this.stretchy) {
      s.obj.setSize(viewportWidth(), s.h);
    }
    for (const fn of this.respace) fn();
  }

  constructor() {
    super('UIScene');
  }

  create(): void {
    applyRenderScale(this);
    this.scene.bringToTop();

    this.createTopBar();
    this.createGoalBar();
    this.createMessage();
    this.createHotbar();
    this.createToolBar();
    this.createMinimap();
    this.createVolumeControl();
    this.createCraftPanel();
    this.createHelpPanel();
    this.createSpeedControl();
    this.bindShortcuts();

    // 先按当前视口摆一次，再订阅后续变化
    this.relayout();
    this.unsubscribers.push(onViewportChange(() => this.relayout()));

    // 只订阅，不反向调用场景层 —— 层间通信全部经由事件总线
    this.unsubscribers.push(
      bus.on('time:changed', (p) => this.renderTime(p.day, p.seasonIndex)),
      bus.on('time:speedChanged', (p) => this.renderSpeed(p.speed)),
      bus.on('money:changed', (p) => this.renderMoney(p.money)),
      bus.on('ui:message', (p) => this.showMessage(p.text, p.kind)),
      bus.on('inventory:changed', () => this.renderHotbar()),
      bus.on('selection:changed', () => this.renderHotbar()),
      bus.on('audio:volumeChanged', () => this.renderVolumePanel()),
      bus.on('inventory:changed', () => this.renderCraftPanel()),
      bus.on('craft:done', () => {
        this.renderCraftPanel();
        this.renderHotbar();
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
      bus.on('game:restarted', () => this.renderGoal()),
      bus.on('shop:opened', () => this.setBottomInteractive(false)),
      bus.on('shop:closed', () => this.setBottomInteractive(true)),
      // 点击场景里的邻居 → 开对话框。对话框是界面层的东西，
      // 与摊位一样收在本场景里启停，场景层只负责告诉我们「点了谁」
      bus.on('npc:interact', (p) => this.openDialogue(p.npcId)),
      // 秋分终局：开结算；结算里点「重开」则清档重开
      bus.on('festival:begin', () => this.openFestival()),
      bus.on('festival:restart', () => {
        this.scene.stop('FestivalScene');
        restartGame();
      }),
    );

    // UIScene 启动晚于 FarmScene 的首次广播，这里按当前状态补一次初始渲染
    this.renderTime(time.currentDay, time.currentSeasonIndex);
    this.renderSpeed(time.speed);
    this.renderMoney(economy.money);
    this.renderHotbar();

    // 读档/刷新时若已站在秋分（第 40 日），直接把丰收宴结算补出来。
    // 否则玩家若在推进到第 40 天的那一刻不在屏幕前（自动计时会自己走完），
    // 结算就永远错过了 —— 而第 40 天再点「下一天」只会被 isFinalDay 拦住。
    if (time.currentDay >= TOTAL_DAYS) this.openFestival();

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
    this.updateMinimap();
  }

  /** 流速按钮 + 当日进度条（H3 自变量的界面入口） */
  private createSpeedControl(): void {
    // 流速按钮：放在日期与「待播」之间，点击循环 6 → 12 → 24
    const cx = 470;
    const rect = this.add.rectangle(cx, 20, 96, 22, SLOT_BG, 0.95);
    rect.setStrokeStyle(1, SLOT_STROKE, 0.8);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', () => this.cycleSpeed());
    this.clickables.push(rect);

    this.speedText = addText(this, cx, 20, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: '#a5d6a7',
    }).setOrigin(0.5, 0.5);

    // 当日进度条：顶栏底部一条 2px 细线，填满即自动进入下一天
    const barY = HUD_BAR_HEIGHT - 1;
    // 底槽（进度为空时可见的暗线）与前进度条都要横贯整个视口
    this.stretch(this.add.rectangle(0, barY, VIEW_WIDTH, 2, 0x000000, 0.35).setOrigin(0, 0.5));
    this.dayProgressBar = this.stretch(
      this.add.rectangle(0, barY, VIEW_WIDTH, 2, 0x8bc34a, 0.7).setOrigin(0, 0.5),
    );
  }

  /** 循环切换流速，并落到 UI 上 */
  private cycleSpeed(): void {
    const idx = SPEED_OPTIONS.indexOf(time.speed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] as TimeSpeedMinutes;
    time.setSpeed(next);
    // setSpeed 会广播 time:speedChanged，renderSpeed 随之更新文字
    this.showMessage(`时间流速：${next} 分钟 / 游戏日`, 'info');
  }

  private renderSpeed(speed: number): void {
    this.speedText.setText(`${speed}分/日`);
  }

  private createTopBar(): void {
    // 顶栏刻意做成**半透明**：玩家走到屏幕最上面一行时，角色正处在顶栏后面。
    // 不透明的话那里看起来就是「走到一半被人盖住了」，而半透明时角色仍透得出来，
    // 「已经到达边界」这件事才成立 —— 这也是把可走区铺到区域边界的前提
    this.stretch(this.add.rectangle(0, 0, VIEW_WIDTH, HUD_BAR_HEIGHT, BAR_BG, 0.68).setOrigin(0, 0));

    this.seasonText = addText(this, 20, 14, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '17px',
      color: '#e8f5e9',
    });

    this.dayText = addText(this, 196, 17, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: '#9ccc9c',
    });

    this.seedText = this.anchor(
      addText(this, VIEW_WIDTH - 132, 16, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: '#b9d6b0',
      }).setOrigin(1, 0),
      'right',
    );

    this.moneyText = this.anchor(
      addText(this, VIEW_WIDTH - 20, 15, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        color: '#ffd54f',
      }).setOrigin(1, 0),
      'right',
    );
  }

  /**
   * 顶栏下的常驻目标提示：丰收宴三项条件的一行进度。
   *
   * 这是「成就感」的锚点 —— 玩家随时知道「我离办成丰收宴还差什么」，
   * 而不是闷头种地、不知道自己在为什么忙。文案刻意精炼成一行，
   * 具体缺口在秋分结算里才完整展开。
   */
  private createGoalBar(): void {
    // 目标提示与操作说明都在农田外框下方（顶部横带留给「家」的场景绘制）
    // 目标行紧贴网格下沿（外框底 = 96 + 13×32 = 512），
    // 给下面的提示条（MESSAGE_Y=532）让路 —— 两行都在工具栏上方
    this.goalText = addText(this, 150, 514, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: '#cfe3cd',
    }).setOrigin(0, 0);
    this.renderGoal();
  }

  /** 由当前状态重算目标提示，订阅各相关事件后会自动刷新 */
  private renderGoal(): void {
    const r = judgeFestival(inventory, relation, flags.waterwheel, NPCS.map((n) => n.id));
    const done = r.requirements.filter((x) => x.met).length;

    // 只留「几项达成」。
    //
    // 原本这一行是三段逐项进度拼起来的长句（「丰收宴 0/3 · 0/30（白菜 0） · 未达成 · 未修」），
    // 夹在网格下沿与提示条之间，每次收获都会闪一下。它回答的问题（具体还差什么）
    // 其实只在临近秋分时才需要 —— 那一段完整条件已经收进操作说明（H）里。
    // 常驻的这一个数回答的是更常用的问题：**我离办成还差几件事**。
    this.goalText.setText(done === 3 ? '丰收宴已就绪 —— 秋分见' : `丰收宴 ${done}/3`);
  }

  // -------------------------------------------------------------------------
  // 提示条
  // -------------------------------------------------------------------------

  private createMessage(): void {
    this.messageText = this.anchor(
      addText(this, VIEW_WIDTH / 2, MESSAGE_Y, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#ffffff',
        backgroundColor: '#0d140bcc',
        padding: { x: 14, y: 7 },
      }).setOrigin(0.5, 0),
      'center',
    );

    // 文本为空时 Phaser 仍会绘制 backgroundColor，因此先隐藏，有消息时再显示
    this.messageText.setVisible(false);
  }

  // -------------------------------------------------------------------------
  // 底部工具栏与操作按钮
  // -------------------------------------------------------------------------

  private createHotbar(): void {
    for (let i = 0; i < INVENTORY_SLOTS; i += 1) {
      const cx = slotCenterX(i);

      // 位置一律由 slotCenterX(i) 现算 —— 它内部已按视口居中，
      // 因此这里只能登记为「重算」，不能再套平移锚点（会算两遍，见 respace 的注释）
      const rect = this.respace1(
        this.add.rectangle(cx, SLOT_CENTER_Y, HOTBAR_SLOT, HOTBAR_SLOT, SLOT_BG, 0.92),
        () => slotCenterX(i),
      );
      rect.setStrokeStyle(1, SLOT_STROKE, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => this.onSlotClicked(i));

      // 色块在文字之上、背景之下：用颜色一眼区分种子与收成
      const swatch = this.respace1(
        this.add.rectangle(cx, SLOT_CENTER_Y - 15, HOTBAR_SLOT - 20, 8, SWATCH_SEED).setVisible(false),
        () => slotCenterX(i),
      );

      const label = this.respace1(
        addText(this, cx, SLOT_CENTER_Y + 2, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: '#dfeedd',
          align: 'center',
        }).setOrigin(0.5, 0.5),
        () => slotCenterX(i),
      );

      const count = this.respace1(
        addText(this, cx + HOTBAR_SLOT / 2 - 5, SLOT_CENTER_Y + 15, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#ffd54f',
        }).setOrigin(1, 0.5),
        () => slotCenterX(i) + HOTBAR_SLOT / 2 - 5,
      );

      this.slotRects[i] = rect;
      this.slotSwatches[i] = swatch;
      this.slotLabels[i] = label;
      this.slotCounts[i] = count;
      this.clickables.push(rect);
    }

    // 「下一天」放在最靠近工具栏处 —— 三个按钮里它最常点
    this.clickables.push(
      this.createButton(dayButtonX, '下一天', () => bus.emit('ui:dayAdvanceRequested', {})),
      this.createButton(shopButtonX, '货郎 E', () => this.toggleShop()),
      this.createButton(restartButtonX, '清档重开', () => {
        restartGame();
        this.showMessage('已清档，重新开始', 'warn');
      }),
    );
  }

  /**
   * 工具条（左侧竖排五格）。
   *
   * 「干不同的活用不同的工具」—— 工具不对，系统层会拒绝动作并提示该用哪件。
   * 排列即快捷键顺序（1–5），格子上角标数字；选中格金色描边。
   * 放左侧竖排而不是底部横排：底部横排已被背包（8 格）与三个按钮占满，
   * 再挤一行会破坏指向时间模型定下的格距；左侧 144px 留白正好容纳一列。
   */
  private createToolBar(): void {
    const icons = makeToolTextures(this);

    // 这里原本挂着一个「工具」小标签，已删。理由：工具条的形态（竖排格子 +
    // 数字角标 + 选中描边）本身已经说明它是工具条，那两个字只是在画面左上角
    // 多占一行噪声。判据见 data/help.ts ——「看一次就够的信息进面板」
    const stripTop = 196;

    TOOLS.forEach((tool, i) => {
      const cy = stripTop + 20 + i * 46;

      const rect = this.add.rectangle(26, cy, 40, 40, SLOT_BG, 0.92);
      rect.setStrokeStyle(1, SLOT_STROKE, 0.9);
      rect.setInteractive({ useHandCursor: true });
      rect.on('pointerdown', () => this.selectTool(tool.id));

      this.add.image(26, cy, icons[tool.id]).setScale(1.35);

      // 快捷键角标：让「按数字键换工具」可被发现，而不是藏在说明书里
      addText(this, 12, cy - 13, String(i + 1), {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#ffd54f',
      }).setOrigin(0.5, 0.5);

      this.toolRects[i] = rect;
      this.clickables.push(rect);
    });

    this.renderToolSelection();
  }

  /**
   * 制造面板（需求 13）：顶栏「制造」按钮（或按 C）打开。
   *
   * 每一行显示配方的材料需求与当前库存，材料够了按钮才亮 —— 玩家一眼知道
   * 「还差什么」，而不是点了才被告知。材料本身来自清理杂物（见 farmSystem）。
   */
  private createCraftPanel(): void {
    const btnX = 596;
    const btn = this.anchor(this.add.rectangle(btnX, 22, 76, 24, SLOT_BG, 0.92), 'right');
    btn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    btn.setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => this.toggleCraftPanel());
    this.anchor(
      addText(this, btnX, 22, '制造 C', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dfeedd',
      }).setOrigin(0.5, 0.5),
      'right',
    );

    // 面板整体登记为「贴右边」：它的按钮在顶栏右侧，面板跟着按钮走。
    // 容器自身的 x 从 0 起算、子对象用绝对坐标，所以位移量直接加在容器上即可
    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'right');
    const px = 400;
    const py = 44;
    const pw = 330;
    const rowH = 54;

    const bg = this.add.rectangle(px, py, pw, 24 + rowH * RECIPES.length, COLOR_PANEL_UI, 0.97).setOrigin(0, 0);
    bg.setStrokeStyle(1, SLOT_STROKE, 0.9);
    panel.add(bg);
    panel.add(addText(this, px + 12, py + 6, '制造 · 用杂物里捡到的材料', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#9ccc9c',
    }));

    RECIPES.forEach((recipe, i) => {
      const ry = py + 26 + i * rowH;
      panel.add(addText(this, px + 12, ry, recipe.name, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#ffe9a8',
      }));
      panel.add(addText(this, px + 12, ry + 17, recipe.desc, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#8fae88',
      }));

      const cost = addText(this, px + 12, ry + 32, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#cfe3cd',
      });
      panel.add(cost);

      const bw = 62;
      const bx = px + pw - bw / 2 - 10;
      const by = ry + 20;
      const button = this.add.rectangle(bx, by, bw, 24, SLOT_BG_EMPTY, 0.95);
      button.setStrokeStyle(1, SLOT_STROKE, 0.9);
      button.setInteractive({ useHandCursor: true });
      button.on('pointerdown', () => this.doCraft(recipe.id));
      panel.add(button);

      const buttonLabel = addText(this, bx, by, '制造', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dfeedd',
      }).setOrigin(0.5, 0.5);
      panel.add(buttonLabel);

      this.craftRows.push({ id: recipe.id, cost, button, buttonLabel });
    });

    this.craftPanel = panel;
    this.renderCraftPanel();
  }

  private toggleCraftPanel(): void {
    if (!this.craftPanel) return;
    const next = !this.craftPanel.visible;
    this.craftPanel.setVisible(next);
    if (next) this.renderCraftPanel();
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
    // 顶栏入口。音量(512) / 制造(596) / 说明(680) 排成一行贴着顶栏右侧
    const btnX = 680;
    const btn = this.anchor(this.add.rectangle(btnX, 22, 76, 24, SLOT_BG, 0.92), 'right');
    btn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    btn.setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => this.toggleHelpPanel());
    // 深度提到遮罩之上：面板开着时它是**关闭入口**，必须点得到、看得到。
    // ⚠️ 矩形和文字要**一起**提 —— 只提矩形的话，面板一开文字就沉进遮罩里，
    // 看起来像按钮坏了
    btn.setDepth(210);
    this.anchor(
      addText(this, btnX, 22, '说明 H', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dfeedd',
      })
        .setOrigin(0.5, 0.5)
        .setDepth(210),
      'right',
    );

    // 遮罩压暗全屏，点它即关
    this.helpMask = this.stretch(
      this.add.rectangle(0, 0, VIEW_WIDTH, viewportHeight(), 0x000000, 0.62).setOrigin(0, 0),
    ).setVisible(false);
    this.helpMask.setInteractive({ useHandCursor: true });
    this.helpMask.on('pointerdown', () => this.toggleHelpPanel(false));

    const pw = 620;
    const lineH = 17;
    const headH = 30;

    // 高度按内容算，而不是写死 —— 增删条目时不必回来同步数字
    let inner = 0;
    for (const s of HELP_SECTIONS) inner += 22 + s.rows.length * lineH + 6;
    const ph = headH + inner + 16;

    const px = VIEW_WIDTH / 2 - pw / 2;
    const py = Math.max(HUD_BAR_HEIGHT + 8, (viewportHeight() - ph) / 2);

    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'center');
    panel.setDepth(200);

    const bg = this.add.rectangle(px, py, pw, ph, 0x101a0e, 0.96).setOrigin(0, 0);
    bg.setStrokeStyle(1, 0x8fae88, 0.85);
    panel.add(bg);

    panel.add(
      addText(this, px + 16, py + 8, '操作说明', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#e8f5e9',
      }),
    );
    panel.add(
      addText(this, px + pw - 16, py + 12, '按 H 或点面板外收起', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#8fae88',
      }).setOrigin(1, 0),
    );

    let y = py + headH;
    for (const sec of HELP_SECTIONS) {
      panel.add(
        addText(this, px + 16, y, sec.title, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#a5d6a7',
        }),
      );
      y += 20;

      for (const row of sec.rows) {
        panel.add(
          addText(this, px + 22, y, row.keys, {
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            color: '#ffe9a8',
          }),
        );
        panel.add(
          addText(this, px + 132, y, row.what, {
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            color: '#dfeedd',
          }),
        );
        y += lineH;
      }
      y += 6;
    }

    this.helpPanel = panel;
  }

  /** 开合说明面板。传值则为显式设置，不传则取反 */
  toggleHelpPanel(open?: boolean): void {
    const next = open ?? !this.helpPanel.visible;
    if (next === this.helpPanel.visible) return;

    this.helpPanel.setVisible(next);
    this.helpMask.setVisible(next);
    // 遮罩跟着面板走：后开的那个要压在上面，否则关掉再开时会被别的面板盖住
    if (next) this.helpPanel.setDepth(200);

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

      row.cost.setText(
        recipe.cost
          .map((c) => {
            const have = inventory.countOf(c.itemId);
            const name = c.itemId === 'material:fiber' ? '纤维' : c.itemId === 'material:stone' ? '石料' : c.itemId === 'material:wood' ? '木料' : '材料';
            return `${name} ${have}/${c.qty}`;
          })
          .join('  '),
      );
      row.cost.setColor(check.ok ? '#a5d6a7' : '#e8a87c');

      const usable = check.ok && !done;
      row.button.setFillStyle(usable ? SLOT_BG : SLOT_BG_EMPTY, usable ? 1 : 0.6);
      row.buttonLabel.setText(done ? '已完成' : '制造');
      row.buttonLabel.setColor(usable ? '#dfeedd' : '#6f7f6c');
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
    const btnX = 512;
    const btn = this.anchor(this.add.rectangle(btnX, 22, 76, 24, SLOT_BG, 0.92), 'right');
    btn.setStrokeStyle(1, SLOT_STROKE, 0.9);
    btn.setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => this.toggleVolumePanel());
    this.anchor(
      addText(this, btnX, 22, '音量', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dfeedd',
      }).setOrigin(0.5, 0.5),
      'right',
    );

    const panel = this.anchor(this.add.container(0, 0).setVisible(false), 'right');
    const px = 470;
    const py = 44;
    const pw = 300;
    const rowH = 30;

    const bg = this.add.rectangle(px, py, pw, 26 + rowH * AUDIO_CHANNELS.length, COLOR_PANEL_UI, 0.97).setOrigin(0, 0);
    bg.setStrokeStyle(1, SLOT_STROKE, 0.9);
    panel.add(bg);

    AUDIO_CHANNELS.forEach((ch, i) => {
      const y = py + 20 + i * rowH;
      panel.add(addText(this, px + 14, y - 7, CHANNEL_LABELS[ch], {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dfeedd',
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
          color: '#dfeedd',
        }).setOrigin(0.5, 0.5));
      };

      mkBtn(px + 150, '−', -1);
      mkBtn(px + 182, '＋', 1);

      const val = addText(this, px + pw - 46, y - 7, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#ffd54f',
      });
      panel.add(val);
      this.volumeTexts.set(ch, val);
    });

    panel.add(addText(this, px + 14, py + 14 + rowH * AUDIO_CHANNELS.length - 4, '调完点「音量」收起', {
      fontFamily: FONT_FAMILY,
      fontSize: '10px',
      color: '#7d9a76',
    }));

    this.volumePanel = panel;
    this.renderVolumePanel();
  }

  private toggleVolumePanel(): void {
    if (!this.volumePanel) return;
    const next = !this.volumePanel.visible;
    this.volumePanel.setVisible(next);
    if (next) this.renderVolumePanel();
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
    // 整块小地图放进一个容器，位置从 (0,0) 起算 ——
    // 这样「贴右边缘」只需要移动容器，不必把里面每个坐标都重算一遍
    // 贴右边缘：位移量是 delta（不是 delta/2）—— 小地图要靠到屏幕右边，不是居中
    const box = this.anchor(this.add.container(MINIMAP.x, MINIMAP.y), 'right');
    const g = this.add.graphics();
    box.add(g);

    // 底板与边框
    g.fillStyle(0x101a0e, 0.72);
    g.fillRect(-3, -3, w + 6, h + 6);
    g.lineStyle(1, 0x8fae88, 0.7);
    g.strokeRect(-0.5, -0.5, w + 1, h + 1);

    // 四个区域的色带。**用 REGION_BANDS 而不是手写数字** ——
    // 区域的划分与高度是变过的（这次就从 4×672 改成了 4×640），
    // 手写的数字不会跟着变，小地图于是画成一张与现实对不上的图，
    // 而画面上看不出任何异常，只是「位置好像有点偏」
    const bandColor: Record<string, number> = {
      yard: 0x5b7a4a,
      room: 0x6b5238,
      village: 0x7d6a3a,
      river: 0x2f6f8f,
    };
    for (const b of REGION_BANDS) {
      g.fillStyle(bandColor[b.id] ?? 0x5b7a4a, 0.95);
      g.fillRect(0, b.from * scale, w, (b.to - b.from) * scale);
    }

    // 自家农田：按**世界坐标**画（ORIGIN_X），不是按视口居中 ——
    // 世界加宽后两者不再相等，按视口居中画出来的农田会偏到东边去
    const gridW = FARM_COLS * TILE;
    g.fillStyle(0x8a6a45, 0.9);
    g.fillRect(ORIGIN_X * scale, GRID_ORIGIN_Y * scale, gridW * scale, FARM_ROWS * TILE * scale);

    // 门 / 路牌（金点）与邻居（蓝点）
    g.fillStyle(0xffd54f, 1);
    for (const d of DOORS) {
      g.fillRect((d.at.x + 0.5) * TILE * scale - 1, (d.at.y + 0.5) * TILE * scale - 1, 3, 3);
    }
    g.fillStyle(0x9ed4ea, 1);
    for (const spot of NPC_SPOTS) {
      g.fillCircle((spot.x + 0.5) * TILE * scale, (spot.y + 0.5) * TILE * scale, 1.6);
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
      color: '#cfe3c6',
    }).setOrigin(1, 0);
    box.add(this.regionText);
    this.updateMinimap();
  }

  /** 每帧把玩家点挪到当前世界位置（只改两个坐标，开销可忽略） */
  private updateMinimap(): void {
    if (!this.minimapPlayer) return;
    // 容器内的相对坐标（容器自己负责贴右边缘）
    this.minimapPlayer.setPosition(
      (playerPos.x + 0.5) * TILE * MINIMAP.scale,
      (playerPos.y + 0.5) * TILE * MINIMAP.scale,
    );

    // 区域名跟着玩家走。**直接由 playerPos 推出，不另设一个「当前区域」状态** ——
    // 两份状态就要同步，而这份标签是最不需要独立状态的东西
    const region = playerPos.y * TILE;
    const spec = REGIONS[regionAtPlayer(region)];
    if (spec.name !== this.regionLabel) {
      this.regionLabel = spec.name;
      this.regionText.setText(`山间小院 · ${spec.name}`);
    }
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
      rect.setStrokeStyle(
        selected ? 2 : 1,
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

    const rect = this.respace1(
      this.add.rectangle(centerX(), SLOT_CENTER_Y, BUTTON_W, HOTBAR_SLOT, SLOT_BG, 0.92),
      centerX,
    );
    rect.setStrokeStyle(1, SLOT_STROKE, 0.9);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', onClick);

    this.respace1(
      addText(this, centerX(), SLOT_CENTER_Y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#dfeedd',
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
  private bindShortcuts(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    kb.on('keydown-E', () => this.toggleShop());
    // C 打开制造面板（需求 13）
    kb.on('keydown-C', () => this.toggleCraftPanel());
    // H 开合操作说明。界面上原本散落的说明文字都收进了那里（见 data/help.ts）
    kb.on('keydown-H', () => this.toggleHelpPanel());
    // F10 开合埋点指标面板（流程表 5.6）。
    // 刻意不做成工具栏按钮：面板是给主持人看的仪表盘，出现在被试的界面上
    // 不只是干扰，还会直接泄露四张任务卡的内容 —— 任务三的测试就废了
    kb.on('keydown-F10', () => this.toggleMetrics());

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
    if (this.scene.isActive('MetricsScene')) this.scene.stop('MetricsScene');
    else this.scene.launch('MetricsScene');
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
    hotbar.select(slot.itemId);
  }

  // -------------------------------------------------------------------------
  // 渲染
  // -------------------------------------------------------------------------

  private renderTime(day: number, seasonIndex: number): void {
    const season = SEASONS[seasonIndex];
    this.seasonText.setText(`${season.name} · ${season.palette}`);
    // 只取节气起始日：完整区间（「6 月 5 日 — 20 日」）在顶栏会压到流速按钮，
    // 区间末日在节气说明里不再重要 —— 玩家关心的是「今天第几日、在哪个节气」
    const from = season.dateRange.split('—')[0].trim();
    this.dayText.setText(`第 ${day} / ${TOTAL_DAYS} 日 · ${from}`);
  }

  private renderMoney(money: number): void {
    this.moneyText.setText(`${money} 文`);
  }

  private renderHotbar(): void {
    const slots = inventory.entries();
    const selected = hotbar.selectedSeedItemId;

    for (let i = 0; i < INVENTORY_SLOTS; i += 1) {
      const rect = this.slotRects[i];
      const swatch = this.slotSwatches[i];
      const label = this.slotLabels[i];
      const count = this.slotCounts[i];
      const slot = slots[i];

      if (!slot) {
        rect.setFillStyle(SLOT_BG_EMPTY, 0.5);
        rect.setStrokeStyle(1, SLOT_STROKE, 0.45);
        swatch.setVisible(false);
        label.setText('');
        count.setText('');
        continue;
      }

      const item = ITEM_BY_ID.get(slot.itemId);
      const isSeed = item?.kind === 'seed';
      const isSelected = selected !== null && slot.itemId === selected;

      rect.setFillStyle(SLOT_BG, 0.95);
      rect.setStrokeStyle(
        isSelected ? 2 : 1,
        isSelected ? SLOT_STROKE_SELECTED : SLOT_STROKE,
        isSelected ? 1 : 0.9,
      );

      // 种子用深绿、收成用金黄：与地块上成熟作物的颜色形成呼应
      swatch.setFillStyle(isSeed ? SWATCH_SEED : SWATCH_PRODUCE);
      swatch.setVisible(true);

      label.setText(item?.name ?? slot.itemId);
      count.setText(String(slot.count));
    }

    const sel = selected ? ITEM_BY_ID.get(selected) : undefined;
    this.seedText.setText(sel ? `待播：${sel.name}` : '待播：无种子');
    this.seedText.setColor(sel ? '#b9d6b0' : '#ff8a65');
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

  private showMessage(text: string, kind: 'info' | 'success' | 'warn'): void {
    const color = kind === 'success' ? '#a5d6a7' : kind === 'warn' ? '#ffcc80' : '#ffffff';

    this.messageText.setText(text);
    this.messageText.setColor(color);
    this.messageText.setAlpha(1);
    this.messageText.setVisible(true);

    this.messageTween?.remove();
    this.messageTween = this.tweens.add({
      targets: this.messageText,
      alpha: 0.3,
      delay: 2200,
      duration: 600,
    });
  }
}
