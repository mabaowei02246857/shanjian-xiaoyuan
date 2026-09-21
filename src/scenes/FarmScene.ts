import Phaser from 'phaser';

import { bus } from '../bus';
import {
  FONT_FAMILY,
  GRID_ORIGIN_Y,
  TILE,
  TITLE_Y,
  VIEW_WIDTH,
  WORLD_HEIGHT,
} from '../config';
import { advanceOneDay, economy, farm, hotbar, loadOrStartNew, saveNow, time } from '../context';
import { CROP_BY_ID } from '../data/crops';
import type { ToolId } from '../data/tools';
import type { SeasonColors } from '../data/seasons';
import { SEASONS } from '../data/seasons';
import { getStage } from '../systems/cropSystem';
import { DEBRIS_REWARD } from '../systems/farmSystem';
import { PLAYER_SPAWN, playerPos } from '../session';
import type { CropStage } from '../types/game';
import type { Facing, ToolKind } from './art';
import {
  makeCropTextures,
  makeFarmerTextures,
  makeGrassTexture,
  makeNpcTextures,
  makeRockTexture,
  makeSceneryTextures,
  makeSoilTexture,
  makeToolTextures,
  makeWeedTexture,
} from './art';
import { addText, applyRenderScale } from './renderScale';

// ---------------------------------------------------------------------------
// 绘制参数
// ---------------------------------------------------------------------------

const GRID_W = farm.width * TILE;
const ORIGIN_X = (VIEW_WIDTH - GRID_W) / 2;

/**
 * 大地图的分区（世界格坐标，一格 = TILE 像素）。
 *
 * 一张可滚动的大地图 = 院子（上半）+ 屋内（下半），相机跟随角色滚动 ——
 * 而不是两个场景互相切换。选择大地图而不是多地图的理由：
 * 邻居、地块、杂物全在同一个坐标系里，点击/距离/存档逻辑全部沿用，
 * 出门的「传送」只是把角色挪两个格子，心智和实现都最简单。
 */
/** 农田格 → 世界格的偏移：ORIGIN_X=144 → 第 3 列，GRID_ORIGIN_Y=96 → 第 2 行 */
const FARM_TILE_X = ORIGIN_X / TILE;
const FARM_TILE_Y = GRID_ORIGIN_Y / TILE;
/** 院里的门垫（农舍门前）。踩上去进屋。放第 10 行：再往下会被底部 HUD 挡住 */
const DOOR_YARD = { x: 17, y: 10 };
/** 屋内的门口（北墙缺口）。踩出去到院子 */
const DOOR_ROOM = { x: 10, y: 17 };

// 光标色。角色与作物的配色统一在 art.ts 的 PALETTE 里，
// 那里也说明了「作物状态色不随节气变」的理由。
const COLOR_CURSOR = 0xffd54f;

// 渲染深度：装饰 < 地块底色 < 土壤颗粒 < 作物 < 光标 < 邻居 < 角色
const DEPTH_SCENERY = -1;
const DEPTH_SOIL = 0;
const DEPTH_GRAIN = 1;
const DEPTH_CROP = 2;
const DEPTH_CURSOR = 5;
const DEPTH_NPC = 8;
const DEPTH_PLAYER = 10;

/**
 * 三位邻居在农田里的站位。
 *
 * 都放在最后一行 —— 视觉上他们像站在田埂上看你干活，
 * 而不是插在田中间挡住能种的地。占用三个格子是可接受的代价：
 * 玩家点这三个格子是与他们说话，而不是锄地。
 */
const NPC_SPOTS: ReadonlyArray<{ npcId: string; col: number; row: number }> = [
  { npcId: 'N01', col: 1, row: 8 }, // 陈伯
  { npcId: 'N03', col: 7, row: 8 }, // 小满
  { npcId: 'N02', col: 12, row: 8 }, // 阿云
];

/**
 * 树木随节气变化的染色值（tint 是乘法，所以白色 = 原色）。
 * 夏天保持本来的绿，入秋后逐档转黄 —— 与整体的节气色温同向变化，
 * 否则「一片金色的田野中央立着一棵翠绿的树」会很出戏。
 */
const TREE_TINTS = [
  0xffffff, // 芒种
  0xf6ffe6, // 夏至
  0xf8f8d8, // 小暑
  0xf4ecb4, // 大暑
  0xf2e08e, // 立秋
  0xf0d478, // 处暑
  0xeecb70, // 白露
  0xefc257, // 秋分
];

/** 换季颜色过渡时长（ms）。太短感觉不到「换季」，太长则玩家点下一天时被动画拖住 */
const SEASON_TRANSITION_MS = 900;

/**
 * 主场景：地图、角色与地块交互。
 *
 * 注意本场景现在只做两件事 —— 把玩家操作翻译成事件、把事件渲染成画面。
 * 第 2 周把地块状态与动作执行搬进了系统层（FarmSystem），
 * 因此本文件里不再出现任何状态迁移代码，只有「读状态、画出来」。
 * 这不是重构洁癖：搬走之后，「五种状态的非法迁移被明确拒绝」才有地方可测。
 */
export class FarmScene extends Phaser.Scene {
  /** 地块底色（随节气变色） */
  /** 地块土色矩形。未锄地时整块隐藏 —— 露出底下的全屏草地 */
  private soilRects: Phaser.GameObjects.Rectangle[][] = [];
  /** 叠在底色之上的颗粒质感（不随节气变色，见 art.ts 的说明） */
  private soilGrains: Phaser.GameObjects.Image[][] = [];
  private cropSprites: Phaser.GameObjects.Image[][] = [];
  /** 杂物精灵（杂草/石块），key = "col,row" */
  private debrisSprites = new Map<string, Phaser.GameObjects.Image>();

  private player!: Phaser.GameObjects.Image;
  private cursor!: Phaser.GameObjects.Rectangle;

  /** 程序化生成的纹理键（运行时生成，不是打包进来的图片） */
  private farmerKeys!: Record<Facing, string>;
  /** 每种作物的各阶段纹理：cropId → stage → key */
  private cropKeys!: Record<string, Record<CropStage, string>>;
  private toolKeys!: Record<ToolKind, string>;
  private npcKeys!: Record<string, string>;
  /** 站位查找表："col,row" → npcId。点击时先查它，命中就是聊天而不是农活 */
  private readonly npcAt = new Map<string, string>();
  /** 左侧那棵树：换季时会染黄，所以需要留引用 */
  private sceneryTree!: Phaser.GameObjects.Image;

  /** 角色所在的世界格（一格 = TILE 像素）。院子与屋内共用这张大地图 */
  private tx = 0;
  private ty = 0;
  /** 朝向。除了驱动贴图，Space 键操作「面前一格」也要用它 */
  private facing: 'up' | 'down' | 'left' | 'right' = 'down';
  /** 当前手持的农具。工具栏（UIScene）切换时经事件总线同步过来 */
  private tool: ToolId = 'hoe';
  private moving = false;

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;

  private unsubscribers: Array<() => void> = [];

  // ---- 节气色彩系统的场景侧状态 ----
  /** 颜色过渡的起点节气 */
  private colorFrom = 0;
  /** 颜色过渡的终点节气（= 当前节气） */
  private colorTo = 0;
  /** 过渡进度，1 表示已完成（初始就是这个值：开局不做过渡，直接落到当前节气色） */
  private colorMix = 1;

  constructor() {
    super('FarmScene');
  }

  create(): void {
    // 画布后备缓冲是设计尺寸的 RENDER_SCALE 倍，先把相机缩放回设计空间
    applyRenderScale(this);

    // 开局：有存档就接着玩，没有就新开一局并发放初始种子
    const mode = loadOrStartNew();

    // 角色位置随存档往返；旧档/非法位置回出生点（自己屋里）
    this.tx = playerPos.x;
    this.ty = playerPos.y;
    if (!this.walkable(this.tx, this.ty)) {
      this.tx = PLAYER_SPAWN.x;
      this.ty = PLAYER_SPAWN.y;
    }

    // 节气色彩系统：背景与土壤色由当前节气决定（读档开局直接落到该节气色）
    this.colorFrom = time.currentSeasonIndex;
    this.colorTo = time.currentSeasonIndex;
    this.cameras.main.setBackgroundColor(SEASONS[time.currentSeasonIndex].colors.sky);

    // 程序化生成角色与作物的纹理（幂等：已存在则直接复用，重复进场景不会重复生成）
    this.farmerKeys = makeFarmerTextures(this);
    this.cropKeys = makeCropTextures(this);
    this.toolKeys = makeToolTextures(this);

    this.drawTitle();
    this.createScenery();
    this.createGround();
    this.createRoom();
    this.createGrid();
    this.createDebris();
    this.createNpcs();
    this.createCursor();
    this.createPlayer();
    this.bindInput();

    // 大地图：相机限定在世界范围内、跟随角色滚动。
    // 相机跟随 + 角色在世界里的位置，让「出门」表现为镜头平滑滚过院子，
    // 而不是一次场景切换 —— 世界感由此而来。
    this.cameras.main.setBounds(0, 0, VIEW_WIDTH, WORLD_HEIGHT);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.snapCamera();

    // UIScene 与主场景并行运行，使 HUD 不随摄像机滚动（立项文档 5.2）
    this.scene.launch('UIScene');
    // 音效场景并行运行，只订阅事件、不参与渲染
    this.scene.launch('SfxScene');

    this.updateCursor();
    this.refreshAllPlots();

    if (mode === 'loaded') {
      bus.emit('ui:message', { text: `接着第 ${time.currentDay} 日继续`, kind: 'info' });
    } else {
      // 场景化引导：以场景内的可操作提示替代教程弹窗（交互设计决策 D1）。
      // 初始设在房间内部 —— 第一句话就告诉玩家「往哪走、去干嘛」。
      bus.emit('hint:shown', {
        hintId: 'first-till',
        x: Math.floor(farm.width / 2),
        y: Math.floor(farm.height / 2),
        day: time.currentDay,
      });
      bus.emit('ui:message', { text: '新的一天从家里开始 —— 走出房门，到院子里锄地', kind: 'info' });
    }

    // 工具栏切换种子后，把选择结果反映到光标描边上
    this.unsubscribers.push(
      bus.on('selection:changed', () => this.updateCursor()),
      // 手持农具切换（UIScene 的工具条 / 数字键 / 测试探针都发这一个事件）
      bus.on('tool:changed', (p) => {
        this.tool = p.tool;
      }),
      // 时间推进：换季走颜色过渡，同季也要重绘地块（作物生长/枯萎状态变了）
      bus.on('time:changed', (p) => {
        if (p.seasonIndex !== this.colorTo) {
          this.transitionSeasonColors(p.seasonIndex);
        } else {
          this.refreshAllPlots();
        }
      }),
      // 摊位开合：冻结 / 恢复本场景输入
      bus.on('shop:opened', () => this.setFarmInputEnabled(false)),
      bus.on('shop:closed', () => this.setFarmInputEnabled(true)),
      // 对话开合：同理。否则对话框底下的地块仍会响应点击
      bus.on('dialogue:opened', () => this.setFarmInputEnabled(false)),
      bus.on('dialogue:closed', () => this.setFarmInputEnabled(true)),
      // 清档重开：整块地图回到初始状态，需要整体重绘
      bus.on('game:restarted', () => {
        // 角色回到出生点（自己屋里）—— startNewGame 已重置 playerPos
        this.setTile(playerPos.x, playerPos.y, 'down');
        this.updateCursor();
        // 重开回到第 1 日（芒种）：环境色直接归位，不做过渡 ——
        // 清档本来就是状态归零，再播一段「换季动画」反而误导
        this.colorFrom = time.currentSeasonIndex;
        this.colorTo = time.currentSeasonIndex;
        this.colorMix = 1;
        this.cameras.main.setBackgroundColor(SEASONS[time.currentSeasonIndex].colors.sky);
        this.applyTreeTint();
        this.refreshAllPlots();
      }),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
    });
  }

  update(_time: number, delta: number): void {
    // 自动计时驱动：把每帧的现实流逝时间喂给时间系统。
    // 时间系统内部判定「是否该进入下一天」并广播 time:changed，
    // 本场景随后在下方的事件订阅里收到通知、重绘地块（见 create 里的
    // time:changed 订阅 —— 换季走颜色过渡，同季只重绘）。
    // 注意 tick 必须放在移动处理之前、且不因 moving 提前 return 而跳过，
    // 否则玩家按住方向键移动时，自动计时会暂停。
    time.tick(delta);

    if (this.moving) return;

    const left = this.cursors.left.isDown || this.keyA.isDown;
    const right = this.cursors.right.isDown || this.keyD.isDown;
    const up = this.cursors.up.isDown || this.keyW.isDown;
    const down = this.cursors.down.isDown || this.keyS.isDown;
    if (!left && !right && !up && !down) return;

    const nextX = this.tx + (right ? 1 : left ? -1 : 0);
    const nextY = this.ty + (down ? 1 : up ? -1 : 0);
    if (nextX === this.tx && nextY === this.ty) return;
    // 可走判定取代此前的「钳制在农田网格内」—— 大地图上还有屋内与门口
    if (!this.walkable(nextX, nextY)) return;

    this.tx = nextX;
    this.ty = nextY;

    // 先定朝向再走：横向优先（斜向按键时不至于出现「朝上却往右走」的错位感）
    if (left) this.face('left');
    else if (right) this.face('right');
    else if (up) this.face('up');
    else if (down) this.face('down');

    this.movePlayer();
  }

  // -------------------------------------------------------------------------
  // 绘制
  // -------------------------------------------------------------------------

  private drawTitle(): void {
    addText(this, ORIGIN_X, TITLE_Y, '山间小院', {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: '#e8f5e9',
    }).setDepth(1);

    addText(this, ORIGIN_X + 96, TITLE_Y + 38, '方向键 / WASD 移动 · 点击地块操作 · Space 操作当前格 · E 找货郎 · 数字键换工具', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#9ccc9c',
    }).setDepth(1);
  }

  /**
   * 环境装饰：左侧一棵树、右侧一间农舍。
   *
   * 只放在网格两侧的留白里 —— 网格中每一格都要能点击（锄地/播种），
   * 装饰若压上去就会挡住操作。两侧空档本来就是留白，正好承载它们，
   * 画面也从此不再是一张「悬在空背景里的网格」。
   */
  /**
   * 地面：整屏平铺草地纹理，替代深色的纯色背景。
   *
   * 为什么放在最底层铺满：之前天空（sky）是深色、农田是土色，两者反差大，
   * 显得农田像「浮在虚空里的棋盘」。草地铺满后，农田与周围连成一片，
   * 视觉上「这是一处山间院落」的归属感更强。
   * 大地图后铺满整个世界（院子 + 屋外四周）—— 屋内的地板由 createRoom 另画。
   */
  private createGround(): void {
    const grassKey = makeGrassTexture(this);
    const grass = this.add
      .tileSprite(VIEW_WIDTH / 2, WORLD_HEIGHT / 2, VIEW_WIDTH, WORLD_HEIGHT, grassKey)
      .setDepth(DEPTH_SCENERY - 1);
    // 草地随节气轻微染黄（tint 乘法，夏绿→秋黄），与节气色温同向
    grass.setTint(TREE_TINTS[time.currentSeasonIndex]);
  }

  /**
   * 房间内部（世界下半区）。
   *
   * 「初始设在房间内部，出房间换到小院」—— 一天的开始有自己的屋子，
   * 这是农场游戏「家」的感觉的来源。房间与院子在同一张世界大地图上，
   * 门口一格踩上去即传送（useDoor），相机跟着滚过去。
   *
   * 布局（世界格坐标）：屋内可走 x 5..14 / y 18..24；
   * 北墙在第 17 行、第 10 列开门口；家什全画在可走区之外/贴边，不挡路。
   */
  private createRoom(): void {
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);

    // 墙（包围屋内可走区）
    g.fillStyle(0x5d4a33);
    g.fillRect(192, 816, 576, 48); // 北墙（第 17 行）
    g.fillRect(192, 864, 48, 384); // 西墙
    g.fillRect(720, 864, 48, 384); // 东墙
    g.fillRect(192, 1232, 576, 48); // 南墙

    // 地板（木地板：底色 + 拼缝）
    g.fillStyle(0x8a6a45);
    g.fillRect(240, 864, 480, 368);
    g.lineStyle(1, 0x74593a, 1);
    for (let y = 912; y < 1232; y += 48) {
      g.lineBetween(240, y, 720, y);
    }
    for (let x = 288; x < 720; x += 96) {
      g.lineBetween(x, 864, x, 1232);
    }

    // 门口：北墙在第 10 列开缺口，铺一块亮色门垫（与世界坐标 DOOR_ROOM 对应）
    g.fillStyle(0x8a6a45);
    g.fillRect(480, 816, 48, 48);
    g.fillStyle(0xc9a54a, 0.9);
    g.fillRect(486, 822, 36, 36);

    // 家什：一张床（左）、一张桌（右）、一块地毯（中）
    g.fillStyle(0x7a4a33);
    g.fillRect(252, 880, 96, 144);
    g.fillStyle(0xd9c9a3);
    g.fillRect(258, 886, 84, 132);
    g.fillStyle(0xf0e6d0);
    g.fillRect(258, 886, 84, 34);
    g.fillStyle(0x6f5442);
    g.fillRect(588, 952, 116, 64);
    g.fillStyle(0x8a6a45);
    g.fillRect(594, 958, 104, 52);
    g.fillStyle(0xa45252, 0.45);
    g.fillEllipse(480, 1090, 210, 110);

    addText(this, 504, 900, '出门 → 院子', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#e8dcc0',
    }).setOrigin(0.5, 0).setDepth(DEPTH_SCENERY + 1);

    // 院里的门垫：农舍门前（世界第 17 列、第 10 行，与 DOOR_YARD 对应）
    g.fillStyle(0x7a5a38, 0.9);
    g.fillRect(818, 482, 44, 44);
    g.fillStyle(0xc9a54a, 0.85);
    g.fillRect(824, 488, 32, 32);
    addText(this, 840, 456, '家', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: '#5b3d26',
    }).setOrigin(0.5, 0).setDepth(DEPTH_SCENERY + 1);
  }

  private createScenery(): void {
    const keys = makeSceneryTextures(this);
    const bottom = GRID_ORIGIN_Y + farm.height * TILE;

    this.sceneryTree = this.add
      .image(58, bottom, keys.tree)
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_SCENERY);
    this.add.image(868, bottom, keys.house).setOrigin(0.5, 1).setDepth(DEPTH_SCENERY);

    this.applyTreeTint();
  }

  /** 树的染色跟着节气走（见 TREE_TINTS 的说明） */
  private applyTreeTint(): void {
    if (this.sceneryTree) this.sceneryTree.setTint(TREE_TINTS[time.currentSeasonIndex]);
  }

  /**
   * 把三位邻居放进场景。
   *
   * 此前他们只存在于数据表与关系系统里 —— 玩家玩一整天也见不到一个人，
   * 这是「像 demo 而不像游戏」的主要原因之一。
   */
  private createNpcs(): void {
    this.npcKeys = makeNpcTextures(this);

    for (const spot of NPC_SPOTS) {
      const x = this.cellX(spot.col);
      const y = this.cellY(spot.row);

      // 脚下的影子：让 NPC「站」在地上而不是浮在格子上方
      this.add.ellipse(x, y + 16, 22, 8, 0x000000, 0.16).setDepth(DEPTH_NPC - 0.5);

      this.add
        .image(x, y, this.npcKeys[spot.npcId])
        .setOrigin(0.5, 0.9)
        .setDepth(DEPTH_NPC);

      this.npcAt.set(`${spot.col},${spot.row}`, spot.npcId);
    }
  }

  /**
   * 操作距离：目标格必须在角色身边（含自身）。
   *
   * 修复试玩反馈的 bug：「不论人在哪都可以任意点击种植」—— 此前点击
   * 直接生效，角色位置形同虚设，游戏变成了「点点点」而不是「走到、再做」。
   * 星露谷的同类约束是「工具只作用于面前一格」，这里放宽到九宫格，
   * 配合一键式操作（不用先转身）保持低门槛。
   *
   * 大地图后角色与世界格坐标工作，农田格要先平移到世界格再比距离。
   */
  private isWithinReach(col: number, row: number): boolean {
    return Math.abs(col + FARM_TILE_X - this.tx) <= 1 && Math.abs(row + FARM_TILE_Y - this.ty) <= 1;
  }

  /**
   * 点击一个格子的分流：站着邻居就聊天，否则按地块状态执行农事动作。
   *
   * 分流放在这里而不是给 NPC 单独挂 interactive —— 因为 NPC 精灵压在
   * 地块矩形之上，两个都可点会让「点到谁」取决于深度与命中顺序，
   * 那种行为很难预测。按格子坐标查表是确定的。
   */
  private onCellClicked(col: number, row: number): void {
    // 距离检查对所有交互生效（聊天/清杂物/农活）——
    // 「人到不了就做不了」是这一类游戏空间感的基础
    if (!this.isWithinReach(col, row)) {
      bus.emit('ui:message', { text: '太远了，走过去再操作', kind: 'warn' });
      return;
    }

    const npcId = this.npcAt.get(`${col},${row}`);
    if (npcId) {
      bus.emit('npc:interact', { npcId });
      return;
    }

    // 杂物优先于农活：点击有杂草/石块的格子是「清除」，而不是锄地。
    // 这是低门槛即时反馈 —— 玩家在作物生长的空档也能「捡点东西」。
    const debris = farm.debrisAt(col, row);
    if (debris) {
      this.clearDebris(col, row);
      return;
    }

    this.act(col, row);
  }

  /**
   * 清除一格杂物：给点小钱，让「捡」这件事有即时回报。
   * 钱由经济系统入账（这里调用 economy 的公开接口），并飘一个「+N 文」。
   *
   * 工具门槛：拔杂草用镰刀、搬石头用锄头 —— 「干不同的活用不同的工具」
   * 同样适用于杂活；工具不对时提示该拿哪一件。
   */
  private clearDebris(col: number, row: number): void {
    const kind = farm.debrisAt(col, row);
    if (!kind) return;

    const need: ToolId = kind === 'weed' ? 'sickle' : 'hoe';
    if (this.tool !== need) {
      const hint = need === 'sickle' ? '拔杂草要用镰刀' : '搬石头要用锄头';
      bus.emit('ui:message', { text: `${hint}（工具条切换，或按数字键）`, kind: 'warn' });
      return;
    }

    const cleared = farm.clearDebris(col, row);
    if (!cleared) return;

    const reward = DEBRIS_REWARD[cleared];
    economy.gain(reward);

    // 移除精灵
    const sprite = this.debrisSprites.get(`${col},${row}`);
    if (sprite) {
      sprite.destroy();
      this.debrisSprites.delete(`${col},${row}`);
    }

    // 飘字：+N 文
    this.floatText(col, row, `+${reward} 文`, '#ffd54f');
    this.showTool(need);
    bus.emit('ui:message', {
      text: cleared === 'weed' ? '割掉了一丛杂草' : '搬走了一块石头',
      kind: 'info',
    });
    saveNow();
  }

  private createGrid(): void {
    const soilKey = makeSoilTexture(this);

    for (let row = 0; row < farm.height; row += 1) {
      this.soilRects[row] = [];
      this.soilGrains[row] = [];
      this.cropSprites[row] = [];

      for (let col = 0; col < farm.width; col += 1) {
        const x = this.cellX(col);
        const y = this.cellY(row);

        // 未锄的地：土色矩形与颗粒都隐藏，透出 createGround 铺的全屏草地 ——
        // 整片农田看起来是一片草地，翻过的地才是草地上的「土块」。
        // 注意土色必须是矩形 fill 而不是「颗粒纹理 + tint」：
        // 颗粒纹理只有半透明斑点、没有底色，tint 透明区域等于没上色。
        const soil = this.add.rectangle(x, y, TILE - 3, TILE - 3, 0xffffff);
        soil.setStrokeStyle(1, 0x3d3222, 0.6);
        soil.setDepth(DEPTH_SOIL);
        soil.setVisible(false);

        // 独立的透明交互层：承载点击命中。
        // 不能挂在 soil 上 —— 未锄地时 soil 会 setVisible(false)，
        // 而 Phaser 里隐藏的 interactive 对象不再参与命中判定，
        // 那整块农田就点不动了。交互层始终可见（透明），与土色解耦。
        const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
        hit.setDepth(DEPTH_CURSOR - 1);
        hit.setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => this.onCellClicked(col, row));

        // 颗粒质感只在「已锄地」时显示（叠在土色之上）
        const grain = this.add.image(x, y, soilKey);
        grain.setDepth(DEPTH_GRAIN);
        grain.setVisible(false);

        // 初始纹理只是占位：种子阶段各作物共用形状，取任一作物均可（创建时不可见）
        const crop = this.add.image(x, y, this.cropKeys.C01.seed);
        crop.setDepth(DEPTH_CROP);
        crop.setVisible(false);

        this.soilRects[row][col] = soil;
        this.soilGrains[row][col] = grain;
        this.cropSprites[row][col] = crop;
      }
    }
  }

  /**
   * 把杂物（杂草/石块）画到对应格子上。
   *
   * 杂物独立于地块状态机 —— 它们是「点击清除给点小钱」的低门槛反馈，
   * 让玩家在作物生长的空档有事可做、有东西可捡（星露谷式杂活的核心快感）。
   */
  private createDebris(): void {
    const weedKey = makeWeedTexture(this);
    const rockKey = makeRockTexture(this);

    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        const kind = farm.debrisAt(col, row);
        if (!kind) continue;

        const sprite = this.add
          .image(this.cellX(col), this.cellY(row), kind === 'weed' ? weedKey : rockKey)
          .setDepth(DEPTH_CROP + 1); // 压在作物之上，但低于光标
        this.debrisSprites.set(`${col},${row}`, sprite);
      }
    }
  }

  private createCursor(): void {
    this.cursor = this.add.rectangle(0, 0, TILE - 2, TILE - 2);
    this.cursor.setStrokeStyle(2, COLOR_CURSOR, 0.9);
    this.cursor.setDepth(DEPTH_CURSOR);
  }

  private createPlayer(): void {
    this.player = this.add.image(this.tileCenterX(this.tx), this.tileCenterY(this.ty), this.farmerKeys.down);
    this.player.setDepth(DEPTH_PLAYER);
    // 原点放在脚底附近：角色的「位置」应当是脚踩在格子上。
    // 若用默认的中心原点，换个朝向或改一次纹理高度，人就会看起来浮在半空。
    this.player.setOrigin(0.5, 0.9);
  }

  /**
   * 设置角色朝向。
   * 左右共用一张侧脸纹理、用 flipX 翻转 —— 一张图当两张用，
   * 也避免了左右两张手绘不一致这类问题。
   */
  private face(dir: 'up' | 'down' | 'left' | 'right'): void {
    this.facing = dir;
    if (dir === 'up') this.player.setTexture(this.farmerKeys.up).setFlipX(false);
    else if (dir === 'down') this.player.setTexture(this.farmerKeys.down).setFlipX(false);
    else this.player.setTexture(this.farmerKeys.side).setFlipX(dir === 'left');
  }

  // -------------------------------------------------------------------------
  // 输入
  // -------------------------------------------------------------------------

  private bindInput(): void {
    const kb = this.input.keyboard;
    if (!kb) return;

    this.cursors = kb.createCursorKeys();
    this.keyW = kb.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyS = kb.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    // Space 操作「脚下的格」；站在田埂/屋里时则操作面前一格。
    // 这是键盘玩家的完整操作路径：移动 + Space + 工具条，全程不用碰鼠标。
    kb.on('keydown-SPACE', () => {
      const cell = this.farmCellUnderPlayer() ?? this.farmCellFacing();
      if (cell) this.act(cell.col, cell.row);
    });
    // 说明：这里刻意**不再绑定**远处按键。
    // 「下一天」改由底部工具栏按钮触发（鼠标即可走完全流程），
    // 请求经事件总线回到本场景执行；
    // 「找货郎」改为 E —— 与主流农场游戏（星露谷以 E 作交互键）一致，
    // 且 E 就在 WASD 上方一行，左手不必离开家键区。

    // 网格之外的点击计为无效点击，供 H1 的误操作率指标使用（附录 D）。
    // 注意用 worldX/worldY 而非 x/y：相机被缩放 RENDER_SCALE 倍，
    // x/y 是画布像素，而 isInsideGrid 与所有布局都用世界坐标（设计尺寸）。
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.isInsideGrid(pointer.worldX, pointer.worldY)) {
        bus.emit('ui:mistap', { x: Math.round(pointer.worldX), y: Math.round(pointer.worldY) });
      }
    });

    // 「下一天」按钮由 UIScene 发出请求，经事件总线回到本场景执行
    this.unsubscribers.push(
      bus.on('ui:dayAdvanceRequested', () => this.advanceDay()),
      // 测试专用传送（见 events.ts 的说明）：距离限制上线后，
      // 端到端测试必须先把角色移到目标格旁才能点击操作。
      // 传送同时把相机对准角色，保证测试的点击换算（scroll=0 的院子顶部）稳定
      bus.on('debug:teleport', (p) => {
        const col = Phaser.Math.Clamp(p.col, 0, farm.width - 1);
        const row = Phaser.Math.Clamp(p.row, 0, farm.height - 1);
        this.setTile(FARM_TILE_X + col, FARM_TILE_Y + row, 'down');
      }),
    );
  }

  /**
   * 摊位打开时冻结本场景的输入。
   * 否则摊位面板底下的地块仍会响应点击（Phaser 的输入是按场景分发的，
   * 上层场景挡住画面并挡不住下层场景的命中判定）。
   */
  private setFarmInputEnabled(enabled: boolean): void {
    this.input.enabled = enabled;
    if (this.input.keyboard) this.input.keyboard.enabled = enabled;
  }

  // -------------------------------------------------------------------------
  // 玩法动作 —— 规则全部在系统层，这里只负责转达结果
  // -------------------------------------------------------------------------

  private act(col: number, row: number): void {
    // 工具门槛在系统层判定：工具不对会拿到 ok=false 与一句「该用什么」的提示
    const result = farm.act(col, row, {
      seedItemId: hotbar.selectedSeedItemId,
      tool: this.tool,
    });

    this.refreshPlot(col, row);

    // 收获的即时反馈：一个「+1」飘字向上浮起。
    // 收获是最有成就感的瞬间，光改数值不够，得让眼睛看到「东西到手了」。
    if (result.ok && result.action === 'harvest') {
      this.floatText(col, row, '+1', '#ffd54f');
    }

    // 工具闪现：操作时角色旁亮出对应的农具 ——
    // 回应「没有工具」的反馈，但不改一键式操作的低门槛设计
    if (result.ok) {
      const tool: Partial<Record<typeof result.action, ToolKind>> = {
        till: 'hoe',
        sow: 'pouch',
        water: 'can',
        harvest: 'basket',
      };
      const kind = tool[result.action];
      if (kind) this.showTool(kind);
    }

    // 文案由系统层返回、场景层发送 —— 系统层不决定用什么口吻对玩家说话
    if (result.message) bus.emit('ui:message', result.message);
    if (result.ok) saveNow();
  }

  /** 工具闪现：在角色旁亮出农具，380ms 缩放淡出 */
  private showTool(kind: ToolKind): void {
    const icon = this.add
      .image(this.player.x + 16, this.player.y - 30, this.toolKeys[kind])
      .setDepth(DEPTH_PLAYER + 1)
      .setScale(0.6);

    this.tweens.add({
      targets: icon,
      y: icon.y - 10,
      alpha: 0,
      scale: 1,
      duration: 380,
      ease: 'Cubic.easeOut',
      onComplete: () => icon.destroy(),
    });
  }

  /**
   * 飘字：在格子上方浮起一段文字并淡出。
   * 收获的「+1」、清杂物的「+N 文」都走这里 —— 不打断操作，可连续触发。
   */
  private floatText(col: number, row: number, text: string, color: string): void {
    const x = this.cellX(col);
    const y = this.cellY(row) - TILE * 0.4;

    const label = addText(this, x, y, text, {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color,
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(DEPTH_CURSOR + 1);

    this.tweens.add({
      targets: label,
      y: y - 28,
      alpha: 0,
      duration: 550,
      ease: 'Cubic.easeOut',
      onComplete: () => label.destroy(),
    });
  }

  /**
   * 推进一日。
   *
   * 状态变更与提示文案都在 session.advanceOneDay 里（按钮也是调它），
   * 本方法只负责场景侧的收尾 —— 把推进后的地块状态重绘一遍。
   * 这样「推进一日」无论从按钮还是从其它入口触发，行为与文案都一致。
   */
  private advanceDay(): void {
    advanceOneDay();
    this.refreshAllPlots();
  }

  // -------------------------------------------------------------------------
  // 渲染刷新
  // -------------------------------------------------------------------------

  /** 两份节气色按 mix 插值。mix=1 时结果即终点色，与「无过渡」代码路径统一 */
  private mixedColors(): SeasonColors {
    const from = SEASONS[this.colorFrom].colors;
    const to = SEASONS[this.colorTo].colors;
    const t = this.colorMix;
    if (t >= 1 || this.colorFrom === this.colorTo) return to;
    return {
      sky: this.lerpColor(from.sky, to.sky, t),
      soilRaw: this.lerpColor(from.soilRaw, to.soilRaw, t),
      soilTilled: this.lerpColor(from.soilTilled, to.soilTilled, t),
      soilWet: this.lerpColor(from.soilWet, to.soilWet, t),
    };
  }

  private lerpColor(a: number, b: number, t: number): number {
    const ar = (a >> 16) & 255;
    const ag = (a >> 8) & 255;
    const ab = a & 255;
    const br = (b >> 16) & 255;
    const bg = (b >> 8) & 255;
    const bb = b & 255;
    return (
      (Math.round(ar + (br - ar) * t) << 16) |
      (Math.round(ag + (bg - ag) * t) << 8) |
      Math.round(ab + (bb - ab) * t)
    );
  }

  /**
   * 换季过渡：背景与全部土壤色在 SEASON_TRANSITION_MS 内从旧节气插值到新节气。
   * 每帧对 126 块地 setFillStyle 的开销可忽略；不做这个的话，换季只剩顶栏文字
   * 在变，「节气色彩系统」就名存实亡。
   */
  private transitionSeasonColors(targetIndex: number): void {
    this.colorFrom = this.colorTo;
    this.colorTo = targetIndex;
    this.colorMix = 0;
    // 树的染色直接切到新节气：tint 与底色走两条插值反而会显得不同步，
    // 而它色相变化本就比大面积的背景慢，直接切换看不出来
    this.applyTreeTint();

    // tween 一个哑对象而不是场景实例：Phaser 对任意数字属性都能插值，
    // 但让 tween 直接改写 this 上的字段属于隐式耦合，哑对象一眼能看懂归属
    const driver = { t: 0 };
    this.tweens.add({
      targets: driver,
      t: 1,
      duration: SEASON_TRANSITION_MS,
      ease: 'Sine.easeInOut',
      onUpdate: () => {
        this.colorMix = driver.t;
        this.cameras.main.setBackgroundColor(this.mixedColors().sky);
        this.refreshAllPlots();
      },
    });
  }

  private refreshPlot(col: number, row: number): void {
    const plot = farm.plotAt(col, row);
    const soil = this.soilRects[row][col];
    const colors = this.mixedColors();

    if (!plot.tilled) {
      // 未锄：整块土色矩形隐藏，露出底下的草地
      soil.setVisible(false);
      this.soilGrains[row][col].setVisible(false);
    } else {
      soil.setVisible(true);
      if (plot.wateredDays.includes(time.currentDay)) {
        soil.setFillStyle(colors.soilWet);
      } else {
        soil.setFillStyle(colors.soilTilled);
      }
      // 颗粒只在已锄地显示 —— 翻过的土才该有颗粒感
      this.soilGrains[row][col].setVisible(true);
    }

    this.renderCrop(col, row);
  }

  private refreshAllPlots(): void {
    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        this.refreshPlot(col, row);
      }
    }
  }

  private renderCrop(col: number, row: number): void {
    const plot = farm.plotAt(col, row);
    const sprite = this.cropSprites[row][col];

    if (plot.cropId === null || plot.plantedDay === null) {
      sprite.setVisible(false);
      return;
    }

    const crop = CROP_BY_ID.get(plot.cropId);
    if (!crop) {
      sprite.setVisible(false);
      return;
    }

    const stage = getStage(crop, plot.plantedDay, plot.wateredDays, time.currentDay);

    // 形状与果实色随作物、轮廓随阶段变化：一眼认出「这块种的是什么、长到哪了」
    sprite.setVisible(true);
    sprite.setTexture(this.cropKeys[plot.cropId][stage]);
    sprite.setPosition(this.cellX(col), this.cellY(row));
    sprite.setAlpha(stage === 'wilted' ? 0.8 : 1);
  }

  private movePlayer(): void {
    this.moving = true;
    this.tweens.add({
      targets: this.player,
      x: this.tileCenterX(this.tx),
      y: this.tileCenterY(this.ty),
      duration: 110,
      onComplete: () => {
        this.moving = false;
        // 位置随存档往返：每走一步就记下来（真正的落盘发生在随后的 saveNow 里）
        playerPos.x = this.tx;
        playerPos.y = this.ty;
        // 走到门口：进屋 / 出院。传送放在「到达」之后，
        // 走上门垫的那一步先播完，再被送到另一头
        const onYardDoor = this.tx === DOOR_YARD.x && this.ty === DOOR_YARD.y;
        const onRoomDoor = this.tx === DOOR_ROOM.x && this.ty === DOOR_ROOM.y;
        if (onYardDoor) this.enterRoom();
        else if (onRoomDoor) this.exitRoom();
      },
    });
    this.updateCursor();
  }

  /**
   * 两扇门：院里的门垫 ↔ 屋内的门口。
   *
   * 到达点刻意**不是**门格本身 —— 否则落地即在门上，转身判定会让
   * 「出门立即又被传送回家」。到达点在门的旁边，想回去再走一步。
   */
  private enterRoom(): void {
    this.setTile(DOOR_ROOM.x, DOOR_ROOM.y + 1, 'up');
    bus.emit('ui:message', { text: '回到屋里。再走上门槛就出去', kind: 'info' });
    saveNow();
  }

  private exitRoom(): void {
    this.setTile(DOOR_YARD.x, DOOR_YARD.y - 1, 'down');
    bus.emit('ui:message', { text: '来到院子里。地块就在眼前', kind: 'info' });
    saveNow();
  }
  // -------------------------------------------------------------------------
  // 大地图：可走判定、传送与坐标换算
  // -------------------------------------------------------------------------

  /** 院子（含农田四周一圈）与屋内可走；两扇门单独放行 */
  private walkable(x: number, y: number): boolean {
    if (x === DOOR_YARD.x && y === DOOR_YARD.y) return true;
    if (x === DOOR_ROOM.x && y === DOOR_ROOM.y) return true;
    const inYard = x >= 2 && x <= 17 && y >= 2 && y <= 12;
    const inRoom = x >= 5 && x <= 14 && y >= 18 && y <= 24;
    return inYard || inRoom;
  }

  /** 直接把角色放到某个世界格（传送 / 重开 / 读档后落位），并对准相机 */
  private setTile(x: number, y: number, dir: 'up' | 'down' | 'left' | 'right'): void {
    this.tx = x;
    this.ty = y;
    this.facing = dir;
    this.face(dir);
    this.player.setPosition(this.tileCenterX(x), this.tileCenterY(y));
    playerPos.x = x;
    playerPos.y = y;
    this.moving = false;
    this.snapCamera();
    this.updateCursor();
  }

  /** 相机立即对准角色（跟随的 lerp 平时负责平滑，这里用于传送后的确定性落位） */
  private snapCamera(): void {
    this.cameras.main.centerOn(this.player.x, this.player.y);
  }

  /** 世界格中心的世界像素坐标 */
  private tileCenterX(x: number): number {
    return (x + 0.5) * TILE;
  }

  private tileCenterY(y: number): number {
    return (y + 0.5) * TILE;
  }

  /** 角色脚下的农田格；站在田埂/屋里时为 null */
  private farmCellUnderPlayer(): { col: number; row: number } | null {
    const col = this.tx - FARM_TILE_X;
    const row = this.ty - FARM_TILE_Y;
    return farm.isInside(col, row) ? { col, row } : null;
  }

  /** 角色面前（按朝向）的农田格 */
  private farmCellFacing(): { col: number; row: number } | null {
    const dx = this.facing === 'left' ? -1 : this.facing === 'right' ? 1 : 0;
    const dy = this.facing === 'up' ? -1 : this.facing === 'down' ? 1 : 0;
    const col = this.tx + dx - FARM_TILE_X;
    const row = this.ty + dy - FARM_TILE_Y;
    return farm.isInside(col, row) ? { col, row } : null;
  }

  private updateCursor(): void {
    // 光标跟着角色走：在农田里就是脚下格，在田埂上就是面前格，
    // 在屋里则收进角色脚下（它只是个视觉提示，屋里没有可操作的格子）
    const cell = this.farmCellUnderPlayer() ?? this.farmCellFacing();
    const x = cell ? this.cellX(cell.col) : this.player.x;
    const y = cell ? this.cellY(cell.row) : this.player.y;
    this.cursor.setPosition(x, y);
    // 未选到种子时把光标描边转成警示色，让「没有种子」这件事在场景里可见
    const noSeed = hotbar.selectedSeedItemId === null;
    this.cursor.setStrokeStyle(2, noSeed ? 0xff8a65 : COLOR_CURSOR, noSeed ? 0.65 : 0.9);
  }

  // -------------------------------------------------------------------------
  // 工具
  // -------------------------------------------------------------------------

  private cellX(col: number): number {
    return ORIGIN_X + col * TILE + TILE / 2;
  }

  private cellY(row: number): number {
    return GRID_ORIGIN_Y + row * TILE + TILE / 2;
  }

  private isInsideGrid(x: number, y: number): boolean {
    return (
      x >= ORIGIN_X &&
      x <= ORIGIN_X + GRID_W &&
      y >= GRID_ORIGIN_Y &&
      y <= GRID_ORIGIN_Y + farm.height * TILE
    );
  }
}
