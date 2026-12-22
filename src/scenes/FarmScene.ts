import Phaser from 'phaser';

import { bus } from '../bus';
import {
  FONT_FAMILY,
  GRID_ORIGIN_Y,
  TILE,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config';
import {
  currentZoom,
  getZoom,
  onViewportChange,
  stepZoom,
  viewportHeight,
  viewportWidth,
} from '../layout';
import { advanceOneDay, addFeedToTrough, animal, enterSlot, feedAnimalsFromTrough, feeder, facility, farm, fishJournal, hotbar, inventory, npcSchedule, startupBoot, saveNow, story, time, weather, world } from '../context';
import { FACILITIES, type Facility } from '../data/facilities';
import { TINY_FARM_SHEET } from '../data/assets';
import { HUD_BOTTOM_H } from './bottomBarLayout';
import { CROP_BY_ID } from '../data/crops';
import { openingNodeOfAct, storyNodeById } from '../data/story';
import { passiveFactor } from '../data/skills';
import { NPCS } from '../data/npcs';
import { BAIT_ID, FISH_ID, ITEM_BY_ID } from '../data/items';
import { moodVisual, type SpeciesId } from '../data/animals';
import { FISHING_TOOL, TOOLS_BY_ID, type ToolId } from '../data/tools';
import {
  CAST_CHARGE_MS,
  CAST_FAR,
  CAST_MID,
  GOOD_RADIUS,
  PERFECT_RADIUS,
  biteDelayMs,
  castAttractsFish,
  castQuality,
  castZone,
  createTension,
  pickFish,
  tensionConfigFor,
  tensionStep,
  tensionZoneCenter,
  tensionZoneWidth,
  type CastQuality,
  type TensionConfig,
  type TensionState,
} from '../systems/fishingSystem';
import { fishCandidates } from '../data/fish';
import {
  DOORS,
  DOOR_ROOM,
  DOOR_YARD,
  FARM_TILE_X,
  FARM_TILE_Y,
  LIVESTOCK_RECT,
  LIVESTOCK_BARN_RECTS,
  LIVESTOCK_PEN_GATE,
  CAVE_RECT,
  DOCK_RECT,
  VILLAGE_STALL_RECT,
  NEIGHBOR_ROOMS,
  ORCHARD_RECT,
  ORIGIN_X as FARM_ORIGIN_X,
  REGION_HEIGHT,
  VILLAGE_HOUSE_BASE_Y,
  WOODS_RECT,
  WORKSHOP_RECT,
  NPC_SCHEDULE_SPOTS,
  NPC_SPOTS,
  QUEST_BOARD,
  DELIVERY_BOX,
  RIVERBANK_RECT,
  ROOM_RECT,
  WATER_RECT,
  FIELD_PIXEL_RECT,
  FIELD_PLOT_TILE,
  gridOfPixel,
  isInteriorCell,
  isWalkableTile,
  regionAtPlayer,
  regionFirstRow,
  regionOfRow,
  regionTop,
  REGIONS,
} from '../data/worldMap';
import type { RegionId } from '../data/worldMap';
import {
  DOOR_AUTO_CLOSE_MS,
  DOOR_PORTALS,
  DOOR_PRESS_SETTLE_MS,
  EXIT_PORTALS,
  doorGrip,
  exitPressure,
  type DoorPortalSpec,
  type ExitPortalSpec,
} from '../data/portals';
import type { SeasonColors } from '../data/seasons';
import { SEASONS } from '../data/seasons';
import type { WeatherType } from '../data/weather';
import { collectCoopNestEgg, coopEggNestCount, coopHenCount, coopNestYield, flags } from '../session';
import { getStage } from '../systems/cropSystem';
import { DEBRIS_MATERIAL } from '../systems/farmSystem';
import { upgrades } from '../session';
import { PLAYER_SPAWN, playerPos } from '../session';
import type { CropStage, DebrisKind } from '../types/game';
import type { FarmerParts, ToolKind } from './art';
import {
  makeBranchTexture,
  makeCropTextures,
  FARMER_H,
  FARMER_W,
  makeFarmerParts,
  makeGrassTexture,
  makeHouseVariant,
  makeNpcTextures,
  makePickupTextures,
  makeReedTexture,
  makeRockTexture,
  makeSceneryTextures,
  makeSoilTexture,
  makeToolTextures,
  makeWaterTexture,
  makeWaterwheelTexture,
  makeYardStyleTextures,
  YARD_POND_H,
  YARD_POND_W,
  makeWeedTextures,
  resolveWeedTex,
  resolveRockTex,
  resolveBranchTex,
  prepareSheetTexture,
} from './art';
import { addText, applyRenderScale } from './renderScale';
import { PALETTE as ENV, lerpColor } from '../data/palette';
import houseStyleUrl from '../assets/style/house.png?inline';
import oakTreeStyleUrl from '../assets/style/oak-tree.png?inline';
import oakTreeSmallStyleUrl from '../assets/style/oak-tree-small.png?inline';
import bridgeStyleUrl from '../assets/style/bridge.png?inline';
import chickenStyleUrl from '../assets/style/chicken.png?inline';
import cowStyleUrl from '../assets/style/cow.png?inline';
import pigStyleUrl from '../assets/style/pig.png?inline';
import { TOOL_GRIP, TOOL_ICON, TOOL_ICON_LIST } from './art/toolIcons';
import { BODY_ART_LIST } from './art/charArt';
import { DEBRIS_ART_LIST } from './art/debrisArt';
import { CROP_ART_LIST, CROP_ART_PX, PRODUCE_ART_LIST, SEED_ART_LIST } from './art/cropArt';
import { ITEM_ART, ITEM_ART_LIST } from './art/itemArt';
import type { PropArtAsset } from './art/propArt';
import {
  NPC_ART,
  PORTRAIT_ART_LIST,
  PROP_ART_LIST,
  PROP_BARN_CHICKEN,
  PROP_BARN_COW,
  PROP_BARN_PIG,
  PROP_BAMBOO,
  PROP_BED,
  PROP_BOOKSHELF,
  PROP_BRIDGE,
  PROP_CABINET,
  PROP_CAVE_FLOOR,
  PROP_CHICKEN,
  PROP_COW,
  PROP_DOOR_CURTAIN,
  PROP_DOOR_LEAF,
  PROP_EGG,
  PROP_FRAME_CAVE,
  PROP_FRAME_WOOD,
  PROP_HILLSIDE,
  PROP_JAR,
  PROP_NEST,
  PROP_PIG,
  PROP_PLANT,
  PROP_RACK,
  PROP_HAYBALE,
  PROP_SCARECROW,
  PROP_SIDEBOARD,
  PROP_TABLE,
  PROP_TRAY,
  PROP_TREE_OAK,
  PROP_TREE_PINE,
  PROP_WARDROBE,
  PROP_WATERJAR,
  PROP_WATERWHEEL,
  PROP_BAMBOO_BLIND,
  PROP_BUCKET,
  PROP_CUSHION,
  PROP_FIREWOOD,
  PROP_GRAINSTORE,
  PROP_HANG_GARLAND,
  PROP_OILLAMP,
  PROP_RICEJAR,
  PROP_SCROLL,
  PROP_STOOL,
  PROP_TEASERVICE,
  PROP_TEATABLE,
  PROP_BENCH,
  PROP_WOODCHEST,
  PROP_BASKET,
  PROP_WINEJAR,
} from './art/propArt';

// ---------------------------------------------------------------------------
// 绘制参数
// ---------------------------------------------------------------------------

const GRID_W = farm.width * TILE;
// 农田在世界里的位置由 worldMap 定义（不再随视口居中）—— 世界加宽后
// 「视口居中」与「世界坐标」已经不是一回事，两者混用会让农田跟着窗口漂移
const ORIGIN_X = FARM_ORIGIN_X;
const GAME_BACKGROUND = 0x6f8956;

const YARD_TEXTURE = {
  house: 'sjy-style-house',
  oakTree: 'sjy-style-oak-tree',
  oakTreeSmall: 'sjy-style-oak-tree-small',
  bridge: 'sjy-style-bridge',
  chicken: 'sjy-style-chicken',
  cow: 'sjy-style-cow',
  pig: 'sjy-style-pig',
} as const;

/**
 * 院子西侧畜棚区各牲口的固定站位（世界格）。2026-11-24 从村东迁回：
 * 三棚贴着世界西缘上下排开，鸡棚在前、猪棚居中、牛棚在后；东侧 x4..8 是共用走道。
 * 鸡站在蛋窝下方，猪牛站在各自棚前；食槽在鸡群与猪棚之间的空档，从棚前走一步就能放料。
 */
/**
 * 各物种的棚前站位槽位（阶段 3 扩充）：前几位是开局固定位，后面是买动物后补的空位。
 * 槽位都在东侧走道 x5..8，不压棚身、不压蛋窝（y5/6）与公共食槽 (7,9)；
 * 同物种在栏动物按顺序落位，超出槽位数量时叠在最后一格兜底。
 */
const ANIMAL_SPOTS: Readonly<Record<SpeciesId, ReadonlyArray<{ x: number; y: number }>>> = {
  chicken: [
    { x: 5, y: 7 }, { x: 6, y: 7 }, { x: 7, y: 7 },
    { x: 5, y: 8 }, { x: 6, y: 8 }, { x: 7, y: 8 },
    { x: 8, y: 7 }, { x: 8, y: 8 },
  ],
  pig: [
    { x: 6, y: 11 }, { x: 5, y: 11 }, { x: 7, y: 11 },
    { x: 5, y: 12 }, { x: 7, y: 12 },
  ],
  cow: [
    { x: 6, y: 15 }, { x: 5, y: 15 }, { x: 7, y: 15 },
    { x: 5, y: 14 }, { x: 7, y: 14 },
  ],
};

/** 食槽所在格（鸡群与猪棚之间的东侧走道）：鸡猪牛共用，走到槽边点一下就放一份料 */
const TROUGH_CELL = { x: 7, y: 9 } as const;

/**
 * 大地图的分区（世界格坐标，一格 = TILE 像素）。
 *
 * 一张可滚动的大地图 = 院子（上半）+ 屋内（下半），相机跟随角色滚动 ——
 * 而不是两个场景互相切换。选择大地图而不是多地图的理由：
 * 邻居、地块、杂物全在同一个坐标系里，点击/距离/存档逻辑全部沿用，
 * 出门的「传送」只是把角色挪两个格子，心智和实现都最简单。
 */
/**
 * 移动速度（世界像素/秒）。连续移动取代了「每次跳一格」：
 * 170 px/s 约合每秒 5.3 格（TILE=32），转向与贴边可控，长按不会一冲到底。
 */
const MOVE_SPEED = 170;

/**
 * 自家农舍的横向中心（世界像素）。
 *
 * 为什么是「农田中心 + 16」而不是正好居中：屋身贴图里的门洞并不在贴图的
 * 正中，它偏左约 10px（贴图是 70 宽的像素屋，门画在中偏左的位置）。而门洞格
 * 定在 15 列（中心 496），两者差将近半格 —— 2026-11-20 用探针实测过：
 * 门垫画在 (16,2) 时，它落在房子右墙根外侧 48px、还压在屋身里，
 * 玩家其实看不见自己跨过的是什么。把屋子右移 16px 之后，门洞中心
 * （496）正好落在 15 列的中心，门框/门扇就有地方立了。
 */
// 农舍锚点保持原院中心的 x496（第 15.5 列），不跟着农田东移：
// 门洞、门垫、门前石板、屋旁灌木与 HOME_BLOCK 都用这一个世界坐标，
// 农田让出西侧 4 格时只移田、不移家，才不会出现「门和门垫对不上」。
const HOME_CX = 496;

/**
 * 换区过场：**纸页擦过**（2026-11-20 重做，整段替换掉原来的黑场淡入淡出）。
 *
 * 旧做法是「黑幕盖住 → 落位 → 揭开」：560ms 里有一段画面全什么都没有，
 * 玩家只能干等，观感像卡顿，也不像这个宣纸色调的院子该有的转场语言。
 * 新做法把「遮住跳变」交给一张沿横向擦过的纸：
 *   纸从右侧擦进来盖住旧画面 → 全盖住的那一帧落位 → 纸继续左行露出新画面。
 * 视线一直被纸带着走、始终有东西可看，同样看不到跳变，总时长还短了近三成。
 */
const TRANSITION_MS = 400;
/** 纸盖住旧画面的时长（约 42%） */
const WIPE_COVER_MS = Math.round(TRANSITION_MS * 0.42);
/** 纸走出屏幕、露出新画面的时长 */
const WIPE_REVEAL_MS = TRANSITION_MS - WIPE_COVER_MS;
/**
 * 落位的进度点。纸宽 = 1.4 个画框宽、左缘从 +0.7 画框宽走到 -2.1 画框宽，
 * 因此 p∈[0.857, 1.143] 之间画框是**完全盖满**的；取 0.93 落在这一段里，
 * 落位就绝不会被看见（留出容差，免得帧间隔把这一瞬跳过去）。
 */
const WIPE_SWAP_P = 0.93;

/** 走多远算「一步」（世界像素）。TILE=32 时约一格一步，脚步声跟着路程响 */
const STEP_DISTANCE = 30;

/**
 * 挥工具动画时长（ms）。
 *
 * 定 320 是因为它要盖住「一次挥砍」的视觉重量：太短（<200）会像抽搐，
 * 太长（>500）玩家会站在那儿等着动画放完才看到结果。
 * 期间走路摆动自动暂停 —— 一边走一边抡读不出在干什么。
 */
const SWING_MS = 320;
/**
 * 渡口撒网到收网之间的等待（2026-11-20）。
 *
 * 1.8 秒是手感值：短到不用干等，长到能看出「网确实在水里」——
 * 再短就还是「点一下给鱼」，再长会让玩家以为网卡住了。
 */
const NET_WAIT_MS = 1800;

/**
 * 农具要「指向」某个朝向时，在屏幕坐标系里的角度（x 向右为正、y 向下为正）。
 *
 * 注意这是**屏幕**角度，不是人物的像素朝向角：向下操作时目标是屏幕下方，
 * 所以农具要转到 +90°（刃朝下）。人物的三套部件只是换图，与这个角度无关。
 */
const DIR_ANGLE: Record<'up' | 'down' | 'left' | 'right', number> = {
  down: Math.PI / 2,
  up: -Math.PI / 2,
  left: Math.PI,
  right: 0,
};

/**
 * 抛竿落点离岸线的最近 / 最远距离（世界像素）。最远约 4.6 格。
 * 这两个留在场景里而不是 fishingSystem：它们是「画面上的距离」，
 * 与 TILE、河宽绑定；而档位门槛、命中率那些纯数值规则在 fishingSystem。
 */
const CAST_MIN_DIST = 26;
const CAST_MAX_DIST = 148;

// 光标色。角色与作物的配色统一在 art.ts 的 PALETTE 里，
// 那里也说明了「作物状态色不随节气变」的理由。

// 渲染深度：装饰 < 地块底色 < 土壤颗粒 < 作物 < 光标 < 邻居 < 角色
const DEPTH_SCENERY = -1;
// A 方案屏幕固定远景层：在草皮（DEPTH_SCENERY-1）之上、场景装饰之下
const DEPTH_BACKDROP = -1.5;
// 草地暖色叠加层：压在草皮之上、远景远山之下，入秋后透出金黄而不遮作物/土壤
const DEPTH_GROUND_OVERLAY = -1.75;
const DEPTH_SOIL = 0;
const DEPTH_GRAIN = 1;
/** 已锄地的垄沟与外沿轮廓：压在颗粒之上、作物之下 */
const DEPTH_SOIL_EDGE = 1.2;
const DEPTH_CROP = 2;
/** 植株插画显示边长：素材 96px、屏幕上占 1.5 格 —— 32px 原生尺寸会被相机 2 倍放大糊掉 */
const CROP_DISPLAY = TILE * 1.5;
const DEPTH_CURSOR = 5;
const DEPTH_NPC = 8;
/** 林子里可砍的树的显示缩放（2026-10-08 所见即所得）。1.15 会挡住角色，0.92 刚好 */
// 林地可砍树：比原 0.92 放大以符合真实比例，但不过度——1.15+ 树冠会盖住
// 两格、玩家站树后看不见自己，故取 1.18 兼顾放大与可见性。
const TREE_SCALE = 1.18;
/** 铜矿石 AI 插画（96×96）在场景里缩到约 26px 高 */
const ORE_ART_SCALE = 26 / 96;

const DEPTH_PLAYER = 10;

/**
 * 门与出口的美术层级。
 *
 * 必须压在屋身/墙（DEPTH_SCENERY）、土壤纹理与作物/杂物（DEPTH_CROP 2、杂物 3）之上，
 * NPC（DEPTH_NPC 8）与玩家（10）之下 —— 村屋门洞里站着邻居，门帘要在人后面；
 * 玩家走进门洞时又要压住门扇。
 *
 * 2026-11-20 修正：原来门在 DEPTH_SCENERY+3 = 2，比杂物（3）还低，
 * 门前那一格的杂草会整丛盖在门扇上（推门时根本看不清门开没开）。
 */
const DEPTH_DOOR = DEPTH_SCENERY + 5; // = 4：压在杂物之上
/** 出口门框比门再低半层，免得盖住站在门槛上的人；但仍要压在草簇/地砖之上 */
const DEPTH_GATE = DEPTH_SCENERY + 4.5; // = 3.5

/** 蛋的摆放姿态（2026-11-21 主人反馈「不要只是一种摆放形态，可能是歪的」）：
 *  angle 为旋转度数、lift 为蛋整体相对格中心上移像素。直立露沿 / 微歪 / 侧躺混排，
 *  按窝位序号取固定姿态 —— 不随机，读档与截图都稳定。 */
const EGG_POSES: ReadonlyArray<{ angle: number; lift: number }> = [
  { angle: 0, lift: 9 },
  { angle: -16, lift: 8 },
  { angle: 12, lift: 8 },
  { angle: 78, lift: 4 },
  { angle: -28, lift: 7 },
];

/**
 * 一扇门在场景里的样子。
 *
 * 门扇/门帘装在 container 里是为了「绕门轴开」：Graphics 只能绕自己的
 * (0,0) 缩放，绕不到门轴；把每一扇画在 0..宽 的局部坐标、container 摆在
 * 门轴位置，缩 scaleX 就是门轴不动、扇面向门轴收 —— 两扇各往两边开。
 */
interface DoorView {
  spec: DoorPortalSpec;
  /** 左右两扇（自家屋是木板门、村屋是布帘），顺序固定 [左, 右] */
  leaves: Phaser.GameObjects.Container[];
  /** 门前那一小片天光（只有「从屋里往外看」的门才有） */
  light: Phaser.GameObjects.Graphics;
  open: boolean;
  /** 开门的时刻：开之后要留一小段让人看见它开，再允许穿过去 */
  openedAt: number;
}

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
  0xe8a83e, // 秋分
];

/**
 * 草地基底的暖色叠加层（颜色 + 透明度）。
 *
 * 草皮纹理底色是中绿，tint 为乘法叠加：绿通道被压不下去，秋分仍偏橄榄绿，
 * 出不来金黄田野。因此在草皮之上另叠一层半透明暖金矩形，夏初透明度为 0，
 * 入秋后逐档加浓，秋分达到可见的金黄。叠加层在土壤/作物深度之下，不会盖住地块与庄稼。
 */
const GROUND_OVERLAY: ReadonlyArray<{ color: number; alpha: number }> = [
  { color: 0xffffff, alpha: 0 },    // 芒种
  { color: 0xffffff, alpha: 0 },    // 夏至
  { color: 0xffffff, alpha: 0 },    // 小暑
  { color: 0xd8c97a, alpha: 0.05 }, // 大暑：微微转暖
  { color: 0xcab457, alpha: 0.12 }, // 立秋：黄绿
  { color: 0xd9a63f, alpha: 0.20 }, // 处暑：金绿
  { color: 0xe0a13a, alpha: 0.28 }, // 白露：暖金
  { color: 0xe8982c, alpha: 0.36 }, // 秋分：金黄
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
  /**
   * 已锄地的垄沟与外沿轮廓（整片一张 Graphics，按连通块重绘）。
   * 逐格各画一圈边框时，相邻两格之间必然留缝、留两道路边 ——
   * 整片地就成了「一格格瓷砖」；这张图只画块的外沿与跨格的垄沟。
   */
  private tilledEdges?: Phaser.GameObjects.Graphics;
  private cropSprites: Phaser.GameObjects.Image[][] = [];

  // ---- 农田屏的第二块田（2026-11-21）--------------------------------------
  // 与院子地块**分开存一套精灵**：院子用全局 ORIGIN_X/GRID_ORIGIN_Y 定位，
  // 农田在另一屏、另一套像素原点。共用一张表会把两处的坐标混成一套，
  // 于是刷新院子会把农田的画到院子上去。
  /** 农田地块土色矩形 */
  private fieldSoilRects: Phaser.GameObjects.Rectangle[][] = [];
  /** 农田地块颗粒质感 */
  private fieldGrains: Phaser.GameObjects.Image[][] = [];
  /** 农田作物精灵 */
  private fieldCrops: Phaser.GameObjects.Image[][] = [];
  /** 农田已锄地的垄沟与外沿（整片一张，按连通块重绘） */
  private fieldEdges?: Phaser.GameObjects.Graphics;
  /** 杂物精灵（杂草/石块），key = "col,row" */
  /** 每格杂物对应的精灵（一格可能叠了多株草，所以是数组） */
  private debrisSprites = new Map<string, Phaser.GameObjects.Image[]>();
  /** 杂草株精灵扁平表：换季时跟草地基底套同一层季节 tint（石块/枯枝不进） */
  private weedSprites: Phaser.GameObjects.Image[] = [];
  /** 院区点缀杂物精灵（2026-11-21 起可拾取割取），key = "col,row"（世界格） */
  private yardScatterSprites = new Map<string, Phaser.GameObjects.Image[]>();
  /** 院区点缀的固定点位（种子枚举，跨读档不变）：再生补画时按 key 找回原位置与原长相 */
  private yardScatterSpots = new Map<string, { x: number; y: number; kind: 'weed' | 'branch'; texKey: string; frame: number | undefined; scale: number; flip: boolean }>();
  /** 草地基底平铺图：换季时需要重新套季节 tint（原先只在开局染一次，跨季不变色） */
  private groundGrass?: Phaser.GameObjects.TileSprite;
  /** 草地基底暖色叠加层：入秋后透出金黄（见 GROUND_OVERLAY），深度在土壤/作物之下 */
  private groundOverlay?: Phaser.GameObjects.Rectangle;

  /**
   * 角色根节点（2026-10-04 起是 Container，不再是单张 Image）。
   *
   * 原来是「一张 32×44 的整图 + 切纹理表示朝向」，那样腿和手臂没法单独动。
   * 现在它是装着 5 个部件的容器，部件各自绕自己的关节旋转。
   * 保持它是根容器的意义：**depth、位置、跟随相机的逻辑一行都不用改**
   * （别处仍在用 `this.player.x / y / setPosition / setDepth`）。
   */
  private player!: Phaser.GameObjects.Container;
  /** 各朝向的部件贴图（正面 / 侧面；背面沿用整图） */
  private farmerParts!: FarmerParts;
  /** 当前朝向对应的部件实例：{ 部位名 → 图像 } */
  private partImgs = new Map<string, Phaser.GameObjects.Image>();
  /** 走路摆腿的相位（累加制，不依赖帧率） */
  private stepPhase = 0;
  /** 挥工具动画的截止时刻（this.time.now） */
  private swingUntil = 0;
  /** 手上那件农具（跟着右臂末端走，见 createPlayer 与 showTool） */
  private handTool: Phaser.GameObjects.Image | null = null;
  /** 农具收回去的时刻；到点只是隐藏，不销毁 —— 每格地都要用，反复建对象没必要 */
  private handToolUntil = 0;
  /** 手上这件农具的种类：握点与「图标自身朝向」都按它算 */
  private handToolKind: ToolKind = 'hoe';
  /**
   * 这次操作的目标朝向。动作一开始由 `faceToCell` 设好，农具照着它挥 ——
   * 浇水时壶嘴朝幼苗、割草时镰刀朝草丛、撒种时口袋朝空地。
   */
  private actionFacing: 'up' | 'down' | 'left' | 'right' = 'down';
  /** 此刻是否在移动（走路动画的开关） */
  private movingNow = false;
  private cursor!: Phaser.GameObjects.Graphics;
  /** 悬停在某块农田格上时显示的「下一步动作」小标签（解决可发现性） */
  private hoverLabel!: Phaser.GameObjects.Text;

  /** A 方案屏幕固定远景层（天空带 + 远山），不随世界滚动、不参与碰撞 */
  private backdrop!: Phaser.GameObjects.Container;
  private backdropGfx!: Phaser.GameObjects.Graphics;

  /** 程序化生成的纹理键（运行时生成，不是打包进来的图片） */
  /** 每种作物的各阶段纹理：cropId → stage → key */
  private cropKeys!: Record<string, Record<CropStage, string>>;
  private toolKeys!: Record<ToolKind, string>;
  private npcKeys!: Record<string, string>;
  /** 站位查找表："col,row" → npcId。点击时先查它，命中就是聊天而不是农活 */
  private readonly npcAt = new Map<string, string>();
  /** 村道告示板点击热区；探针通过它走与玩家点击相同的距离校验 */
  private questBoardHit?: Phaser.GameObjects.Rectangle;
  /** 出货箱点击热区；同样走距离校验后再开界面 */
  private deliveryBoxHit?: Phaser.GameObjects.Rectangle;
  /** 日程移动用的 NPC 可视对象（影子 / 立绘 / hit 区）与当前格 */
  private readonly npcViews = new Map<
    string,
    {
      img: Phaser.GameObjects.Image;
      shadow: Phaser.GameObjects.Ellipse;
      hit: Phaser.GameObjects.Rectangle;
      cell: { x: number; y: number };
    }
  >();
  /** 日程刷新节流时间戳（毫秒） */
  private nextNpcScheduleAt = 0;
  /** 左侧那棵树：换季时会染黄，所以需要留引用 */
  private sceneryTree!: Phaser.GameObjects.Image;
  /** 院东新装饰树：与主树一起随节气换色 */
  private yardDecorTrees: Phaser.GameObjects.Image[] = [];
  /** 院东池塘的脚底碰撞区，避免角色直接走进水面 */
  private yardPondRect?: Phaser.Geom.Rectangle;
  /** DOM 经营台中央画框换算到 Phaser 设计坐标后的安全内边距 */
  private cameraSafeInsets = { left: 0, right: 0, top: 0, bottom: 0 };

  /**
   * 走到树冠「后方」时变半透明的静态树（果园果树 + 左侧主树）。
   * 星露谷式遮挡：玩家绕到树背后（画面上方、被树冠罩住）时树叶变淡，
   * 让人从叶隙里露出来；走回树前恢复全实。只收静态装饰树，
   * 林里可砍树由 renderFacilityState 统一复位 alpha，不纳入。
   */
  private occluders: Array<{ img: Phaser.GameObjects.Image; hidden: boolean }> = [];

  /** 六处设施木牌上的文字（今日剩余次数随使用与换日变化） */
  private facilityLabels: Array<{ id: string; text: Phaser.GameObjects.Text }> = [];

  /** 在栏牲口的可视对象（立绘 / 影子 / hit 区 / 站位 / 进食态）；key = animalId */
  private readonly animalViews = new Map<
    string,
    {
      img: Phaser.GameObjects.Image;
      shadow: Phaser.GameObjects.Ellipse;
      hit: Phaser.GameObjects.Rectangle;
      cell: { x: number; y: number };
      home: { x: number; y: number };
      feeding: boolean;
      /** 立绘在心情缩放前的基础倍率，心情变化时据此重算，避免越缩越小 */
      baseScale: number;
    }
  >();
  /** 食槽 hit 区与槽内料量绘制（槽料变化时重画料堆） */
  private troughHit?: Phaser.GameObjects.Rectangle;
  private troughFeedGfx?: Phaser.GameObjects.Graphics;

  /**
   * 每处设施**看得见的产出物**（果子 / 蛋 / 蘑菇…），按当日剩余次数点亮。
   *
   * 与牌子分工明确：牌子回答「今天还能做几次」，产出物回答「这里有什么」。
   * 两处都由 renderFacilityState() 统一刷新，不会出现「牌子说还能采 3 次、
   * 树上只挂着 2 颗果子」这种自相矛盾。
   */
  private facilityPickups = new Map<string, Phaser.GameObjects.Image[]>();
  /** 树林里「可砍」标记（与可砍的树一一对应；砍倒时一起消失、换日一起回来） */
  private groveMarks: Phaser.GameObjects.Text[] = [];
  /**
   * 立过的牌子/标语文字（只增不减，重开时随场景重建）。
   * 存在的理由是**可被测试读**：林间那块「林间 · 拾取」路牌被删了，
   * 但「什么时候又立起一块牌子来」这种事，只有断言才拦得住。
   */
  private signLabels: string[] = [];

  /**
   * 每处设施**今天已经被采走的点位序号**。
   *
   * 为什么不能直接用「剩余次数」推哪几个该暗：剩余次数是**数量**，玩家点的是**位置**。
   * 点了第三颗果子，就该第三颗暗下去；按「前 N 个亮」来画的话，
   * 摘第一颗和摘第三颗看起来一模一样 —— 玩家会以为点错了地方（实测反馈正是如此）。
   */
  private pickedSpots = new Map<string, Set<number>>();
  /** 上次砍/采的时间戳：抡斧节奏冷却，防止连点把树瞬间砍空（2026-10-09） */
  private lastFacilityHitAt = 0;
  /**
   * 酱缸旁的小字（2026-11-20）：写「腌了几天 / 再等几天成陈酱」。
   *
   * 光靠缸口变色说不清「还要几天」，而玩家站在缸前无从判断该不该起酱 ——
   * 这类「等多久」在星露谷里也是靠牌子/文字回答的，不能让人猜。
   */
  private brewBadges: Phaser.GameObjects.Text[] = [];
  /** 渡口鱼汛水面的水花标记，与 spots 同序（只对带 tide 的设施建） */
  private tideMarks: Phaser.GameObjects.Container[] = [];
  /**
   * 撒在渡口水面上的那张网（2026-11-20）。
   *
   * 撒网不是一个「点一下给鱼」的按钮：网要沉一会儿，期间水面上有个浮标，
   * 到点才起网。这样「撒」和「收」是两件事，玩家能看见自己的网在水里，
   * 也能在等待的十几秒里去做别的事 —— 而不是站桩连点。
   */
  private netDrop:
    | { facilityId: string; spotIndex: number; readyAt: number; mark: Phaser.GameObjects.Container }
    | undefined;
  /** 黑夜遮罩：按当天进度从黄昏渐入到入夜（盖在场景上、UI 之下） */
  private nightOverlay!: Phaser.GameObjects.Rectangle;
  /** 天气氛围遮罩（B1）：晴透明 / 阴天灰 / 雨天冷蓝，深度在黑夜遮罩之下 */
  private weatherOverlay!: Phaser.GameObjects.Rectangle;
  /** 雨天雨丝组（B1 界面）：屏幕空间下落的细线条，非雨天整体隐藏 */
  private rainGroup!: Phaser.GameObjects.Container;
  private rainDrops: Phaser.GameObjects.Rectangle[] = [];
  private rainSpeeds: number[] = [];
  /** 本游戏日是否已强制回家过一次（换日重置） */
  private nightRestSent = false;
  /** 河里的水车（修好后出现并转动） */
  private waterwheelSprite?: Phaser.GameObjects.Image;

  /**
   * 角色位置（世界像素）。
   *
   * 每步移动 TILE/2（半格）而不是整格 —— 试玩反馈「移动不精准、有时一次跳
   * 两个格子」，根因是整格移动 + tween 太快，掉一帧就跨过一整格；跨格时会
   * **跳过门口格**，于是「出不去门 / 不小心又被传送回去」。半步移动把粒度
   * 减半，视觉与判定都细了一倍，且不动 TILE —— 换个 TILE 要牵动全部硬编码
   * 坐标、农田尺寸与既有存档，代价远大于收益。
   */
  private px = 0;
  private py = 0;

  /** 当前所在格（由像素位置派生）。距离检查、农田换算、门判定都用它 */
  private get tx(): number {
    return Math.round((this.px - TILE / 2) / TILE);
  }

  private get ty(): number {
    return Math.round((this.py - TILE / 2) / TILE);
  }


  /**
   * 换区过场的「纸」：一个 container（里面只有一张 Graphics，见 wipeGfx）。
   *
   * 为什么用 container：落位那一刻相机被整体搬到另一个区（setTile → syncCameraRegion），
   * 纸必须每帧重新钉到**可见画框的中心**；装在 container 里只需改一个坐标，
   * 纸的几何就自动跟着走（旧黑幕踩过「被相机甩在身后」的坑）。
   */
  private wipe!: Phaser.GameObjects.Container;
  /**
   * 纸本身：一个 Graphics，每帧 clear + 重画。
   *
   * 为什么不用矩形拼：矩形拼出来是「一整块色板」，读起来像 UI 面板；
   * 这张纸**前后两条边都带斜度、还叠了一道手撕的抖动**（像被手推着走的纸页），
   * 左缘再加一条墨线当裁口，同一个色块才有「纸」的轮廓。
   */
  private wipeGfx!: Phaser.GameObjects.Graphics;
  /** 过场进度（0 起、1 ≈ 全盖、2 已走出左侧），单独作为 tween 的目标对象 */
  private wipeState = { p: 0 };
  /** 纸的尺寸（世界单位，按开演那一刻的相机视野算） */
  private wipeW = 0;
  private wipeH = 0;
  /** 过场的最后期限（毫秒时间戳）：过了还没收尾就强制复位 */
  private transitionDeadline = 0;

  /** 自上次脚步音以来走过的路程（世界像素）。脚步按路程触发，不按帧 */
  private walked = STEP_DISTANCE;

  // ---- 门户（门 / 区域出口，2026-11-20） ----
  /** 八扇门的视图与开合状态（几何见 data/portals.ts） */
  private doorViews: DoorView[] = [];
  /**
   * 门户是否「已武装」—— 松手之后才重新为 true。
   *
   * 换区落位之后玩家往往还按着方向键；若不禁一次，人会在落地那一帧
   * 立刻又被同一扇门/同一个出口吞走。用「必须先松键」比用冷却时间稳：
   * 冷却时间总会和手速、帧率打架。
   */
  private inputSettled = true;

  // ---- 钓鱼（两段式：抛准 → 收线张力） ----
  /** 状态机：闲置 / 蓄力中 / 等咬钩 / 张力小游戏 */
  private fishing: 'idle' | 'charging' | 'waiting' | 'tension' = 'idle';
  /** 蓄力开始时刻（毫秒） */
  private chargeStart = 0;
  /** 蓄力力度 0..1 —— 它决定抛多远、也决定渔获档位 */
  private chargePower = 0;
  /** 按下鼠标时指向的世界横坐标：决定落点的左右位置（远近由力度决定） */
  private aimX = 0;
  /** 浮标落点（世界坐标），null = 水里没有东西 */
  private bobber: { x: number; y: number } | null = null;
  /** 本竿的鱼影位置：落点离它越近，抛准越好（方案 7.1 第一段） */
  private fishGoal: { x: number; y: number } | null = null;
  /** 收线张力的纯状态（规则在 fishingSystem，场景只驱动） */
  private tensionState: TensionState | null = null;
  private tensionCfg: TensionConfig | null = null;
  /** 指针在张力条上的归一化位置 0..1（相对张力条宽度，不是整屏） */
  private tensionPointer = 0.5;
  /** 上一次绘制时的绿区中心 / 宽度（探针读取用；公开只为跨层只读观测） */
  lastTensionCenter = 0.5;
  lastTensionWidth = 0.42;
  /** 上一轮张力的结果 —— finishTension 会清空状态，探针靠它读到终态 */
  lastTensionResult: 'success' | 'failed' | null = null;
  /** 上一次推进张力的时刻（毫秒），用于算 dt */
  private lastTensionAt = 0;
  /** 张力条（屏幕固定层，每帧重绘） */
  private tensionGfx!: Phaser.GameObjects.Graphics;
  /** 抛竿的临时图形（力度条、落点预览），每帧重绘 */
  private castGfx!: Phaser.GameObjects.Graphics;
  /** 水面上的浮标 */
  private bobberSprite?: Phaser.GameObjects.Arc;
  /** 咬钩定时器 —— 切地图/收竿时要能取消，否则会在别的场景里响 */
  private biteTimer?: Phaser.Time.TimerEvent;

  /**
   * 是否正在切换地图的过渡中（淡出→落位→淡入）。过渡期间冻结移动与交互，
   * 避免「淡出到一半又被走回门格」这类竞态。
   *
   * 注：进屋与走路牌改成右键交互后，原先的 doorArmed（踩门格后须松手才再触发）
   * 已经不需要 —— 走路不再触发传送，误传送的根源被从交互设计上拿掉了。
   */
  private transitioning = false;

  /** 已跑过的 update 帧数（诊断「卡死」用：帧数停止增长即主循环停止） */
  frames = 0;
  /** 朝向。除了驱动贴图，Space 键操作「面前一格」也要用它 */
  private facing: 'up' | 'down' | 'left' | 'right' = 'down';
  /** 当前手持的农具。工具栏（UIScene）切换时经事件总线同步过来 */
  private tool: ToolId = 'hoe';

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;

  // ---- 长按连续浇水（2026-11-28 拍板：只浇水连续，播种/锄地/收获/清除均不连续）----
  /** 本次按住是否来自鼠标指针（否则为键盘空格） */
  private holdByPointer = false;
  private holdCol = -1;
  private holdRow = -1;
  private holdIsField = false;
  /** 上次连续浇水的时间戳（Phaser time.now），用于节流 */
  private holdLastTick = 0;
  /** 连续浇水两次之间的最小间隔，避免一帧一浇刷爆消息与特效 */
  private static readonly HOLD_WATER_MS = 350;

  /** 上一次广播过的区域；null 表示开局尚未发过，首帧即向顶栏报到 */
  private lastRegionId: RegionId | null = null;

  private unsubscribers: Array<() => void> = [];

  // ---- 节气色彩系统的场景侧状态 ----
  /** 颜色过渡的起点节气 */
  private colorFrom = 0;
  /** 颜色过渡的终点节气（= 当前节气） */
  private colorTo = 0;
  /** 过渡进度，1 表示已完成（初始就是这个值：开局不做过渡，直接落到当前节气色） */
  private colorMix = 1;
  /** 上一帧见过的季节/天，用于判断是否真的跨季节/跨日（首帧不弹过场） */
  private prevSeason = -1;
  private prevDay = -1;
  /** 当前在屏的过场字幕（标题 + 副题）；重播前先清掉，避免连续跨日新旧叠加 */
  private bannerTitle: Phaser.GameObjects.Text | null = null;
  private bannerSub: Phaser.GameObjects.Text | null = null;

  constructor() {
    super('FarmScene');
  }

  /**
   * 加载 Kenney Tiny Farm 图集（批1：草簇 / 石 / 枯枝对位）。
   *
   * 先以普通图片载入，create 早期由 `prepareSheetTexture` 离屏把草帧描边
   * 重着色为深绿，再切回 spritesheet。加载失败不阻断场景：create 时
   * `textures.exists` 为假，解析层（art/debrisAssets.ts）自动回退程序化纹理。
   */
  preload(): void {
    this.load.image(TINY_FARM_SHEET.key, TINY_FARM_SHEET.url);
    // 小院主体改用正式像素 Sprite；?inline 让开发版与单文件离线版使用同一份资源。
    this.load.image(YARD_TEXTURE.house, houseStyleUrl);
    this.load.image(YARD_TEXTURE.oakTree, oakTreeStyleUrl);
    this.load.image(YARD_TEXTURE.oakTreeSmall, oakTreeSmallStyleUrl);
    this.load.image(YARD_TEXTURE.bridge, bridgeStyleUrl);
    this.load.spritesheet(YARD_TEXTURE.chicken, chickenStyleUrl, { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet(YARD_TEXTURE.cow, cowStyleUrl, { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet(YARD_TEXTURE.pig, pigStyleUrl, { frameWidth: 16, frameHeight: 16 });
    // 工具栏插画图标（UIScene 建底栏时取用；本场景 preload 早于 UIScene，纹理此时已全局可用）
    for (const icon of TOOL_ICON_LIST) this.load.image(icon.key, icon.url);
    // 角色躯干（正/背/侧）与地面杂物（草簇/石/枯枝）插画：同样 ?inline，
    // 与工具栏图标共用「生成图 → 去白底 → 按目标像素缩图 → 内联」这一条链路
    for (const body of BODY_ART_LIST) this.load.image(body.key, body.url);
    for (const art of DEBRIS_ART_LIST) this.load.image(art.key, art.url);
    // 中式器物插画（酱缸 / 晒匾 / 晒秋架 / 竹丛 / 水车）：
    // 同样是「生成图 → 去白底 → 按目标像素缩图 → 内联」，替换原先的纯色方块
    for (const art of PROP_ART_LIST) this.load.image(art.key, art.url);
    // 邻居对话头像（224×224 半身插画）：对话框里那块 104px 方框用，不再是方块小人放大
    for (const art of PORTRAIT_ART_LIST) this.load.image(art.key, art.url);
    // 作物植株五阶段插画 + 种子袋 / 成品图标：替代原先 Graphics 画的方块像素
    for (const art of CROP_ART_LIST) this.load.image(art.key, art.url);
    for (const art of SEED_ART_LIST) this.load.image(art.key, art.url);
    for (const art of PRODUCE_ART_LIST) this.load.image(art.key, art.url);
    // 畜牧喂养物 / 产物图标（草料 / 精饲料 / 猪肉 / 牛肉）：与作物成品图标同套插画
    for (const art of ITEM_ART_LIST) this.load.image(art.key, art.url);
  }

  create(data?: { slotId?: string }): void {
    // 画布后备缓冲是设计尺寸的 RENDER_SCALE 倍，先把相机缩放回设计空间
    applyRenderScale(this);
    // 图集后处理：草帧描边重着色为深绿（失败/未加载则跳过，解析层回退程序化纹理）
    prepareSheetTexture(this);
    // 插画杂物是柔边粗描边图形，必须逐张切线性过滤：默认的 NEAREST 会把
    // 24px 的草叶放大成台阶状色块，插画的意义就没了
    for (const art of DEBRIS_ART_LIST) {
      if (this.textures.exists(art.key)) {
        this.textures.get(art.key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    // 器物插画同理：32px 不到的缸、26px 的灯笼，NEAREST 放大后描边全是台阶
    for (const art of PROP_ART_LIST) {
      if (this.textures.exists(art.key)) {
        this.textures.get(art.key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    // 头像是画出来的半身像（224 缩到 94 显示），NEAREST 会把脸放大成马赛克
    for (const art of PORTRAIT_ART_LIST) {
      if (this.textures.exists(art.key)) {
        this.textures.get(art.key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    // 作物植株与物品图标同为柔边插画，统一切线性过滤（回退程序化纹理仍走 NEAREST）
    for (const art of [...CROP_ART_LIST, ...SEED_ART_LIST, ...PRODUCE_ART_LIST, ...ITEM_ART_LIST]) {
      if (this.textures.exists(art.key)) {
        this.textures.get(art.key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    // 抵达过场：接住开屏的淡出，做一次淡入 —— 两段拼成一次穿黑转场
    // （刻度见 scenes/ui/theme.ts 的 MOTION.arriveMs / splashOutMs）
    this.cameras.main.fadeIn(260, 0, 0, 0);

    // 右键用于「点门/点路牌切地图」（需求 10/17），必须禁掉浏览器自带的右键菜单。
    // 三道保险：Phaser 的 disableContextMenu、canvas 自身、以及 main.ts 里的
    // document 级拦截 —— 菜单一旦弹出来，页面看着还在跑，但输入全被菜单吃掉，
    // 表现就是「任何按键都没反应，只能刷新」
    this.input.mouse?.disableContextMenu();
    this.game.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // 开局：标题页已选定时空则直接进入该槽；否则没有任何时空就先建第一个，
    // 否则进入上次激活的那个平行时空。「是否再弹选择列表」由 UIScene 按时空数决定（≥2 个才弹）。
    const pickedSlot = typeof data === 'object' && data && typeof data.slotId === 'string' ? data.slotId : null;
    const mode = pickedSlot ? enterSlot(pickedSlot) : startupBoot();

    // 角色位置随存档往返；旧档/非法位置回出生点（自己屋里）
    this.px = (playerPos.x + 0.5) * TILE;
    this.py = (playerPos.y + 0.5) * TILE;
    if (!this.canStand(this.px, this.py)) {
      // 出生点也不可走 = 坐标体系与可走区定义脱节（TILE 改过一次就踩过），
      // 这时别把玩家丢在墙里，就近扫出一块能站的地 —— 卡死比位置不准严重得多
      const found = this.findStandableNear(PLAYER_SPAWN.x, PLAYER_SPAWN.y) ?? { x: PLAYER_SPAWN.x, y: PLAYER_SPAWN.y };
      this.px = (found.x + 0.5) * TILE;
      this.py = (found.y + 0.5) * TILE;
      playerPos.x = found.x;
      playerPos.y = found.y;
      bus.emit('ui:message', { text: '出生点被占住了，已把你挪到旁边', kind: 'warn' });
    }

    // 节气色彩系统：背景与土壤色由当前节气决定（读档开局直接落到该节气色）
    this.colorFrom = time.currentSeasonIndex;
    this.colorTo = time.currentSeasonIndex;
    this.cameras.main.setBackgroundColor(GAME_BACKGROUND);

    // 程序化生成角色与作物的纹理（幂等：已存在则直接复用，重复进场景不会重复生成）
    // 角色纹理在 createPlayer 里由 makeFarmerParts 生成（部件化，见那里的注释）
    this.cropKeys = makeCropTextures(this);
    this.toolKeys = makeToolTextures(this);

    this.createBackdrop();
    this.createScenery();
    this.createGround();
    this.createYardFixtures();
    this.createRoom();
    this.createVillage();
    this.createQuestBoard();
    this.createDeliveryBox();
    this.createRiver();
    this.createNeighborRooms();
    this.createCave();
    // 门与出口的门框门扇：必须在各区地面/墙体都画完之后，才压得上屋身与墙
    this.createPortalArt();
    // 相机已按区封死、不外探（见 syncCameraRegion），不再需要边界遮罩；
    // 旧遮罩会反向盖住相邻区地板/庭院并在本区顶部留绿带。
    this.createEastAreas();
    this.createFacilities();
    this.createGrid();
    this.createField();    this.createDebris();
    this.createYardScatter();
    this.createNpcs();
    this.createCursor();
    this.createPlayer();
    this.createWipe();
    this.createNightOverlay();
    this.createWeatherOverlay();
    // 抛竿的临时图形层（力度条、落点预览）：只建一次，每帧 clear 后重画
    this.castGfx = this.add.graphics().setDepth(DEPTH_CURSOR + 2);
    // 张力条画在浮标上方（世界层）。不用 scrollFactor(0)：固定层会被相机 zoom
    // 放大推出屏幕外，而世界层随缩放一致，玩家视线本来就在浮标上。
    this.tensionGfx = this.add.graphics().setDepth(DEPTH_CURSOR + 4);
    this.bindFishing();
    this.bindInput();
    this.bindZoomWheel();

    // 相机限定在**角色所在的那个区域**内、每帧手动跟随角色（见 followPlayer）。
    // 不用 Phaser 的 startFollow —— 它的 lerp 中间值会越界且单位含混
    // （camera.width 是画布宽而非视野宽），表现为「画面正常但点击整体偏移」。
    this.syncCameraRegion();

    // 窗口尺寸变了要重算相机缩放 —— 漏掉这一步的话，拉伸窗口之后
    // 世界会按旧缩放渲染，屏幕上多出来的那一块露的是背景色
    this.unsubscribers.push(
      onViewportChange(() => {
        applyRenderScale(this);
        this.syncCameraRegion();
        this.syncBackdropZoom();
      }),
    );

    // UIScene 与主场景并行运行，使 HUD 不随摄像机滚动（立项文档 5.2）
    this.scene.launch('UIScene');
    // 音效场景并行运行，只订阅事件、不参与渲染
    this.scene.launch('SfxScene');

    this.updateCursor();
    this.refreshAllPlots();

    // 第一章「归院」开场：旧信 → 荒院。读档时 StoryState 已有记录，不会重播。
    if (mode === 'new') {
      this.advanceStory('n1-letter');
      this.time.delayedCall(2200, () => this.advanceStory('n2-yard'));
    }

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
      bus.emit('ui:message', { text: '新的一天从家里开始 —— 走出房门到院子（WASD 移动 · 数字键或 Q 换工具）', kind: 'info' });
    }

    // 工具栏切换种子后，把选择结果反映到光标描边上
    this.unsubscribers.push(
      bus.on('selection:changed', () => {
        this.updateCursor();
        this.hideCellHint();
      }),
      // 手持农具切换（UIScene 的工具条 / 数字键 / 测试探针都发这一个事件）
      bus.on('tool:changed', (p) => {
        this.tool = p.tool;
        this.hideCellHint();
      }),
      // 时间推进：换季走颜色过渡，同季也要重绘地块（作物生长/枯萎状态变了）
      bus.on('time:changed', (p) => {
        // 进入新的一天：允许今晚再次触发强制回家
        this.nightRestSent = false;
        // 过场字幕：首次创建时不弹（已有开局提示），之后按“是否跨季节”分级弹
        if (this.prevSeason >= 0) {
          if (p.seasonIndex !== this.prevSeason) {
            const season = SEASONS[p.seasonIndex];
            this.playOverlayBanner(season.name, season.proverb, true);
          } else if (p.day !== this.prevDay) {
            this.playOverlayBanner(`第 ${p.day} 天`, SEASONS[p.seasonIndex].name, false);
            bus.emit('ui:message', { text: this.dailyTip(), kind: 'info' });
          }
        }
        this.prevSeason = p.seasonIndex;
        this.prevDay = p.day;
        if (p.seasonIndex !== this.colorTo) {
          this.transitionSeasonColors(p.seasonIndex);
        } else {
          this.refreshAllPlots();
        }
      }),
      // 天气变化：切换氛围遮罩浓度（B1）
      bus.on('weather:changed', (p) => this.applyWeatherShade(p.weather)),
      // 篇章按节气推进：切换到新幕时播出该幕开场过渡台词（完备化⑤）
      bus.on('story:actChanged', (p) => {
        const node = openingNodeOfAct(p.to);
        if (node && !story.hasNode(node.id)) {
          story.completeNode(node.id);
          bus.emit('ui:message', { text: node.text, kind: 'info' });
        }
      }),
      // 摊位开合：冻结 / 恢复本场景输入
      bus.on('shop:opened', () => this.setFarmInputEnabled(false)),
      bus.on('shop:closed', () => this.setFarmInputEnabled(true)),
      // 对话开合：同理。否则对话框底下的地块仍会响应点击
      bus.on('dialogue:opened', () => this.setFarmInputEnabled(false)),
      bus.on('dialogue:closed', () => this.setFarmInputEnabled(true)),
      // 指标面板开合（5.6）：同理。主持人点面板时会顺带点到地块，
      // 那一下就变成一条真实的埋点 —— 测试数据里混进主持人自己的操作
      bus.on('metrics:opened', () => this.setFarmInputEnabled(false)),
      bus.on('metrics:closed', () => this.setFarmInputEnabled(true)),
      // 操作说明面板（H）：同理。玩家多半是在「不知道该干嘛」时打开它，
      // 那种状态下随手点在田里最容易误锄掉一块地
      bus.on('help:opened', () => this.setFarmInputEnabled(false)),
      bus.on('help:closed', () => this.setFarmInputEnabled(true)),
      // 菜单面板（含「时空管理」）：开着时地块必须冻住
      bus.on('menu:opened', () => this.setFarmInputEnabled(false)),
      bus.on('menu:closed', () => this.setFarmInputEnabled(true)),
      // 制造 / 音量 / 时空管理 / 流速下拉：同为模态浮层，
      // 打开时冻结下层输入并暂停自动计时，关闭后恢复（与上面几类同一闸门）
      bus.on('craft:opened', () => this.setFarmInputEnabled(false)),
      bus.on('craft:closed', () => this.setFarmInputEnabled(true)),
      bus.on('journal:opened', () => this.setFarmInputEnabled(false)),
      bus.on('journal:closed', () => this.setFarmInputEnabled(true)),
      bus.on('volume:opened', () => this.setFarmInputEnabled(false)),
      bus.on('volume:closed', () => this.setFarmInputEnabled(true)),
      bus.on('slot:opened', () => this.setFarmInputEnabled(false)),
      bus.on('slot:closed', () => this.setFarmInputEnabled(true)),
      bus.on('speed:opened', () => this.setFarmInputEnabled(false)),
      bus.on('speed:closed', () => this.setFarmInputEnabled(true)),
      // 牲口信息面板开合：同为模态浮层，打开冻结下层、关闭恢复
      bus.on('animal:panel:opened', () => this.setFarmInputEnabled(false)),
      bus.on('animal:panel:closed', () => this.setFarmInputEnabled(true)),
      // 畜牧事件：投喂后走槽边吃一口、售出后移除立绘、槽料变化刷新料堆
      bus.on('animal:fed', (p) => this.onAnimalFed(p)),
      bus.on('animal:sold', (p) => this.onAnimalSold(p)),
      bus.on('animal:bought', (p) => this.onAnimalBought(p)),
      bus.on('feeder:changed', () => this.refreshTrough()),
      // 第 18 项：地块操作被拒时的视觉反馈（轻震）；统一 denied 音由 SfxScene 订阅
      bus.on('plot:actionRejected', (p) => this.shakeRejectedPlot(p)),
      // 世界数据整体换了一份（清档重开 / 切换平行时空 / 新建时空）：
      // 地块、杂物、角色位置、节气色都要跟着重绘。两条事件走同一个重绘方法 ——
      // 从 A 时空切到 B 时空时，内存里的世界还是 A 的画，不重绘就是「进度对不上画面」。
      bus.on('game:restarted', () => this.redrawWorld()),
      bus.on('slot:entered', () => this.redrawWorld()),
      // 关系升阶：阶段制不显示点数，升阶时用一条消息让玩家“感觉到”关系变近了
      bus.on('relation:stageChanged', (p) => {
        if (p.to > p.from) {
          const npcName = NPCS.find((n) => n.id === p.npcId)?.name ?? '邻居';
          bus.emit('ui:message', {
            text: `${npcName}对你更亲近了（${p.stageName}）`,
            kind: 'success',
          });
        }
      }),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
    });
  }

  update(_time: number, delta: number): void {
    // 自动计时驱动：把每帧的现实流逝时间喂给时间系统。
    // 它必须不被「站着不动 / 正在移动」这类分支跳过；但当输入闸门关闭
    // （商店 / 对话 / 菜单 / 说明等模态打开）时，当日的自动流逝要跟着暂停 ——
    // 否则玩家打开摊位买种子，田里的时间照样往前跑，相当于被面板暗中扣了一天。
    // 手动的「下一天」不走这条 tick，仍由编排层显式推进。
    this.frames += 1;
    if (this.inputGateOpen) time.tick(delta);
    // 长按连续浇水（仅水壶）：按住期间按间隔浇目标格；非水壶/面板打开时自动停止
    this.tickHoldWater(_time);
    // 区域切换：跨屏进出不同区域时广播一次，顶栏常驻区域名据此刷新（界面层不另存区域状态）
    const rid = this.regionId;
    if (rid !== this.lastRegionId) {
      this.lastRegionId = rid;
      bus.emit('region:changed', { regionId: rid, name: REGIONS[rid].name });
    }
    // NPC 日程：每 800ms 重算一次位置（时段 / 天气 / 篇章变化时邻居会走动）
    if (this.time.now >= this.nextNpcScheduleAt) {
      this.nextNpcScheduleAt = this.time.now + 800;
      this.refreshNpcPositions();
    }
    // 相机每帧跟随角色（不用 Phaser startFollow 的理由见 followPlayer 注释）
    this.followPlayer();
    // 过场的纸每帧钉在相机中心：落位会把相机整体搬到新区域，
    // 纸必须跟着屏幕走，否则会被甩出画面（旧黑幕踩过同一个坑）
    if (this.transitioning) this.followWipe();
    // 黑夜遮罩同步：按当天进度调浓度，入夜自动送回屋内
    this.applyNightShade();
    // 天气遮罩位置跟随角色（浓度由 weather:changed 切换，见 applyWeatherShade）
    this.weatherOverlay?.setPosition(this.player.x, this.player.y);
    // 雨天雨丝推进与相机对齐（非雨天组隐藏，直接返回）
    this.updateRain(delta);
    // 树遮挡透明：绕到树冠后方时树叶变淡（不依赖输入门控，站定也生效）
    this.updateTreeOcclusion();

    /**
     * 人物动画放在**每帧最开头**（2026-10-04）。
     *
     * 原来它挂在 update 末尾的移动分支里，于是「站着不动时」根本不会被调用
     * —— 而**挥工具恰恰发生在站着不动的时候**：砍一下树、锄一块地，
     * 角色位置没变、那段代码直接 return 了，胳膊永远抬不起来。
     *
     * 放在开头用的是**上一帧**的 movingNow，差一帧（16ms）看不出来，
     * 却换来了「任何时候都在动」的正确性。
     */
    // 面板打开时整个玩法循环停摆：人物既不走也不挥，
    // 否则菜单点着点着角色在背后继续朝一个方向滑（实测会动）
    if (!this.inputGateOpen) return;

    this.animatePlayer(delta);
    // 撒下去的网：到点自动起（见 tickNet）
    this.tickNet();

    // 过场兜底：不论是谁把状态弄脏（tween 被外部 kill、回调漏掉），
    // 只要过了期限还标着「过渡中」，就自己收场。
    // 旧版是盯着「黑幕已经透明」这个间接信号；纸幕没有那个信号（纸一直不透明），
    // 所以改成**显式期限**：到期即复位，不依赖任何回调。
    if (this.transitioning && this.time.now > this.transitionDeadline) {
      this.finishTransition();
      bus.emit('ui:message', { text: '过渡卡住了，已自动恢复', kind: 'warn' });
    }

    if (this.transitioning) return;

    // 蓄力抛竿中：只更新力度与落点预览，**冻结移动**。
    // 抛竿本来就是需要站定的动作；冻结之后落点不会跟着角色乱跑，
    // 玩家也不必一边按住鼠标一边稳住方向。
    if (this.fishing === 'charging') {
      this.chargePower = Math.min(1, (this.time.now - this.chargeStart) / CAST_CHARGE_MS);
      this.drawCastPreview();
      return;
    }

    // 收线张力中：只推进小游戏（指针位置由鼠标移动决定），冻结移动
    if (this.fishing === 'tension') {
      this.tickTension();
      return;
    }

    const left = this.cursors.left.isDown || this.keyA.isDown;
    const right = this.cursors.right.isDown || this.keyD.isDown;
    const up = this.cursors.up.isDown || this.keyW.isDown;
    const down = this.cursors.down.isDown || this.keyS.isDown;

    // 每帧重算门的开合状态：开着的门没人用就会自己关上（见 tickDoors）
    this.tickDoors();

    // 松手这一帧重新「武装」门户。换区之后必须先松键才会再触发 ——
    // 否则按住方向键落地，人会被自己的按键立刻送回上一层（落点与门槛重合
    // 引发的二次传送，是这个项目踩过的老坑）。用按键状态而不是计时器，
    // 是因为计时器总会和玩家的手速对不上。
    if (!left && !right && !up && !down) this.inputSettled = true;

    /**
     * 门户判定（2026-11-20 重做）：**站上某一格不再传送**。
     *
     * 旧规则是 `DOORS.find(d => d.at === 当前格)` 命中就切图 —— 玩家看不见
     * 自己跨过的是什么，路过也会被弹走，读作「踩到地垫就被传」。现在分成两种
     * 明确动作（几何见 data/portals.ts）：
     *   - 门：站在门前那格朝门里推 → 先开门（双扇/门帘有滑动），门开着还按着
     *     → 跨进门槛才切图；
     *   - 区域出口：顶到本区边界、还朝外推 → 才切图。
     */
    if (this.stepPortal(up, down)) return;

    const vx = (right ? 1 : 0) - (left ? 1 : 0);
    const vy = (down ? 1 : 0) - (up ? 1 : 0);
    if (vx === 0 && vy === 0) {
      // 松开方向键的这一帧必须**清掉** movingNow，不能直接 return。
      // 它在下面由「真的挪动了没有」赋值，而那条路只在有输入时才跑 ——
      // 于是站着不动时它一直停在上一次的 true，腿就永远在摆
      // （2026-10-04：上一轮把动画挪到帧首修好了挥臂，却漏了这个，动画变成「不论什么时候都在动」）
      this.movingNow = false;
      return;
    }

    // 先定朝向：横向优先（斜向按键时不至于出现「朝上却往右走」的错位感）
    if (left) this.face('left');
    else if (right) this.face('right');
    else if (up) this.face('up');
    else this.face('down');

    // 连续移动（需求 11）：按「像素/秒」推进，不再每次固定走一格。
    // 分轴处理 → 可沿墙滑动；斜向按对角线归一化 → 速度不会变快
    const dist = (MOVE_SPEED * delta) / 1000;
    const len = Math.hypot(vx, vy);
    const beforeX = this.px;
    const beforeY = this.py;
    this.tryMove((vx / len) * dist, 0);
    this.tryMove(0, (vy / len) * dist);
    // 真的挪动了才算「在走」：顶着墙按方向键时位置没变，
    // 那时腿应该停下 —— 否则会出现「贴着墙原地踏步」
    this.movingNow = Math.hypot(this.px - beforeX, this.py - beforeY) > 0.01;

    // 脚步声：走满一步的路程就响一声。放在移动之后 —— 位置已经更新，
    // 读到的是落脚后的地面（从草地跨进屋门那一步，响的就该是木地板）
    if (this.walked >= STEP_DISTANCE) {
      this.walked = 0;
      bus.emit('player:stepped', { surface: this.surfaceUnderPlayer() });
    }

    this.player.setPosition(this.px, this.py);
    playerPos.x = this.tx;
    playerPos.y = this.ty;
    this.updateCursor();
  }

  /**
   * 从给定格向外一圈圈找第一块能站的地（螺旋搜索）。
   * 只用在「出生点不可走」这种兜底场景：宁可把玩家挪半屏，也不能让他卡住。
   */
  private findStandableNear(cx: number, cy: number, maxR = 12): { x: number; y: number } | null {
    for (let r = 0; r <= maxR; r += 1) {
      for (let dy = -r; dy <= r; dy += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const gx = cx + dx;
          const gy = cy + dy;
          if (this.canStand((gx + 0.5) * TILE, (gy + 0.5) * TILE)) return { x: gx, y: gy };
        }
      }
    }
    return null;
  }

  /**
   * 连续缩放：滚轮上滚放大、下滚缩小，每步 0.12，夹在 [1, 2]（上限 2 倍）。
   *
   * 缩放叠在基础 zoom 上（见 layout.stepZoom），窗口 resize 重算基础值后保留
   * 当前倍率。每次缩放后必须重算 syncCameraRegion：相机上下外探量随 userZoom
   * 换算（见该方法注释），只 setZoom + followPlayer 会让旧档位的 bounds 卡在
   * 新档位上，表现为「放大走到边缘后缩小，人物与贴边部件被顶栏/底栏遮挡」（#322）。
   * 屏幕固定的远景层（A 方案）随倍率同步抵消缩放。
   */
  private bindZoomWheel(): void {
    const canvas = this.game.canvas;
    const onWheel = (e: WheelEvent): void => {
      // 面板/商店/对话打开时不响应，避免误触
      if (!this.inputGateOpen) return;
      e.preventDefault();
      // 上滚（deltaY<0）放大，下滚缩小
      const dir = e.deltaY < 0 ? 1 : -1;
      stepZoom(dir, 0.12);
      this.cameras.main.setZoom(currentZoom());
      this.syncBackdropZoom();
      // 重算当前档位的相机 bounds 并立即对准角色（内部 snapCamera → followPlayer）
      this.syncCameraRegion();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      canvas.removeEventListener('wheel', onWheel);
    });
  }

  /**
   * 延后一拍执行动作 —— 输入回调里不要直接改场景状态。
   *
   * Phaser 在 pointerdown 期间正在做命中测试遍历；此刻同步移动相机、
   * 起 tween、改地块状态会与它后续的处理打架，表现为「点了就卡死」。
   * 键盘事件不在那条流程里，所以同一个动作按键盘完全正常 ——
   * 这个差异本身就是定位线索。统一把交互动作推到下一拍执行。
   * （提示类反馈是同步的：玩家要立刻知道「太远了」这类信息。）
   */
  private deferAction(fn: () => void): void {
    this.time.delayedCall(0, fn);
  }

  /** 尝试沿某一轴移动：目标位置脚底碰撞体覆盖的格全部可走才生效 */
  private tryMove(dx: number, dy: number): void {
    const nx = this.px + dx;
    const ny = this.py + dy;
    if (this.canStand(nx, ny)) {
      this.px = nx;
      this.py = ny;
      // 累计走过的路程：脚步声按「走过的距离」触发，而不是按帧 ——
      // 按帧的话帧率一变步频就变，而且站着不动也在响
      this.walked += Math.hypot(dx, dy);
    }
  }

  /**
   * 脚下的地面类型 —— 决定脚步声的质感。
   * 屋里是木地板、河岸是沙石，其余（院子、村子）都是草地。
   */
  private surfaceUnderPlayer(): 'grass' | 'wood' | 'sand' {
    if (this.tx >= CAVE_RECT.x1 && this.tx <= CAVE_RECT.x2 && this.ty >= CAVE_RECT.y1 && this.ty <= CAVE_RECT.y2) {
      return 'sand';
    }
    if (isInteriorCell(this.tx, this.ty)) return 'wood';
    if (
      this.tx >= RIVERBANK_RECT.x1 &&
      this.tx <= RIVERBANK_RECT.x2 &&
      this.ty >= RIVERBANK_RECT.y1 &&
      this.ty <= RIVERBANK_RECT.y2
    ) {
      return 'sand';
    }
    return 'grass';
  }

  /**
   * 脚底碰撞体能否落地。
   * 用「脚下一个矩形」而不是单点：单点会让角色贴着墙根挤进去；
   * 矩形判定下，站在两块地砖交界处、斜着蹭墙都不会卡住。
   */
  private canStand(px: number, py: number): boolean {
    if (this.regionId === 'yard' && this.yardPondRect?.contains(px, py)) return false;
    const halfW = 10;
    const top = py - 4;
    const bottom = py + 8;
    for (const gx of [gridOfPixel(px - halfW), gridOfPixel(px + halfW)]) {
      for (const gy of [gridOfPixel(top), gridOfPixel(bottom)]) {
        if (!this.walkable(gx, gy)) return false;
        // 关着的门就是一块挡住门洞的木板：门洞格在 isWalkableTile 里恒为可走
        // （要从屋身/墙的阻挡里挖出来），真正的「开着才进得去」在这里判
        if (this.doorBlocksCell(gx, gy)) return false;
        // 「一屏一区」的区域边界：相邻区域的可走区首尾相接，光靠 walkable
        // 会让角色在河边顶行直接跨进村子（第 59 行也「可走」）—— 于是
        // 人穿进了隔壁区、相机却还锁在本区，角色在屏幕上越走越远、脱离画面。
        // 跨区域只允许踩传送门；其余一律拦下，切区必须走路牌。
        if (regionOfRow(gy) !== this.regionId && !DOORS.some((d) => d.at.x === gx && d.at.y === gy)) {
          return false;
        }
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // 绘制
  // -------------------------------------------------------------------------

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
    // 满铺整个世界（WORLD_WIDTH × WORLD_HEIGHT）—— 加宽之后东侧的新地
    // 也是同一片草地，不能只在原来那 960 宽里铺，否则往东走会露出背景色
    const grass = this.add
      .tileSprite(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, grassKey)
      .setDepth(DEPTH_SCENERY - 1);
    this.groundGrass = grass;
    // 草地随节气轻微染黄（tint 乘法，夏绿→秋黄），与节气色温同向
    grass.setTint(TREE_TINTS[time.currentSeasonIndex]);

    // 暖色叠加层：压在草皮之上、土壤/作物之下，入秋后透出金黄（见 GROUND_OVERLAY）
    const overlay = this.add
      .rectangle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, 0xffffff, 0)
      .setOrigin(0.5, 0.5)
      .setDepth(DEPTH_GROUND_OVERLAY);
    this.groundOverlay = overlay;
    this.applyGroundOverlay();
  }

  /**
   * 屋内 —— 独占一屏的那个区域。
   *
   * 重排之前，屋内只是那张 2688 高大地图里的一段（第 27–38 行），
   * 上下都是走不到的邻居区域，玩家站在屋里时会看到半屏「别处的风景」。
   * 「一屏一区」之后，屋内**就是一整屏**：四面墙贴着屏幕的四条边，
   * 走到门口那一行就是走到屏幕顶边。
   *
   * 四个区域里只有它不铺满可走区 —— 房间本来就该有边界，
   * 四面墙就是「这个房间有多大」的答案。
   */
  /**
   * 摆一张已注册的道具插画（2026-11-22）。纹理缺失（单文件版加载失败等）时
   * 返回 null，调用方据此回退原程序化 Graphics 色块，不影响碰撞与交互逻辑。
   * origin 默认左上对齐原矩形；w/h 为目标世界像素，按显示尺寸缩放。
   */
  private placeProp(art: PropArtAsset, x: number, y: number, w: number, h: number, originX = 0, originY = 0): Phaser.GameObjects.Image | null {
    if (!this.textures.exists(art.key)) return null;
    return this.add.image(x, y, art.key)
      .setOrigin(originX, originY)
      .setDisplaySize(w, h)
      .setDepth(DEPTH_SCENERY);
  }

  private createRoom(): void {
    // 分层：bg 整屏铺深墙底色（小室之外不可走区域压在这层下面）；g 在上层画窄房间地板、墙与家具
    const bg = this.add.graphics().setDepth(DEPTH_BACKDROP);
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);

    const top = regionFirstRow('room') * TILE; // 640
    const bottom = top + REGION_HEIGHT; // 1280
    // 房间横向收窄到 ROOM_RECT（2026-11-25 方案①）：内宽 1..37 列，右侧超出列数压成深墙色背景
    const roomLeft = ROOM_RECT.x1 * TILE;
    const roomRight = (ROOM_RECT.x2 + 1) * TILE;

    // 整屏深墙底色：小室之外的不可走区域压在这层下面（与矿洞小室同一模型；向左多铺一格盖住相机左探边角）
    bg.fillStyle(0x463826);
    bg.fillRect(-TILE, top, WORLD_WIDTH + 2 * TILE, REGION_HEIGHT);

    // 四面墙：北/南墙整屏封合，西墙贴房间左界，东墙沿房间右界收口
    g.fillStyle(0x5d4a33);
    g.fillRect(0, top, WORLD_WIDTH, TILE); // 北墙（第 0 行，门开在这里）
    g.fillRect(0, bottom - TILE, WORLD_WIDTH, TILE); // 南墙
    g.fillRect(roomLeft - TILE, top + TILE, TILE, REGION_HEIGHT - 2 * TILE); // 西墙
    g.fillRect(roomRight, top + TILE, TILE, REGION_HEIGHT - 2 * TILE); // 东墙

    // 木地板：底色 + 逐行深浅交替的木板 + 错缝拼缝。
    // 之前只有稀疏两条缝，中央整片均匀棕，显得空；现在每行木板略有色差，
    // 纵向缝按行错开，远看是「一块块木板」而不是一整块平棕。
    const roomTop = top + TILE;
    const roomBottom = bottom - TILE;
    g.fillStyle(0x8a6a45);
    g.fillRect(roomLeft, roomTop, roomRight - roomLeft, roomBottom - roomTop);
    // 隔行木板压深一层，形成横向板条节奏
    g.fillStyle(0x81623e, 0.55);
    for (let row = 1; row < (REGION_HEIGHT - 2 * TILE) / TILE; row += 2) {
      g.fillRect(roomLeft, roomTop + row * TILE, roomRight - roomLeft, TILE);
    }
    // 拼缝：横向每 TILE 一条；纵向缝按行错开半块，避免整齐棋盘
    g.lineStyle(1, 0x6b5233, 1);
    for (let y = roomTop; y <= roomBottom; y += TILE) {
      g.lineBetween(roomLeft, y, roomRight, y);
    }
    let rowIdx = 0;
    for (let y = roomTop; y < roomBottom - TILE; y += TILE) {
      const offset = rowIdx % 2 === 0 ? 0 : TILE * 2;
      for (let x = roomLeft + offset + TILE * 4; x < roomRight - TILE; x += TILE * 4) {
        g.lineBetween(x, y, x, y + TILE);
      }
      rowIdx += 1;
    }

    // 门口：北墙在门洞格（DOOR_ROOM）处开缺口 —— 门框与门扇由 createPortalArt
    // 画在上面，这里只负责把墙挖开，别在墙上留一块「亮黄贴纸」似的门槛
    const doorX = DOOR_ROOM.x * TILE;
    g.fillStyle(0x8a6a45);
    g.fillRect(doorX, top, TILE, TILE);

    // 家什：床（西侧）、桌（门右）、书架（北墙东）、木箱与水缸（南侧）、地毯（中央）。
    // 2026-11-25 房间收窄到 1..37 列后，全部家具压进 roomLeft..roomRight 内，分区贴墙摆放。
    const bedX = TILE * 2;
    const bedY = top + TILE * 2;
    if (!this.placeProp(PROP_BED, bedX, bedY, 96, 144)) {
      g.fillStyle(0x7a4a33);
      g.fillRect(bedX, bedY, 96, 144);
      g.fillStyle(0xd9c9a3);
      g.fillRect(bedX + 6, bedY + 6, 84, 132);
      g.fillStyle(0xf0e6d0);
      g.fillRect(bedX + 6, bedY + 6, 84, 34);
    }

    // 桌：门的右侧，与门留出一格多，进出不别扭
    const tableX = 560;
    const tableY = top + TILE * 3;
    if (!this.placeProp(PROP_TABLE, tableX, tableY, 116, 64)) {
      g.fillStyle(0x6f5442);
      g.fillRect(tableX, tableY, 116, 64);
      g.fillStyle(0x8a6a45);
      g.fillRect(tableX + 6, tableY + 6, 104, 52);
    }

    // 书架：贴北墙东侧。x 刻意避开右上角的小地图（它是 HUD，会盖住世界，
    // 摆在那底下等于没摆）
    const shelfX = 960;
    if (!this.placeProp(PROP_BOOKSHELF, shelfX, top + TILE, 120, 74)) {
      g.fillStyle(0x6f5442);
      g.fillRect(shelfX, top + TILE, 120, 74);
      g.fillStyle(0x4a3826);
      g.fillRect(shelfX + 6, top + TILE + 6, 108, 26);
      g.fillRect(shelfX + 6, top + TILE + 40, 108, 26);
      // 书脊：一排小色块，远看就是「有书」
      const spine = [0xa45252, 0x4e6b58, 0xd9c9a3, 0x8d5a3e, 0x5b6b72];
      spine.forEach((c, i) => {
        g.fillStyle(c, 1);
        g.fillRect(shelfX + 10 + i * 20, top + TILE + 9, 14, 20);
        g.fillRect(shelfX + 10 + i * 20, top + TILE + 43, 14, 20);
      });
    }

    // 木箱（西南）与水缸（南墙中部）
    g.fillStyle(0x6f5442);
    g.fillRect(TILE * 2, bottom - TILE * 4, 56, 56);
    g.fillStyle(0x8a6a45);
    g.fillRect(TILE * 2 + 5, bottom - TILE * 4 + 5, 46, 46);
    g.lineStyle(2, 0x5b3d26, 1);
    g.strokeRect(TILE * 2 + 5, bottom - TILE * 4 + 5, 46, 46);

    // 水缸（方块桶身 + 高光）
    const jarX = 300;
    const jarY = bottom - TILE * 2 - 30;
    if (!this.placeProp(PROP_WATERJAR, jarX, jarY, 64, 60)) {
      g.fillStyle(0x5b6b72);
      g.fillRect(jarX, jarY, 64, 60);
      g.fillStyle(0x6f8189);
      g.fillRect(jarX + 4, jarY - 10, 56, 12);
    }

    // 地毯（方块矩形）：居中于收窄后的房间，而非世界中央
    const rugCx = (roomLeft + roomRight) / 2;
    g.fillStyle(0xa45252, 0.45);
    g.fillRect(rugCx - 120, top + REGION_HEIGHT / 2 - 60, 240, 120);

    // ---- 沿墙补充家具：把超宽房间分区，消除中央大片空地感；全部贴墙、不挡门与主通道 ----
    // 东墙衣柜（双门立柜）
    const wardX = roomRight - 96;
    const wardY = top + 180;
    if (!this.placeProp(PROP_WARDROBE, wardX, wardY, 88, 180)) {
      g.fillStyle(0x6f5442);
      g.fillRect(wardX, wardY, 88, 180);
      g.fillStyle(0x8a6a45);
      g.fillRect(wardX + 6, wardY + 6, 36, 168);
      g.fillRect(wardX + 46, wardY + 6, 36, 168);
      g.fillStyle(0x3d2f18);
      g.fillRect(wardX + 26, wardY + 86, 3, 10); // 左门钮
      g.fillRect(wardX + 50, wardY + 86, 3, 10); // 右门钮
    }

    // 北墙长条案（门西侧空档），案上两只小陶罐
    const sideX = 280;
    const sideY = top + 44;
    if (!this.placeProp(PROP_SIDEBOARD, sideX, sideY, 220, 56)) {
      g.fillStyle(0x6f5442);
      g.fillRect(sideX, sideY, 220, 36);
      g.fillStyle(0x8a6a45);
      g.fillRect(sideX + 6, sideY + 6, 208, 24);
      g.fillStyle(0x9a7d5a);
      g.fillCircle(sideX + 40, sideY - 4, 9);
      g.fillCircle(sideX + 90, sideY - 2, 7);
    }

    // 南墙矮柜
    const cabX = 360;
    const cabY = bottom - 76;
    if (!this.placeProp(PROP_CABINET, cabX, cabY, 200, 52)) {
      g.fillStyle(0x6f5442);
      g.fillRect(cabX, cabY, 200, 52);
      g.fillStyle(0x8a6a45);
      g.fillRect(cabX + 6, cabY + 6, 188, 40);
      g.lineStyle(1, 0x5b3d26, 1);
      g.strokeRect(cabX + 6, cabY + 6, 90, 40);
      g.strokeRect(cabX + 104, cabY + 6, 90, 40);
    }

    // 两盆绿植柔化墙角（东柜旁、北案西端）
    const plant = (px: number, py: number): void => {
      if (!this.placeProp(PROP_PLANT, px, py + 14, 36, 30, 0.5, 1)) {
        g.fillStyle(0x7a5a38); // 花盆
        g.fillRect(px - 9, py, 18, 14);
        g.fillStyle(0x4e7a3e); // 叶
        g.fillCircle(px, py - 6, 9);
        g.fillCircle(px - 7, py - 2, 6);
        g.fillCircle(px + 7, py - 2, 6);
      }
    };
    plant(roomRight - 140, bottom - 40);
    plant(180, top + 40);

    // ---- 四组新增陈设（2026-11-25）；房间收窄到 1..37 列后，按西粮储 / 中央茶席 / 东柜架三区重排 ----
    // 坐具：木桌东侧添矮凳与矮几，桌面搁一盏油灯
    if (!this.placeProp(PROP_STOOL, 600, top + TILE * 4 + 8, 39, 40)) {
      g.fillStyle(0x8a6a45);
      g.fillRect(600, top + TILE * 4 + 8, 39, 40);
    }
    if (!this.placeProp(PROP_TEATABLE, 700, top + TILE * 4, 58, 46)) {
      g.fillStyle(0x6f5442);
      g.fillRect(700, top + TILE * 4, 58, 46);
    }
    if (!this.placeProp(PROP_OILLAMP, 600, top + TILE * 3 + 12, 32, 46)) {
      g.fillStyle(0x6f5442);
      g.fillRect(600, top + TILE * 3 + 12, 32, 46);
    }

    // 粮储：进门西侧一组（米缸、柴垛）；粮囤靠东墙
    if (!this.placeProp(PROP_RICEJAR, 300, top + TILE * 8, 52, 52)) {
      g.fillStyle(0x7a5238);
      g.fillRect(300, top + TILE * 8, 52, 52);
    }
    if (!this.placeProp(PROP_FIREWOOD, 360, top + TILE * 8 + 20, 65, 52)) {
      g.fillStyle(0x8a6a45);
      g.fillRect(360, top + TILE * 8 + 20, 65, 52);
    }
    if (!this.placeProp(PROP_GRAINSTORE, 900, top + TILE * 8 + 20, 55, 74)) {
      g.fillStyle(0xb98a4e);
      g.fillRect(900, top + TILE * 8 + 20, 55, 74);
    }

    // 生活器物：地毯上一席茶（蒲团 + 茶具）；水桶扁担靠东墙
    if (!this.placeProp(PROP_CUSHION, 520, top + TILE * 10 + 24, 37, 30)) {
      g.fillStyle(0xc9a76a);
      g.fillRect(520, top + TILE * 10 + 24, 37, 30);
    }
    if (!this.placeProp(PROP_TEASERVICE, 620, top + TILE * 10 + 16, 53, 42)) {
      g.fillStyle(0x6f5442);
      g.fillRect(620, top + TILE * 10 + 16, 53, 42);
    }
    if (!this.placeProp(PROP_BUCKET, 1040, top + TILE * 12, 66, 52)) {
      g.fillStyle(0x8a6a45);
      g.fillRect(1040, top + TILE * 12, 66, 52);
    }

    // 墙面装饰：贴北墙下沿 —— 挂饰、中堂挂画；竹帘挂北墙东侧
    if (!this.placeProp(PROP_SCROLL, 580, top + TILE, 53, 76)) {
      g.fillStyle(0xd9c9a3);
      g.fillRect(580, top + TILE, 53, 76);
    }
    if (!this.placeProp(PROP_HANG_GARLAND, 520, top + TILE, 46, 66)) {
      g.fillStyle(0xa45252);
      g.fillRect(520, top + TILE, 46, 66);
    }

    // ---- 第二批四件：东墙带一组（长凳、木箱、酒坛、笸箩）----
    if (!this.placeProp(PROP_BENCH, 880, top + TILE * 4 + 8, 66, 34)) {
      g.fillStyle(0x8a6a45);
      g.fillRect(880, top + TILE * 4 + 8, 66, 34);
    }
    if (!this.placeProp(PROP_WOODCHEST, 960, top + TILE * 5 + 20, 55, 44)) {
      g.fillStyle(0x6f5442);
      g.fillRect(960, top + TILE * 5 + 20, 55, 44);
    }
    if (!this.placeProp(PROP_WINEJAR, 1040, top + TILE * 4 + 16, 38, 54)) {
      g.fillStyle(0x5b3d26);
      g.fillRect(1040, top + TILE * 4 + 16, 38, 54);
    }
    if (!this.placeProp(PROP_BASKET, 1100, top + TILE * 7 + 24, 42, 26)) {
      g.fillStyle(0xc9b06a);
      g.fillRect(1100, top + TILE * 7 + 24, 42, 26);
    }
    // 竹帘挂北墙东侧，与东柜同一屏
    if (!this.placeProp(PROP_BAMBOO_BLIND, 1090, top + TILE, 50, 72)) {
      g.fillStyle(0xc9b06a);
      g.fillRect(1090, top + TILE, 50, 72);
    }
  }

  /**
   * 三间邻居室内（陈伯 / 阿云 / 小满）。
   *
   * 与自家屋内同模型：独占一屏、四面墙贴屏幕四边、四周留一圈墙。结构复用
   * createRoom 的墙—地板—家具次序，只换地板/地毯/木作配色与少量家具摆位，
   * 避免三间屋子一个模子糊出来。门格在北墙首行，出室回村由 DOORS 传送。
   */
  private createNeighborRooms(): void {
    const palettes: Record<string, {
      wall: number;
      floor: number;
      floorAlt: number;
      seam: number;
      rug: number;
      wood: number;
      woodInner: number;
      bed: number;
      bedSheet: number;
      bedPillow: number;
    }> = {
      n1: {
        wall: 0x5d4a33, floor: 0x8a6a45, floorAlt: 0x81623e, seam: 0x6b5233,
        rug: 0x7a6a52, wood: 0x6f5442, woodInner: 0x8a6a45,
        bed: 0x7a4a33, bedSheet: 0xd9c9a3, bedPillow: 0xf0e6d0,
      },
      n2: {
        wall: 0x6b4f3a, floor: 0x9a7a52, floorAlt: 0x8f7148, seam: 0x755a3a,
        rug: 0xa45252, wood: 0x7a5a45, woodInner: 0x9a7a52,
        bed: 0x8a5540, bedSheet: 0xe6d3b0, bedPillow: 0xf4ecda,
      },
      n3: {
        wall: 0x554a38, floor: 0x7f7a52, floorAlt: 0x757048, seam: 0x615c3a,
        rug: 0x4e6b58, wood: 0x63563f, woodInner: 0x7f7a52,
        bed: 0x6a5a40, bedSheet: 0xd8dcc0, bedPillow: 0xeef0dc,
      },
    };

    for (const room of NEIGHBOR_ROOMS) {
      this.drawNeighborRoom(room.regionId, room.houseX, palettes[room.regionId]);
    }
  }

  /** 画单间邻居室内：墙、木地板、门槛、基础家具、绿植与出门提示。 */
  private drawNeighborRoom(
    regionId: RegionId,
    doorX: number,
    p: { wall: number; floor: number; floorAlt: number; seam: number; rug: number; wood: number; woodInner: number; bed: number; bedSheet: number; bedPillow: number },
  ): void {
    const bg = this.add.graphics().setDepth(DEPTH_BACKDROP);
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);

    const top = regionFirstRow(regionId) * TILE;
    const bottom = top + REGION_HEIGHT;
    // 与自家屋同宽收窄（2026-11-25 方案①）：1..37 列，右侧超出列数压成深墙色背景
    const roomLeft = ROOM_RECT.x1 * TILE;
    const roomRight = (ROOM_RECT.x2 + 1) * TILE;
    const roomTop = top + TILE;
    const roomBottom = bottom - TILE;

    // 整屏深墙底色：小室之外的不可走区域压在这层下面（向左多铺一格盖住相机左探边角）
    bg.fillStyle(0x463826);
    bg.fillRect(-TILE, top, WORLD_WIDTH + 2 * TILE, REGION_HEIGHT);

    // 四面墙：北/南墙整屏封合，西墙贴房间左界，东墙沿房间右界收口
    g.fillStyle(p.wall);
    g.fillRect(0, top, WORLD_WIDTH, TILE); // 北墙（门开在这里）
    g.fillRect(0, bottom - TILE, WORLD_WIDTH, TILE); // 南墙
    g.fillRect(roomLeft - TILE, top + TILE, TILE, REGION_HEIGHT - 2 * TILE); // 西墙
    g.fillRect(roomRight, top + TILE, TILE, REGION_HEIGHT - 2 * TILE); // 东墙

    // 木地板：底色 + 隔行板条 + 横向拼缝
    g.fillStyle(p.floor);
    g.fillRect(roomLeft, roomTop, roomRight - roomLeft, roomBottom - roomTop);
    g.fillStyle(p.floorAlt, 0.55);
    for (let row = 1; row < (REGION_HEIGHT - 2 * TILE) / TILE; row += 2) {
      g.fillRect(roomLeft, roomTop + row * TILE, roomRight - roomLeft, TILE);
    }
    g.lineStyle(1, p.seam, 1);
    for (let y = roomTop; y <= roomBottom; y += TILE) {
      g.lineBetween(roomLeft, y, roomRight, y);
    }

    // 门槛（北墙门洞格，与 DOORS 室内门格对应）：只把墙挖开，门由门户层画
    const doorPx = doorX * TILE;
    g.fillStyle(p.floor);
    g.fillRect(doorPx, top, TILE, TILE);

    // 床（西侧）
    const bedX = TILE * 2;
    const bedY = top + TILE * 2;
    if (!this.placeProp(PROP_BED, bedX, bedY, 96, 144)) {
      g.fillStyle(p.bed);
      g.fillRect(bedX, bedY, 96, 144);
      g.fillStyle(p.bedSheet);
      g.fillRect(bedX + 6, bedY + 6, 84, 132);
      g.fillStyle(p.bedPillow);
      g.fillRect(bedX + 6, bedY + 6, 84, 34);
    }

    // 桌（北墙偏东，进门不挡主通道）
    const tableX = TILE * 20;
    const tableY = top + TILE * 3;
    if (!this.placeProp(PROP_TABLE, tableX, tableY, 116, 64)) {
      g.fillStyle(p.wood);
      g.fillRect(tableX, tableY, 116, 64);
      g.fillStyle(p.woodInner);
      g.fillRect(tableX + 6, tableY + 6, 104, 52);
    }

    // 东墙立柜
    const wardX = roomRight - 96;
    const wardY = top + 180;
    if (!this.placeProp(PROP_WARDROBE, wardX, wardY, 88, 180)) {
      g.fillStyle(p.wood);
      g.fillRect(wardX, wardY, 88, 180);
      g.fillStyle(p.woodInner);
      g.fillRect(wardX + 6, wardY + 6, 36, 168);
      g.fillRect(wardX + 46, wardY + 6, 36, 168);
    }

    // 地毯（中央）：居中于收窄后的房间
    const rugCx = (roomLeft + roomRight) / 2;
    g.fillStyle(p.rug, 0.45);
    g.fillRect(rugCx - 120, top + REGION_HEIGHT / 2 - 60, 240, 120);

    // 一盆绿植柔化墙角
    const plantPx = roomRight - 131;
    const plantPy = bottom - 26;
    if (!this.placeProp(PROP_PLANT, plantPx, plantPy, 36, 30, 0.5, 1)) {
      g.fillStyle(0x7a5a38);
      g.fillRect(roomRight - 140, bottom - 40, 18, 14);
      g.fillStyle(0x4e7a3e);
      g.fillCircle(roomRight - 131, bottom - 46, 9);
      g.fillCircle(roomRight - 138, bottom - 42, 6);
      g.fillCircle(roomRight - 124, bottom - 42, 6);
    }

    // ---- 各屋限量陈设（2026-11-25 AI 生图补品类）----
    // 四屋同补「坐具茶几 / 粮储收纳 / 生活器物 / 墙面装饰」四组，但每屋只取一组主调、
    // 配各自的地板与墙色 —— 三间屋子不再是同一个空模子。
    // 三屋的门不在同一格（陈伯 224 / 阿云 512 / 小满 736），所以各屋按自己的门口算：
    // 坐标落在「推门进来那一屏」内，且避开左侧任务栏遮住的世界 x 段。
    const deco = (art: PropArtAsset, px: number, py: number, w: number, h: number): void => {
      // 新品类纯装饰：缺图时宁可不画，也不回退成一块与画风不符的色块
      this.placeProp(art, px, py, w, h);
    };
    if (regionId === 'n1') {
      // 陈伯家（门 224）· 古朴农事：陶米缸、劈柴垛、矮凳、五谷挂饰
      deco(PROP_RICEJAR, 200, top + TILE * 8, 52, 52);
      deco(PROP_FIREWOOD, 270, top + TILE * 8 + 20, 65, 52);
      deco(PROP_STOOL, 380, top + TILE * 8 + 12, 39, 40);
      deco(PROP_HANG_GARLAND, 300, top + TILE, 46, 66);
    } else if (regionId === 'n2') {
      // 阿云家（门 512）· 清雅待客：矮方几、草编蒲团、茶具托盘、中堂挂画
      deco(PROP_TEATABLE, 400, top + TILE * 8 + 4, 58, 46);
      deco(PROP_CUSHION, 500, top + TILE * 10, 37, 30);
      deco(PROP_TEASERVICE, 560, top + TILE * 8 + 8, 53, 42);
      deco(PROP_SCROLL, 470, top + TILE, 53, 76);
    } else {
      // 小满家（门 736）· 年轻实用：竹编粮囤、水桶扁担、桌上油灯、垂挂竹帘
      deco(PROP_GRAINSTORE, 800, top + TILE * 7 + 24, 55, 74);
      deco(PROP_BUCKET, 880, top + TILE * 9 + 16, 66, 52);
      deco(PROP_OILLAMP, TILE * 21 + 4, top + TILE * 3 + 12, 32, 46);
      deco(PROP_BAMBOO_BLIND, 860, top + TILE, 50, 72);
    }
  }

  /**
   * 矿洞室内（2026-11-21）：村西洞口走进去的一片较小空间。
   *
   * 与邻居室内同一套「四周一圈墙、中间可走」模型，但墙是岩壁、地是碎石泥土，
   * 不摆家具。矿石点位由 facilities 的 mine.visual.spots 直接落在这片地上
   * （createFacilities 按世界像素摆），这里只画围合与地面。
   */
  private createCave(): void {
    // 分层：bg 铺整屏深岩底色（在草地基底之上、小室地面之下）；g 在上层画小室地面、碎石与岩壁条
    const bg = this.add.graphics().setDepth(DEPTH_SCENERY - 0.5);
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);
    const top = regionFirstRow('cave') * TILE;
    const bottom = top + REGION_HEIGHT;

    // 小室矩形（世界格 → 像素）：2026-11-22 起不再铺满整区宽，只围一间封闭小室
    const roomLeft = CAVE_RECT.x1 * TILE;
    const roomRight = (CAVE_RECT.x2 + 1) * TILE;
    const roomTop = CAVE_RECT.y1 * TILE;
    const roomBottom = (CAVE_RECT.y2 + 1) * TILE;

    // 整屏深岩底色：小室之外的不可走区域压在这层下面
    bg.fillStyle(0x3a3f3a);
    bg.fillRect(0, top, WORLD_WIDTH, REGION_HEIGHT);

    // 小室地面：优先铺 AI 洞穴碎石裂岩纹理；缺图时回退程序化泥地底 + 隔行深浅
    const floorW = roomRight - roomLeft;
    const floorH = roomBottom - roomTop;
    if (this.textures.exists(PROP_CAVE_FLOOR.key)) {
      this.add
        .tileSprite(roomLeft + floorW / 2, roomTop + floorH / 2, floorW, floorH, PROP_CAVE_FLOOR.key)
        .setDepth(DEPTH_SCENERY - 0.5);
    } else {
      g.fillStyle(0x6b5a40);
      g.fillRect(roomLeft, roomTop, floorW, floorH);
      g.fillStyle(0x635339, 0.55);
      for (let row = 1; row < floorH / TILE; row += 2) {
        g.fillRect(roomLeft, roomTop + row * TILE, floorW, TILE);
      }
    }
    // 确定性碎石点缀（纹理之外再撒几粒浅色碎石；与岸边杂草同一套种子写法，重开位置不变）
    let seed = 20261121;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    g.fillStyle(0x8a8578, 0.5);
    for (let i = 0; i < 18; i += 1) {
      const sx = roomLeft + 8 + rnd() * (floorW - 16);
      const sy = roomTop + 8 + rnd() * (floorH - 16);
      g.fillRect(sx, sy, 3, 2);
    }

    // 四面岩壁：北/南墙整屏封合，西/东墙沿小室两侧收拢；比地面更冷更暗，上沿压一道深影表示洞顶纵深
    g.fillStyle(0x454a44);
    g.fillRect(0, top, WORLD_WIDTH, TILE); // 北墙（门洞开在这里）
    g.fillRect(0, bottom - TILE, WORLD_WIDTH, TILE); // 南墙
    g.fillRect(roomLeft - TILE, roomTop, TILE, floorH); // 西墙（小室左外）
    g.fillRect(roomRight, roomTop, TILE, floorH); // 东墙（小室右外）
    g.fillStyle(0x33372f, 0.8);
    g.fillRect(0, top, WORLD_WIDTH, 4);
    g.fillRect(0, bottom - TILE, WORLD_WIDTH, 4);

    // 北墙门洞格（与 DOORS 矿洞室内门格对应，x=8）：把墙挖开，露出地面色
    g.fillStyle(0x6b5a40);
    g.fillRect(8 * TILE, top, TILE, TILE);
  }

  /**
   * 院子里的入户门与村口路牌。
   *
   * 从 createRoom 里拆出来：这两样长在院子里，却一度跟着「屋内」的绘制函数走，
   * 于是改屋内布局时会连带动到院子。按所在区域归位之后，
   * 改哪个区域就只动哪个函数。
   */
  private createYardFixtures(): void {
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);

    // 门口那一格不再铺木垫（2026-11-20 删）：旧垫子整块压在屋身贴图里、
    // 玩家根本看不见，走上去就被传走 —— 也就是试玩说的「踩地毯」。
    // 现在门由 createPortalArt 立成真正的门框 + 双扇，门槛石也画在那里；
    // 这里只负责门前的石板路与旁边的灌木。

    // ---- 屋旁灌木与门前石板（星露谷式生活化点缀，纯装饰无碰撞）----
    const houseCx = HOME_CX;
    const houseBaseY = GRID_ORIGIN_Y + 22;

    // 两丛圆灌木：暗底铺大形、中层叠压、亮顶受光，方块堆出圆簇
    const bush = (cx: number, cy: number, s: number): void => {
      g.fillStyle(0x2e6b2a);
      g.fillRect(cx - 14 * s, cy - 10 * s, 28 * s, 12 * s);
      g.fillRect(cx - 9 * s, cy - 16 * s, 18 * s, 8 * s);
      g.fillStyle(0x4f9a38);
      g.fillRect(cx - 11 * s, cy - 12 * s, 22 * s, 9 * s);
      g.fillStyle(0x86c956, 0.9);
      g.fillRect(cx - 6 * s, cy - 16 * s, 9 * s, 4 * s);
    };
    bush(houseCx - 62, houseBaseY + 6, 1);
    bush(houseCx + 62, houseBaseY + 6, 0.9);

    // 门前石板小径：从门槛石往下错位铺三块浅灰石板
    const stoneY = DOOR_YARD.y * TILE + TILE;
    for (let i = 0; i < 3; i += 1) {
      const sy = stoneY + i * TILE;
      const off = i % 2 === 0 ? -6 : 4;
      g.fillStyle(0x9a9084, 0.85);
      g.fillRect(houseCx - 12 + off, sy + 8, 24, 16);
      g.fillStyle(0x7e766c, 0.6);
      g.fillRect(houseCx - 12 + off, sy + 8, 24, 3);
    }
  }

  /**
   * 邻居村 —— 独占一屏。
   *
   * 三座小屋齐刷刷贴着**屏幕顶边**排开，门洞朝下；玩家从村道上来，
   * 走到屋前那一行就是走到了这一屏的北端。屋与屋之间留出四格空隙，
   * 于是「走到屏幕最上面那一条」也是可能的 —— 而不是像重排之前那样，
   * 顶部永远压着一段走不到的空白（那时区域边界离可走区还差 128 px）。
   *
   * 邻居聚居在一个村而不是散在玩家的田里 —— 「专程走访」让社交有了来往成本，
   * 服务交易（修水车/代卖/鱼饵）也自然落在各家门口。
   */
  private createVillage(): void {
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);

    const top = regionFirstRow('village') * TILE; // 1280
    const bottom = top + REGION_HEIGHT; // 1920

    // 贯穿南北的土路：从村屋门前的横街一直铺到村南口。
    // 路肩只压一层很淡的底色做区分，外圈再撒散点过渡，避免一圈硬描边切在草皮上。
    const roadX = 14 * TILE + TILE / 2 - 16;
    const roadTop = top + 4 * TILE;
    const roadH = bottom - roadTop;
    g.fillStyle(0x7f6a44, 0.32);
    g.fillRect(roadX - 2, roadTop, 36, roadH);
    g.fillStyle(0xb29664, 0.62);
    g.fillRect(roadX, roadTop, 32, roadH);

    // 村屋门前的一条横街，把三户人家连起来
    const streetY = VILLAGE_HOUSE_BASE_Y + 8;
    g.fillStyle(0x7f6a44, 0.32);
    g.fillRect(3 * TILE - 2, streetY, 24 * TILE + 4, 26);
    g.fillStyle(0xb29664, 0.62);
    g.fillRect(3 * TILE, streetY + 2, 24 * TILE, 22);

    // 土路泥粒：纵向路带与横街各撒深浅小粒，土路不再是平色块
    let rdSeed = 20261032;
    const drnd = () => {
      rdSeed = (rdSeed * 1664525 + 1013904223) % 4294967296;
      return rdSeed / 4294967296;
    };
    for (let i = 0; i < 120; i += 1) {
      const onVertical = drnd() < 0.6;
      const x = onVertical ? roadX + drnd() * 32 : 3 * TILE + drnd() * 24 * TILE;
      const y = onVertical
        ? top + 4 * TILE + drnd() * (bottom - (top + 4 * TILE))
        : VILLAGE_HOUSE_BASE_Y + 10 + drnd() * 22;
      g.fillStyle(drnd() > 0.5 ? 0xb89c6c : 0x8d7449, 0.55);
      g.fillRect(x, y, 2, 2);
    }

    // 路缘过渡：在土路左右两侧、横街上下缘外缘撒零散泥粒与草屑，
    // 让土路边缘是「慢慢长回草皮」而不是一条直角切线。
    for (let i = 0; i < 70; i += 1) {
      const side = drnd() < 0.5 ? -1 : 1;
      const onVertical = drnd() < 0.6;
      if (onVertical) {
        const x = side < 0 ? roadX - 2 - drnd() * 10 : roadX + 34 + drnd() * 10;
        const y = roadTop + drnd() * roadH;
        g.fillStyle(drnd() < 0.5 ? 0x8d7449 : 0x6f8956, 0.5);
        g.fillRect(x, y, 2, 2);
      } else {
        const y = side < 0 ? streetY - drnd() * 8 : streetY + 26 + drnd() * 8;
        const x = 3 * TILE + drnd() * 24 * TILE;
        g.fillStyle(drnd() < 0.5 ? 0x8d7449 : 0x6f8956, 0.5);
        g.fillRect(x, y, 2, 2);
      }
    }

    // 三座小屋：同一结构、不同主色 —— 靠颜色认出「这是谁家」。
    // x 与各自 NPC 的 houseX 对齐（格中心 = (g+0.5)*TILE），门洞才不会偏。
    // 有素材时统一用木屋贴图（门在贴图底部正中，与 NPC 站位基准一致），
    // 用门垫颜色和门牌区分三家；没有素材时退回程序化彩顶小屋。
    const houseColors: Array<[number, number, number]> = [
      [0x8d5a3e, 0x6d4230, 0xd9c9a3],
      [0x4e6b58, 0x3a5244, 0xcfd8c2],
      [0xa45252, 0x833f3f, 0xe3d2b8],
    ];
    const hasHouseSprite = this.textures.exists(YARD_TEXTURE.house);
    const villageFrame = hasHouseSprite ? this.styleFrame(YARD_TEXTURE.house, 'body', 13, 1, 70, 114) : null;
    NPC_SPOTS.forEach((spot, i) => {
      const [roof, roofDark, wall] = houseColors[i] ?? houseColors[0];
      const houseX = (spot.houseX + 0.5) * TILE;
      if (hasHouseSprite) {
        this.add
          .ellipse(houseX, VILLAGE_HOUSE_BASE_Y + 2, 80, 16, 0x20301a, 0.16)
          .setDepth(DEPTH_SCENERY - 0.2);
      }
      this.add
        .image(
          houseX,
          VILLAGE_HOUSE_BASE_Y,
          hasHouseSprite ? YARD_TEXTURE.house : makeHouseVariant(this, spot.npcId.toLowerCase(), roof, roofDark, wall),
          villageFrame ?? undefined,
        )
        .setOrigin(0.5, 1)
        // 2026-12-08 #321：缩放收到 1.0，使屋顶顶回到村区顶（1280）以内，
        // 不再探进上一区与南墙横带/家具叠压；底面锚点不变，门洞与 NPC 站位对齐不动。
        .setScale(hasHouseSprite ? 1.0 : 1)
        .setDepth(DEPTH_SCENERY);
    });

    // 各家门口不再铺门垫（2026-11-20 删）：那几块亮黄贴片既是「踩上就传」的
    // 提示，又和邻居脚底打架。现在门口是门框 + 门帘（createPortalArt），
    // 两处出口也改成了立在边界上的门框，这里只留村道与横街。

    // ---- 矿洞入口（2026-11-21）：村西山坡的一处可进入洞口 ----
    // 岩坡 + 深色洞口 + 木撑；朝洞口推门即进洞内小空间（门户 mine-out），
    // 矿石都摆在洞里，户外不再摆碎石场与矿石点。
    const mx = 3 * TILE;
    const my = 50 * TILE;
    // 岩坡底衬换 AI 石堆位图；位图不含门洞，门洞暗口与木撑由程序化图形压在上面。
    if (!this.placeProp(PROP_HILLSIDE, mx, my, 10 * TILE, 3 * TILE)) {
      g.fillStyle(0x5a6058, 0.95); // 岩坡
      g.fillRect(mx, my, 10 * TILE, 3 * TILE);
      g.fillStyle(0x6e7681, 0.9);
      g.fillRect(mx + TILE, my + 6, 8 * TILE, 2 * TILE);
    }
    // 洞口暗口与木撑：横向中心对齐 mine-out 门户（第 8 格），宽度收进门洞 40px；
    // 底边对齐门槛线 sill=(51+1)*TILE，洞口与木撑都不越过门槛线往下探到岩坡碎石脚。
    const caveCx = (8 + 0.5) * TILE;
    const caveW = 40;
    const caveSill = (51 + 1) * TILE;
    const caveH = 56;
    g.fillStyle(0x2b2620, 1); // 洞口
    g.fillRect(caveCx - caveW / 2, caveSill - caveH, caveW, caveH);
    g.fillStyle(0x171310, 1);
    g.fillRect(caveCx - caveW / 2 + 5, caveSill - caveH + 6, caveW - 10, caveH - 6);
    g.fillStyle(0x8d7449, 0.7); // 洞口木撑
    g.fillRect(caveCx - caveW / 2 - 4, caveSill - caveH, 4, caveH);
    g.fillRect(caveCx + caveW / 2, caveSill - caveH, 4, caveH);
    g.fillRect(caveCx - caveW / 2 - 4, caveSill - caveH - 4, caveW + 8, 4);
  }

  /**
   * 村道告示板（A5 界面）：只读查看最近委托，交差必须找发布邻居。
   * 落点在纵向土路西侧，不额外占阻挡格；远处点击会提示先走近。
   */
  private createQuestBoard(): void {
    const x = this.tileCenterX(QUEST_BOARD.x);
    const y = this.tileCenterY(QUEST_BOARD.y);
    const g = this.add.graphics().setDepth(DEPTH_SCENERY + 0.4);

    // 两根木腿 + 双层木牌，和村口门框同一套暖木语言。
    g.fillStyle(0x4b3526, 1);
    g.fillRect(x - 16, y + 2, 5, 25);
    g.fillRect(x + 11, y + 2, 5, 25);
    g.fillStyle(0x5e402c, 1);
    g.fillRect(x - 25, y - 23, 50, 31);
    g.fillStyle(0x9a7045, 1);
    g.fillRect(x - 22, y - 20, 44, 25);
    g.fillStyle(0xd2b47a, 0.9);
    g.fillRect(x - 19, y - 17, 38, 19);
    addText(this, x, y - 8, '告示', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#4b3526',
      fontStyle: 'bold',
    }).setOrigin(0.5, 0.5).setDepth(DEPTH_SCENERY + 0.5);

    this.questBoardHit = this.add
      .rectangle(x, y, 58, 58, 0xffffff, 0.001)
      .setDepth(DEPTH_SCENERY + 0.6);
    this.questBoardHit.setInteractive({ useHandCursor: true });
    this.questBoardHit.on('pointerdown', () => {
      const distance = Math.abs(this.tx - QUEST_BOARD.x) + Math.abs(this.ty - QUEST_BOARD.y);
      if (distance > 1) {
        bus.emit('ui:message', { text: '走到村道告示板跟前再看', kind: 'warn' });
        return;
      }
      bus.emit('ui:questBoardRequested', {});
    });
  }

  /**
   * 自家门口出货箱（A6 界面）：点箱开只读+入箱面板，换日统一结算。
   * 放在农舍东墙外一格，玩家出门右转就能看到；不阻挡走位。
   */
  private createDeliveryBox(): void {
    const x = this.tileCenterX(DELIVERY_BOX.x);
    const y = this.tileCenterY(DELIVERY_BOX.y);
    const g = this.add.graphics().setDepth(DEPTH_SCENERY + 0.4);

    g.fillStyle(0x2f2118, 0.35);
    g.fillRect(x - 20, y + 9, 42, 12);
    g.fillStyle(0x6b4a30, 1);
    g.fillRect(x - 19, y - 3, 38, 24);
    g.fillStyle(0x9a7045, 1);
    g.fillRect(x - 16, y, 32, 18);
    g.fillStyle(0x5b3d27, 1);
    g.fillRect(x - 19, y - 10, 38, 9);
    g.fillStyle(0xd1a24b, 1);
    g.fillRect(x - 4, y - 2, 8, 7);
    g.lineStyle(1, 0x3d2a1c, 1);
    g.strokeRect(x - 16, y, 32, 18);
    addText(this, x, y - 6, '出货', {
      fontFamily: FONT_FAMILY,
      fontSize: '8px',
      color: '#f4e6c8',
    }).setOrigin(0.5, 0.5).setDepth(DEPTH_SCENERY + 0.5);

    this.deliveryBoxHit = this.add
      .rectangle(x, y, 54, 54, 0xffffff, 0.001)
      .setDepth(DEPTH_SCENERY + 0.6);
    this.deliveryBoxHit.setInteractive({ useHandCursor: true });
    this.deliveryBoxHit.on('pointerdown', () => {
      const distance = Math.abs(this.tx - DELIVERY_BOX.x) + Math.abs(this.ty - DELIVERY_BOX.y);
      if (distance > 1) {
        bus.emit('ui:message', { text: '走到自家门口的出货箱跟前再打开', kind: 'warn' });
        return;
      }
      bus.emit('ui:deliveryBoxRequested', {});
    });
  }

  /**
   * 河边 —— 独占一屏：上半屏是草岸，下半屏是河面。
   *
   * 水面不可走但可点击：手持鱼竿、身边有鱼饵，点水面即垂钓。
   * 水车立在河面西端 —— 修好前不存在，修好后缓缓转动（500 文买来的实物）。
   *
   * 上岸那一行（第 0 行）就是屏幕顶边，玩家从村里过来一眼能把整条河看全。
   */
  private createRiver(): void {
    const waterKey = makeWaterTexture(this);

    const waterTop = WATER_RECT.y1 * TILE; // 河面顶端（第 10 行）
    const waterH = (WATER_RECT.y2 - WATER_RECT.y1 + 1) * TILE;

    this.add
      .tileSprite(WORLD_WIDTH / 2, waterTop + waterH / 2, WORLD_WIDTH, waterH, waterKey)
      .setDepth(DEPTH_SCENERY);

    // 对岸青山剪影：衬在水后、只露在不可走水面内（峰尖不越岸线），零碰撞。
    // 两层台阶山：远层淡而高、近层深而低，形成参考图的远景分层。
    const mtn = this.add.graphics().setDepth(DEPTH_SCENERY - 0.5);
    const ridge = (startX: number, peakY: number, base: number, w: number, color: number, alpha: number) => {
      mtn.fillStyle(color, alpha);
      const steps = 5;
      for (let s = 0; s < steps; s += 1) {
        const half = (w / 2) * (1 - s / steps);
        const y = peakY + ((base - peakY) / steps) * s;
        mtn.fillRect(startX + w / 2 - half, y, half * 2, (base - peakY) / steps + 1);
      }
    };
    for (let x = 0; x < WORLD_WIDTH; x += 320) {
      ridge(x + 40, waterTop - 14, waterTop + 16, 200, ENV.mountainFar, 0.5);
    }
    for (let x = 0; x < WORLD_WIDTH; x += 320) {
      ridge(x + 170, waterTop - 6, waterTop + 16, 220, ENV.stoneDark, 0.55);
    }

    // 岸线：浅色沙石描出「这里可以站」。分三层做草→沙→水的过渡：
    // 上缘浅沙渐隐带融进草皮，主体沙带承载落点，下缘湿沙贴水线，避免一条硬切色带。
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);
    g.fillStyle(0xd8c69c, 0.35);
    g.fillRect(0, waterTop - 20, WORLD_WIDTH, 7);
    g.fillStyle(0xc9b489, 0.92);
    g.fillRect(0, waterTop - 14, WORLD_WIDTH, 14);
    g.fillStyle(0xdfd1ad, 0.95);
    g.fillRect(0, waterTop - 14, WORLD_WIDTH, 3);
    g.fillStyle(0x9d8a63, 0.75);
    g.fillRect(0, waterTop - 4, WORLD_WIDTH, 4);

    // 岸线沙砾：沿水边线撒深浅小粒，避免一条平色带
    let sgSeed = 20261031;
    const srnd = () => {
      sgSeed = (sgSeed * 1664525 + 1013904223) % 4294967296;
      return sgSeed / 4294967296;
    };
    for (let i = 0; i < 120; i += 1) {
      const x = srnd() * WORLD_WIDTH;
      const y = waterTop - 20 + srnd() * 20;
      g.fillStyle(srnd() > 0.5 ? 0xe3d6b4 : 0xa8976f, 0.6);
      g.fillRect(x, y, 2, 2);
    }

    // 岸边杂草与碎石：给「草→沙→水」这条硬切过渡加上可看的层次。
    // 只在沙带上方 0–30px 范围内撒，密度刻意压低 —— 岸边是钓鱼位，
    // 铺满了会挡住浮标与咬钩提示。
    const shoreWeeds = makeWeedTextures(this);
    const shoreRockKey = makeRockTexture(this);
    let shoreSeed = 20261118;
    const shoreRnd = () => {
      shoreSeed = (shoreSeed * 1664525 + 1013904223) % 4294967296;
      return shoreSeed / 4294967296;
    };
    const dockX0 = DOCK_RECT.x1 * TILE - 16;
    const dockX1 = (DOCK_RECT.x2 + 1) * TILE + 16;
    const nearDock = (x: number): boolean => x > dockX0 && x < dockX1;
    const nearBamboo = (x: number): boolean =>
      Math.abs(x - 27 * TILE) < 24 || Math.abs(x - 47 * TILE) < 24;
    for (let i = 0; i < 36; i += 1) {
      const x = shoreRnd() * WORLD_WIDTH;
      // 避让回村小路（格 4 一带）、渡口码头与竹丛，否则草会踩在路牌、码头与竹丛上
      if (Math.abs(x - (4 * TILE + 16)) < 64) continue;
      if (nearDock(x) || nearBamboo(x)) continue;
      const y = waterTop - 8 - shoreRnd() * 26;
      if (shoreRnd() < 0.72) {
        const t = resolveWeedTex(this, shoreWeeds, Math.floor(shoreRnd() * shoreWeeds.length));
        this.add
          .image(x, y, t.key, t.frame)
          .setScale(t.base * 0.5)
          .setDepth(DEPTH_SCENERY + 0.5)
          .setAlpha(0.92);
      } else {
        const r = resolveRockTex(this, shoreRockKey);
        this.add.image(x, y, r.key, r.frame).setScale(r.base * 0.45).setDepth(DEPTH_SCENERY + 0.5);
      }
    }

    // 芦苇丛：沿水岸成簇点缀，标示水陆交界；避让渡口码头、竹丛与回村小路。
    // 确定性序列取值，不抽随机数，同一天读档/重开排布一致。
    const reedKey = makeReedTexture(this);
    let reedSeed = 20261128;
    const reedRnd = () => {
      reedSeed = (reedSeed * 1664525 + 1013904223) % 4294967296;
      return reedSeed / 4294967296;
    };
    for (let col = 2; col < 100; col += 1) {
      if (reedRnd() < 0.45) continue;
      const x = col * TILE + 16 + reedRnd() * 12;
      if (nearDock(x) || nearBamboo(x)) continue;
      if (Math.abs(x - (4 * TILE + 16)) < 64) continue;
      const y = waterTop - 12 - reedRnd() * 6;
      const scale = 0.85 + reedRnd() * 0.3;
      this.add
        .image(x, y, reedKey)
        .setOrigin(0.5, 1)
        .setScale(scale)
        .setDepth(DEPTH_SCENERY + 0.6);
    }

    // 回村的门框立在河岸北口（由 createPortalArt 统一画）—— 这里不再铺路牌

    // 水车：修好后立在水面上缓缓转动 —— 花出去的 500 文的实物
    if (flags.waterwheel) this.placeWaterwheel();

    // 已修的话（读档直接进来的情形）也要开始转
    this.unsubscribers.push(
      bus.on('waterwheel:repaired', () => this.placeWaterwheel()),
    );

    // 左右面板收起/展开后中央画框变宽，相机安全内边距要跟着重算 ——
    // 只改 DOM 不改相机 bounds 的话，画面看着空出来了，角色却仍走不过去。
    this.unsubscribers.push(
      bus.on('shell:layoutChanged', () => {
        this.syncCameraRegion();
        this.followPlayer();
      }),
    );
  }

  /**
   * 世界东侧的新地块（2026-10-01 加宽世界时新增）。
   *
   * 加宽地图如果只是把草地拉长，玩家走过去看到的还是一片空 ——
   * 「更大的地图」必须配上「多出来的地方有什么」。这里按《游戏设定》
   * 第六章的分区把它们画出来：
   *
   *   院子东 → 果园（东侧的第一条长期收益线）· 鸡舍 · 晒场作坊
   *   村  东 → 林间（采集/觅食）
   *   河  东 → 渡口（第二条钓鱼位，走远路换更好的鱼）
   *
   * 全部落在 worldMap 已声明为可走的区域内（worldMap.test.ts 有断言守着），
   * 因此「看得见」必然等于「走得到」。
   */
  private createEastAreas(): void {
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);
    const keys = makeSceneryTextures(this);

    // ---- 院子东：果园 ----
    // 果树位置不规则（不排成 3×3 棋盘），与 facilities.ts 果园果子点一一对应。
    // 每项 [格x, 格y]，格中心 = (x+0.5)*TILE；树根在该格底边，树冠在正上方。
    const orchardTrees: ReadonlyArray<readonly [number, number]> = [
      [31, 5], [35, 6], [39, 5],
      [33, 8], [37, 9], [31, 10],
      [39, 8], [35, 11], [38, 10],
    ];
    const orchardTree = this.textures.exists(YARD_TEXTURE.oakTree) ? YARD_TEXTURE.oakTree : keys.tree;
    const orchardFrame = this.textures.exists(YARD_TEXTURE.oakTree) ? this.styleFrame(YARD_TEXTURE.oakTree, 'body', 11, 9, 41, 63) : null;
    for (const [tc, tr] of orchardTrees) {
      const x = (tc + 0.5) * TILE;
      const y = (tr + 1) * TILE;
      this.add.ellipse(x, y - 1, 52, 13, 0x20301a, 0.14).setDepth(DEPTH_SCENERY - 0.2);
      const img = this.add
        .image(x, y, orchardTree, orchardFrame ?? undefined)
        .setOrigin(0.5, 1)
        .setScale(1.2)
        .setDepth(DEPTH_SCENERY);
      this.occluders.push({ img, hidden: false });
    }

    // 晒场：一片压实的浅色地面
    g.fillStyle(0xd8c79a, 0.55);
    g.fillRect(
      WORKSHOP_RECT.x1 * TILE,
      WORKSHOP_RECT.y1 * TILE,
      (WORKSHOP_RECT.x2 - WORKSHOP_RECT.x1 + 1) * TILE,
      (WORKSHOP_RECT.y2 - WORKSHOP_RECT.y1 + 1) * TILE,
    );

    // 晒场摆件（2026-11-20 插画化）：原来这里是一排「深棕矩形 + 两层台阶」的方块缸
    // 和两块「浅棕矩形 + 一边框」的竹匾 —— 在 5 倍相机下全是色块，与已经换成插画的
    // 房子、树、鸡鸭、角色躯干不是一套语言。
    //
    // 三只**可交互**的酱缸不在这里画：它们就是 facility 的产出物点位本体，
    // 由 createFacilities 的 brew 分支直接摆缸的插画（点它 = 放料/起酱）。
    // 这里只摆不参与判定的晒匾与晒秋架，让晒场看起来真在晒东西。
    const traySpots: ReadonlyArray<readonly [number, number]> = [
      [41.6, 16.8],
      [46.4, 18.4],
      [43.2, 19.1],
    ];
    for (const [tc, tr] of traySpots) {
      this.add
        .image((tc + 0.5) * TILE, (tr + 0.5) * TILE, PROP_TRAY.key)
        .setOrigin(0.5, 0.7)
        .setDepth(DEPTH_SCENERY + 0.4);
    }
    // 晒秋架：两根竹竿挂辣椒串、玉米、葫芦 —— 晒场唯一竖起来的东西，
    // 隔着一屏也能认出「这是晒场」，不用看牌子
    this.add
      .image((47 + 0.5) * TILE, (WORKSHOP_RECT.y2 + 0.9) * TILE, PROP_RACK.key)
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_SCENERY + 0.4);

    // ---- 村东：树林（2026-10-04 合并林间 + 树林，捡菌与伐木同一处）----
    // 一整片林子的地面。原来是两块（林间 30–44、树林 45–49），
    // 中间靠压深一档的地面色来暗示「这边捡、那边砍」—— 试玩反馈分不出来，
    // 因为操作方式完全一样、屏幕上也看不出区别。合成一片后这个暗示不再需要。
    g.fillStyle(0x2f4a24, 0.4);
    g.fillRect(
      WOODS_RECT.x1 * TILE,
      WOODS_RECT.y1 * TILE,
      (WOODS_RECT.x2 - WOODS_RECT.x1 + 1) * TILE,
      (WOODS_RECT.y2 - WOODS_RECT.y1 + 1) * TILE,
    );
    // 🔴 所见即所得（2026-10-08）：这里**不再画任何背景林**。
    //
    // 原来画 46 棵装饰树、只有 facilities.spots 那几棵能砍 ——
    // 玩家看到 46 棵树，只有 2 棵动得了。看得见却砍不动是这类游戏里
    // 最伤的一类落差：玩家会以为是操作不对、或者自己没找对地方。
    //
    // 现在林子里出现的每一棵树都来自 facilities 的 spots（全部是 woodSpots），
    // 也就是**每一棵都能砍**。树的数量因此从 46 降到 28 ——
    // 少了很多，但「看见的都能砍」比「数量多」重要得多。
    // 顺带不用再维护「哪棵是背景、哪棵能砍」这份对不上的清单
    // （woodSpotsAt() 也就不需要了）。
    //
    // 密度（每 2 格 1 棵，沿两条走道两侧）已由 spots 的位置直接表达。

    // 林子里的杂草与枯树干（纯装饰，不可点）：让林子不只有树，还有地面细节。
    // 枯树干是短粗棕桩，草是几撇嫩绿短线，错落散布在树间空隙。
    const grassSpots: Array<[number, number]> = [
      [18, 44], [24, 47], [28, 51], [35, 46], [40, 54], [46, 44],
      [52, 49], [58, 46], [64, 52], [72, 47], [79, 50], [86, 46],
      [22, 55], [38, 49], [48, 55], [60, 54], [75, 53], [84, 55],
    ];
    g.lineStyle(1.5, 0x6fae4e, 0.8);
    for (const [gc, gr] of grassSpots) {
      const gx = (gc + 0.5) * TILE;
      const gy = (gr + 0.8) * TILE;
      g.lineBetween(gx - 3, gy, gx - 1, gy - 5);
      g.lineBetween(gx, gy, gx, gy - 6);
      g.lineBetween(gx + 1, gy, gx + 3, gy - 5);
    }
    // 枯树干：短树桩（落地影 + 明暗桩身 + 木纹 + 年轮顶面，不再是一块纯色方柱）
    const stumpSpots: Array<[number, number]> = [
      [26, 45], [44, 51], [56, 44], [69, 52], [82, 47],
    ];
    for (const [sc, sr] of stumpSpots) {
      const sx = (sc + 0.5) * TILE;
      const sy = (sr + 0.6) * TILE;
      // 落地阴影：把桩从草地上「托」起来
      g.fillStyle(0x2b1d10, 0.30);
      g.fillRect(sx - 5, sy + 2, 10, 2);
      // 桩身：左受光中棕 + 右暗边
      g.fillStyle(0x8a6240, 0.95);
      g.fillRect(sx - 3, sy - 8, 4, 10);
      g.fillStyle(0x6b4a2e, 0.95);
      g.fillRect(sx + 1, sy - 8, 2, 10);
      // 木纹竖线
      g.fillStyle(0x54381f, 0.9);
      g.fillRect(sx - 1, sy - 7, 1, 8);
      // 顶面年轮切面：浅棕平切 + 一道心纹
      g.fillStyle(0xb98d5e, 0.95);
      g.fillRect(sx - 3, sy - 8, 6, 2);
      g.fillStyle(0x8a6240, 0.9);
      g.fillRect(sx - 1, sy - 8, 2, 1);
    }

    // 林间**不立路牌**（2026-10-02）：它的用法就该和割草一样 ——
    // 拿着镰刀走过去，看见蘑菇直接点。立一块「林间 · 拾取」的牌子反而把
    // 「这是一片可以进去捡东西的林子」说成了「这里有个需要操作的设施」，
    // 而且牌子上的标语本身也是界面噪声。产出物就摆在林子里，看见了点即可。
    // （⚠️ 若日后还要在区域边界附近加地名：门框与文字由 createExitGate 统一画，
    //  文字默认挂在门框内侧，别自己再贴边放 —— 越过区域边界会画到上一屏去。）
    // 5 个可采点（3 处菌丛 + 2 棵可砍的树）由 facilities 的 spots 标出，
    // 画在上面的这些只是背景林。

    // ---- 村东：预留空地 ----
    // 本区块只留一片泥地底色作村口空地，不画摊位。
    g.fillStyle(0xb8a06a, 0.6);
    g.fillRect(
      VILLAGE_STALL_RECT.x1 * TILE,
      VILLAGE_STALL_RECT.y1 * TILE,
      (VILLAGE_STALL_RECT.x2 - VILLAGE_STALL_RECT.x1 + 1) * TILE,
      (VILLAGE_STALL_RECT.y2 - VILLAGE_STALL_RECT.y1 + 1) * TILE,
    );

    // ---- 河东：渡口 ----
    const dockY = DOCK_RECT.y2 * TILE;
    g.fillStyle(0x8a6a45, 0.95);
    g.fillRect(DOCK_RECT.x1 * TILE, dockY, (DOCK_RECT.x2 - DOCK_RECT.x1 + 1) * TILE, 18);
    g.lineStyle(1, 0x6b5238, 0.9);
    for (let x = DOCK_RECT.x1 * TILE; x <= (DOCK_RECT.x2 + 1) * TILE; x += 24) {
      g.lineBetween(x, dockY, x, dockY + 18);
    }
    // 码头厚度：顶边受光、底边入水阴影，避免一块生硬的棕色长条
    g.fillStyle(0xa58a5e, 0.9);
    g.fillRect(DOCK_RECT.x1 * TILE, dockY, (DOCK_RECT.x2 - DOCK_RECT.x1 + 1) * TILE, 2);
    g.fillStyle(0x24383a, 0.35);
    g.fillRect(DOCK_RECT.x1 * TILE, dockY + 16, (DOCK_RECT.x2 - DOCK_RECT.x1 + 1) * TILE, 2);
    // 渡口不另立「回村里」路牌：河边已经有一块（createRiver），
    // 这里再立一块就是两块牌子、只有一个能用，是重复。渡口的交互点是
    // createFacilities 里那块「渡口 · 下网 今日 N/N」的设施牌

    // 渡口的木水车（2026-11-20）：立在码头**西侧**的岸边，轮子贴水面 ——
    // 河岸原本只有一条木板码头和一大片水，隔着屏幕看是「一条棕色横条」；
    // 加一台提水车，这一带的用途（取水、灌溉、鱼汛）才看得出来。
    // 放西侧而不是东侧：玩家站在渡口（约 36 格）时，东侧 42 格已经压到右侧面板底下
    this.add
      .image((DOCK_RECT.x1 - 1) * TILE, (WATER_RECT.y1 - 0.3) * TILE, PROP_WATERWHEEL.key)
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_SCENERY + 0.5);
    // 河岸竹丛：中式水岸的常见景，也是「岸边 ≠ 空地」的边界提示
    for (const [bc, br] of [[27 * TILE, 69.5 * TILE], [47 * TILE, 69.4 * TILE]] as const) {
      this.add
        .image(bc, br, PROP_BAMBOO.key)
        .setOrigin(0.5, 1)
        .setDepth(DEPTH_SCENERY + 0.6);
    }

    // 钓点标识：码头偏东一端斜插一根钓竿，鱼线垂到水面、下挂红色浮标，
    // 让人一眼看出这里能垂钓。纯装饰，不挂交互热区；位置压在码头板上，
    // 故意留东端一格不立竿，避免压到右侧面板底下。
    const rodX = (DOCK_RECT.x2 - 1) * TILE + 16;
    const rodBaseY = dockY + 14;
    g.lineStyle(2, 0x6b5238, 0.95);
    g.lineBetween(rodX - 6, rodBaseY, rodX + 10, rodBaseY - 16);
    g.lineStyle(1, 0xd8d2c4, 0.8);
    g.lineBetween(rodX + 10, rodBaseY - 16, rodX + 10, dockY + 26);
    g.fillStyle(0xd9534f, 0.95);
    g.fillEllipse(rodX + 10, dockY + 26, 5, 3);
  }

  /**
   * 院子西侧畜棚区（2026-11-24 从村东迁回）。
   *
   * 农田整体东让 4 格后，三座棚贴着世界西缘上下排开，东侧 x4..8 留一条走道：
   * 鸡棚在前、猪棚居中、牛棚在后。棚体改用 AI 生图的透明底插画（茅草 / 赤陶瓦 / 苔瓦），
   * 缺图时回退 makeHouseVariant 的木屋轮廓；棚顶各挂一块深底小牌写名字。
   *
   * 蛋窝也画在这里（位置取 facilities.coop 的 visual.spots，封顶 10 窝），
   * 但窝里有没有蛋由畜牧系统决定，见 renderFacilityPickups。
   */
  private createWestBarns(): void {
    // 踩实的畜棚场：整片浅褐，东侧 x4..8 走道更亮一档，和旁边农田区分开
    const g = this.add.graphics().setDepth(DEPTH_SCENERY - 0.7);
    g.fillStyle(0xbfa773, 0.26);
    g.fillRect(
      LIVESTOCK_RECT.x1 * TILE,
      LIVESTOCK_RECT.y1 * TILE,
      (LIVESTOCK_RECT.x2 - LIVESTOCK_RECT.x1 + 1) * TILE,
      (LIVESTOCK_RECT.y2 - LIVESTOCK_RECT.y1 + 1) * TILE,
    );
    g.fillStyle(0xd6c08c, 0.22);
    g.fillRect(5 * TILE, LIVESTOCK_RECT.y1 * TILE, 4 * TILE, (LIVESTOCK_RECT.y2 - LIVESTOCK_RECT.y1 + 1) * TILE);

    // 东侧木栅栏（阶段 3 起参与碰撞）：把畜棚走道与院子隔开，只在小门格留一道开口。
    // 小门位置见 worldMap.LIVESTOCK_PEN_GATE；上下两段栏杆在门格处断开。
    const fenceX = 8.7 * TILE;
    const gateTop = LIVESTOCK_PEN_GATE.y * TILE;
    const gateBottom = (LIVESTOCK_PEN_GATE.y + 1) * TILE;
    g.lineStyle(3, 0x6b5136, 0.92);
    g.lineBetween(fenceX, 1.2 * TILE, fenceX, gateTop);
    g.lineBetween(fenceX, gateBottom, fenceX, LIVESTOCK_RECT.y2 * TILE);
    g.lineStyle(2, 0x8a6a45, 0.9);
    g.lineBetween(fenceX, 2.4 * TILE, fenceX, gateTop);
    g.lineBetween(fenceX, gateBottom, fenceX, LIVESTOCK_RECT.y2 * TILE);
    g.fillStyle(0x5b4530, 1);
    for (let row = 1.2; row <= LIVESTOCK_RECT.y2; row += 2.2) {
      if (Math.abs(row - LIVESTOCK_PEN_GATE.y) < 0.6) continue; // 小门格不立柱
      g.fillRect(fenceX - 3, row * TILE, 6, 20);
    }
    // 小门两侧门柱 + 一道半掩的短门扇，开口一眼能认出是通道
    g.fillRect(fenceX - 3, gateTop - 4, 6, 14);
    g.fillRect(fenceX - 3, gateBottom - 10, 6, 14);
    g.lineStyle(2, 0x7a5c3a, 0.95);
    g.lineBetween(fenceX - 2, gateTop + 6, fenceX - 16, gateTop + 16);

    const barns = [
      { id: 'barn-chicken', species: 'chicken' as SpeciesId, baseRow: 6, art: PROP_BARN_CHICKEN, roof: 0xb08a5a, roofDark: 0x8a6a42, wall: 0xe8ddc4, name: '鸡棚' },
      { id: 'barn-pig', species: 'pig' as SpeciesId, baseRow: 11, art: PROP_BARN_PIG, roof: 0xa86452, roofDark: 0x82483a, wall: 0xe3cbb0, name: '猪棚' },
      { id: 'barn-cow', species: 'cow' as SpeciesId, baseRow: 15, art: PROP_BARN_COW, roof: 0x7c7452, roofDark: 0x5d563c, wall: 0xd9c39d, name: '牛棚' },
    ] as const;
    const cx = 3 * TILE;
    for (const b of barns) {
      const baseY = (b.baseRow + 1) * TILE;
      this.add.ellipse(cx, baseY - 2, 120, 22, 0x20301a, 0.15).setDepth(DEPTH_SCENERY - 0.25);
      const aiArt = this.textures.exists(b.art.key) ? b.art.key : null;
      this.add
        .image(cx, baseY, aiArt ?? makeHouseVariant(this, b.id, b.roof, b.roofDark, b.wall))
        .setOrigin(0.5, 1)
        .setScale(aiArt ? 1 : 0.98)
        .setDepth(DEPTH_SCENERY);

      // 棚名小牌：钉在棚体正面门楣上，而不是屋顶或屋顶上方 ——
      // 屋顶上方会被标题条裁掉，门楣位置在玩家站到棚前时始终落在可视区。
      const plateY = baseY - 64;
      this.add.rectangle(cx, plateY, 58, 18, 0x3c3020, 0.88).setDepth(DEPTH_SCENERY + 0.9);
      addText(this, cx, plateY, b.name, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#f4e6c8',
      })
        .setOrigin(0.5, 0.5)
        .setDepth(DEPTH_SCENERY + 1);

      // 棚牌热区：点牌子打开该物种的棚舍管理面板（添购 / 扩舍，阶段 3）。
      // 牌子在棚体正面 x3，玩家站东侧走道，距离判定放宽到两格。
      const manageHit = this.add.rectangle(cx, plateY, 58, 22, 0xffffff, 0.001);
      manageHit.setDepth(DEPTH_SCENERY + 1.2);
      manageHit.setInteractive({ useHandCursor: true });
      manageHit.on('pointerdown', () => {
        if (!this.inputGateOpen) return;
        if (Math.abs(3 - this.tx) <= 2 && Math.abs(b.baseRow - this.ty) <= 2) {
          bus.emit('barn:manage', { species: b.species });
        } else {
          bus.emit('ui:message', { text: '走到棚前再管理畜棚', kind: 'warn' });
        }
      });
    }

    // 草编蛋窝：鸡棚前按窝位序号排开，里面有没有蛋由畜牧产出决定
    const coop = FACILITIES.find((f) => f.id === 'coop');
    const nestArt = this.textures.exists(PROP_NEST.key);
    for (const spot of coop?.visual?.spots ?? []) {
      if (nestArt) {
        this.add.image(spot.x, spot.y, PROP_NEST.key).setOrigin(0.5, 0.5).setDepth(DEPTH_SCENERY + 0.9);
      } else {
        g.fillStyle(0xb89a5e, 0.95);
        g.fillRect(spot.x - 14, spot.y - 7, 28, 15);
        g.lineStyle(1, 0x8a6f3e, 0.9);
        g.strokeRect(spot.x - 14, spot.y - 7, 28, 15);
      }
    }
  }

  /**
   * 六处设施的交互标记（果园 / 鸡舍 / 晒场 / 林间 / 渡口 / 矿洞）。
   *
   * 每个设施立一块小木牌，牌上写着**动词 + 今日剩余次数** ——
   * 「今天还能在这儿做几次」是玩家决定行程的直接依据；
   * 不写出来，玩家就只能靠反复试来发现有没有次数，那是纯浪费。
   * 牌子同时也是点击热区（远处的点会提示「走过去再操作」，与 NPC 同一套反馈）。
   *
   * 结算全部在 FacilitySystem 里，这里只管画和转达结果。
   */
  private createFacilities(): void {
    this.facilityLabels = [];
    this.facilityPickups.clear();
    this.brewBadges = [];
    this.tideMarks = [];
    const picks = makePickupTextures(this);

    for (const f of FACILITIES) {
      const x = this.tileCenterX(f.x);
      const y = this.tileCenterY(f.y);

      // 所见即所得（2026-10-09）：不再立「树林·采集 日 6/6」这种文字牌。
      // 产出物（树/果子/蛋）直接摆在场景里，看见什么就点什么。
      // 点击热区下方保留——它只是透明判定区，不再有木牌底板和文字。
      this.facilityLabels.push({ id: f.id, text: addText(this, x, y - 26, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#f4e6c8',
        align: 'center',
        lineSpacing: 2,
      }).setOrigin(0.5, 0.5).setDepth(DEPTH_SCENERY + 2).setAlpha(0) });

      // 牌子热区：覆盖判定半径。这里**仍然要求玩家走到跟前** ——
      // 牌子是一个抽象的点，允许隔空点它会让「走位」这层设计失效
      const r = f.radius * TILE;
      const hit = this.add.rectangle(x, y, r * 2, r * 2, 0xffffff, 0.001).setDepth(DEPTH_SCENERY + 3);
      hit.setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        const current = facility.at(this.tx, this.ty);
        if (current?.id !== f.id) {
          bus.emit('ui:message', { text: `走到${f.name}跟前再操作（${f.verb}）`, kind: 'warn' });
          return;
        }
        // 点牌子 → 敲最近的那个具体产出物。与直接点果子是同一条路径，
        // 免得玩家从牌子进去却得到「凭空少一次」的结果
        const idx = this.nearestSpotIndex(f);
        if (idx === undefined) {
          // 鸡棚：点牌子但手边没蛋，要么今天已经收完，要么鸡已全卖 —— 别拿「明天再来」糊弄
          if (f.id === 'coop') {
            const left = coopEggNestCount(world);
            const hens = coopHenCount(world);
            bus.emit('ui:message', {
              text:
                left > 0
                  ? '走到窝边再收蛋'
                  : hens > 0
                    ? '今天的蛋已经收完了 —— 明天鸡还会再下；喂过且心情上佳的鸡会多下一枚'
                    : '鸡棚里已经没有鸡了',
              kind: 'warn',
            });
            return;
          }
          // 当日没有可采点位就给一句中性反馈；再生等待天数不在界面播报（周期细节见说明面板）
          if (facility.remaining(f) <= 0) {
            bus.emit('ui:message', { text: `${f.name}今天没有可采的`, kind: 'warn' });
          }
          return;
        }
        this.hitFacilitySpot(f, idx);
      });

      // 看得见的产出物 —— 点它本身就是采摘，不必先走到牌子跟前。
      //
      // 为什么这里**不做距离检查**：果子挂在树上、蛋落在草地上，玩家必须先
      // 看见它才点得到，而相机是跟着角色走的 —— 「看得见」已经隐含了「就在附近」。
      // 再叠一层距离判定，只会制造「我就点着那颗果子，它却说让我走近点」这类
      // 说不通的反馈。牌子那条路径保留距离判定，因为它点的是一个抽象的点。
      const spots = f.visual?.spots ?? [];
      if (f.visual) {
        /**
         * 树林的「产出物」是一整棵树，不是小图标（2026-10-04）。
         *
         * 其他设施摆的是果子/蛋/蘑菇这类**摘下来就变小**的东西，
         * 而砍树的对象就是树本身 —— 摆个 32px 的图标在 5 棵树的位置上，
         * 玩家根本不知道那是什么、也不知道该走过去砍。
         * 树贴图复用东侧地块那套（makeSceneryTextures 的 tree），
         * 与林间那一带的树是同一种，语义上「林间捡菌 / 树林伐木」也就读得通了。
         */
        // 只有带树的设施（目前是合并后的树林）才需要树贴图
        const hasTrees = (f.woodSpots?.length ?? 0) > 0;
        // 树插画两个变体（阔叶 / 松柏），按点位序号轮换 —— 一片林子全长一个样
        // 读起来像贴图铺地。缺图（file:// 单文件版、加载失败）回退程序化像素树
        const groveArt = hasTrees
          ? [PROP_TREE_OAK, PROP_TREE_PINE].filter((a) => this.textures.exists(a.key))
          : [];
        const groveFallback = hasTrees ? makeSceneryTextures(this).tree : null;
        this.facilityPickups.set(
          f.id,
          spots.map((s, i) => {
            // 这一格是树还是可摘的东西？**同一处设施里两者混在一起**（合并后），
            // 所以每格各看各的：树画整棵树 + 「可砍」标记，菌丛画小图标。
            // 数据来自 facilities 的 woodSpots（系统层与画面层共用同一份下标）
            const isTree = (f.woodSpots ?? []).includes(i);
            // 树缩到 0.92：1.15 时树冠盖住两格、站在树后的人整个看不见 ——
            // 而「砍倒之前看得见自己站在哪」正是这件事的乐趣所在。
            // 砍倒时也不必再改 scale（原来是靠 1.15/1 区分树与图标）
            // 蛋姿（2026-11-21）：每个窝位固定一种摆放形态，见 EGG_POSES
            const eggPose =
              f.visual!.icon === 'egg' && this.textures.exists(PROP_EGG.key)
                ? EGG_POSES[i % EGG_POSES.length]
                : null;
            // 铜矿石（2026-11-21）：优先用 AI 矿石插画（96×96 缩到约 22px 贴地），
            // 缺图回退 makePickupTextures 的程序化 ore 小方块
            const oreArt =
              f.visual!.icon === 'ore' &&
              ITEM_ART['material:ore'] &&
              this.textures.exists(ITEM_ART['material:ore'].key)
                ? ITEM_ART['material:ore']
                : null;
            const img = isTree
              ? this.add
                  .image(
                    s.x,
                    s.y + 10,
                    groveArt.length ? groveArt[i % groveArt.length].key : groveFallback!,
                  )
                  .setOrigin(0.5, 1)
                  // 插画已按世界像素出图（62 高），不再放大；程序化树仍按 TREE_SCALE
                  .setScale(groveArt.length ? 1 : TREE_SCALE)
              // 酱缸（2026-11-20）：交互点位**本体就是那只缸** —— 原来点位是不可见的，
              // 玩家点的是「一地空地上某个看不见的点」，全靠旁边另一排方块装饰缸暗示。
              // 现在缸自己可点：看见哪只空、哪只满，也就不用猜点在哪
              : f.brew
                ? this.add
                    .image(s.x, s.y + TILE / 2 - 2, PROP_JAR.key)
                    .setOrigin(0.5, 1)
                : oreArt
                  ? this.add
                      .image(s.x, s.y + TILE / 2 - 2, oreArt.key)
                      .setOrigin(0.5, 1)
                      .setScale(ORE_ART_SCALE)
                  : this.add.image(
                      s.x,
                      // 仿参考图（2026-11-21）：蛋是「坐」在窝里的 —— 蛋顶要露出窝沿一截。
                      // 上移量随姿态走（直立露得多、侧躺露得少），见 EGG_POSES。
                      s.y - (eggPose ? eggPose.lift : 0),
                      eggPose ? PROP_EGG.key : picks[f.visual!.icon],
                    );
            img.setDepth(DEPTH_SCENERY + 2);
            // 矿石插画自带目标缩放：渲染复位时按它还原，不被下面的 setScale(1) 覆盖
            if (oreArt) (img as unknown as { baseScale: number }).baseScale = ORE_ART_SCALE;
            // 矿石脚下一层柔和贴地投影：把矿石从碎石泥地上托起来，免得和满地灰白碎石混成一团
            if (f.visual!.icon === 'ore') {
              this.add
                .ellipse(s.x, s.y + TILE / 2 - 2, 24, 8, 0x000000, 0.22)
                .setDepth(DEPTH_SCENERY + 1);
            }
            // 歪的 / 侧躺的蛋：绕自身中心旋转，命中区跟着贴图一起转
            if (eggPose && eggPose.angle !== 0) img.setAngle(eggPose.angle);
            // 小图标（蛋/果/菌/鱼）贴图只有 20~28px，命中区跟着贴图走会偏窄 ——
            // 玩家点在窝边、果旁的空白处就点不到。给它垫一格大的透明命中矩形。
            // 注意 Phaser 命中坐标是「贴图左上角为原点」的局部系（getLocalPoint
            // 会补上 displayOrigin），所以矩形要按贴图尺寸居中换算，
            // 不能直接写 (-TILE/2,-TILE/2) —— 那会把命中区整体偏向左上角半张贴图。
            if (!isTree && !f.brew) {
              img.setInteractive({
                useHandCursor: true,
                hitArea: new Phaser.Geom.Rectangle((img.width - TILE) / 2, (img.height - TILE) / 2, TILE, TILE),
                hitAreaCallback: Phaser.Geom.Rectangle.Contains,
              });
            } else {
              img.setInteractive({ useHandCursor: true });
            }

            // 可砍的树要**看得出来能砍**（2026-10-04）。
            // 截图比对发现：可砍树与背景林是同一张贴图、同样大小，
            // 玩家根本分不出「这棵能砍、那棵只是背景」——
            // 一屏一区把这个问题放大得很明显（整片林子长得一模一样）。
            // 标记只加在可交互的那几棵上，背景树不加。
            // 所见即所得（2026-10-08）：**不再画「可砍」标记**。
            // 标记原本是给「只有 2 棵能砍、其余 44 棵只是背景」这件事打的补丁 ——
            // 现在画面上每一棵树都能砍，标记就成了纯噪声，
            // 而且它会暗示「不是每一棵都能砍」，玩家反而要找「没标记的那些」。
            void isTree;
            // 带上序号：摘掉的必须**是玩家点的那一个**（见 pickedSpots 的注释）
            img.on('pointerdown', () => this.hitFacilitySpot(f, i));
            return img;
          }),
        );
      }

      // 酱缸旁的小字：写缸里腌的是什么、已经几天、再等几天升级（2026-11-20）。
      // 只在带 brew 的设施上建，且按点位序号与 pickups 一一对应
      if (f.brew) {
        this.brewBadges = spots.map((s) =>
          // 缸顶上方 12px：缸贴图 34 高、底边落在格底，字挂在 s.y - 34 才不会压到
          // 站在缸前的角色（原来的 -26 正好落在头顶高度）
          addText(this, s.x, s.y - 34, '', {
            fontFamily: FONT_FAMILY,
            // 8px：缸旁的注脚，不能和人物抢视线（10px 时在缩放后压到脸上了）
            fontSize: '8px',
            color: '#f4e6c8',
            align: 'center',
            lineSpacing: 0,
          })
            .setOrigin(0.5, 1)
            .setDepth(DEPTH_SCENERY + 3),
        );
      }

      // 鱼汛水面的水花（2026-11-20）：只靠一尾小鱼图标藏在 HUD 底下，
      // 玩家根本看不出「今天这处水面有鱼群」。改成一处持续冒水花的水面，
      // 三处水面里只有一处有 —— 「看哪冒水花就往哪撒」这句话才有东西可看。
      if (f.tide) {
        this.tideMarks = spots.map((s) => this.makeTideMark(s.x, s.y));
      }
    }

    // 读档/场景重建后「今日已用次数」可能 > 0，先对齐一次点位记录再画
    this.syncPickedWithFacility();
    this.renderFacilityState();

    // 次数会随使用与换日变化，两处都要刷新（牌子与产出物必须同步）
    this.unsubscribers.push(
      // facility:used **不做对齐**：它在点位记录之前同步到达，此时对齐
      // 会把玩家刚点的那颗挤掉（时序见 syncPickedWithFacility 的注释）
      bus.on('facility:used', () => this.renderFacilityState()),
      // 从畜牧面板收走鸡蛋 → 东棚窝里的蛋同步消失（同一个配额，不能留两处入口的残影）
      bus.on('animal:collected', () => this.renderFacilityState()),
      bus.on('time:changed', () => {
        // 换日：FacilitySystem 的次数清零，点位记录跟着清空
        this.syncPickedWithFacility();
        this.renderFacilityState();
        // 动物系统跨日会结算漏喂心情；等同一轮事件分发完再按最新档位刷新外观
        this.time.delayedCall(0, () => this.refreshAnimalMoods());
      }),
      // 杂草长回来（2026-10-09）：数据层已经把 kind 写回 farm，
      // 但**画面上没人补精灵** —— `debris:regrown` 一直没有订阅者，
      // 于是玩家看到的是「数据里草回来了、画面上还是空的」。
      // 树那边靠 `time:changed` → syncPickedWithFacility → renderFacilityPickups 重画，
      // 杂草没有那条路（它不进 facilities）。
      bus.on('debris:regrown', (p) => {
        // 院区点缀（yard 标记）：按固定点位表补画原处原长相
        if (p.yard) {
          this.drawYardScatterSprite(`${p.x},${p.y}`);
          return;
        }
        this.drawDebrisAt(
          p.x,
          p.y,
          p.kind,
          // 种子按格子算：同一格重复补画会长出同一株草，不会「每次都不一样」
          () => ((p.x * 73856093) ^ (p.y * 19349663) ^ p.day) / 4294967296,
          makeWeedTextures(this),
          makeRockTexture(this),
          makeBranchTexture(this),
        );
      }),
      // 换了工具要把牌子上的「需 XX」提示撤掉，否则玩家换了工具还看到它
      bus.on('tool:changed', () => this.renderFacilityLabels()),
    );
  }

  /** 刷新设施的全部可视状态（牌子 + 产出物）。两处必须一起刷，不能分头刷 */
  private renderFacilityState(): void {
    this.renderFacilityLabels();
    this.renderFacilityPickups();
    this.renderBrewBadges();
  }

  /** 刷新每块牌子上的「剩余次数」，以及工具不对时的可执行提示 */
  private renderFacilityLabels(): void {
    for (const item of this.facilityLabels) {
      const f = FACILITIES.find((x) => x.id === item.id);
      if (!f) continue;

      // 鸡棚（2026-11-24；2026-11-29 窝位动态化）：牌子写「今天几窝有蛋」，不写 FacilitySystem 的次数额度。
      // 鸡每天先下一枚基础蛋；收完后写「今日已收」，喂料加成提示只在还有蛋时显示。
      if (f.id === 'coop') {
        const left = coopEggNestCount(world);
        const hens = coopHenCount(world);
        const nestTotal = f.visual?.spots.length ?? f.dailyUses;
        const wrongTool = f.tool && f.tool !== this.tool;
        const hint = wrongTool && left > 0 ? ` · 需${TOOLS_BY_ID.get(f.tool!)?.name ?? ''}` : '';
        const tail = left === 0 ? (hens > 0 ? ' · 今日已收' : ' · 无鸡') : hint;
        item.text.setText(`${f.name} · ${f.verb}\n今日 ${left}/${nestTotal}${tail}`);
        item.text.setColor(left === 0 ? '#9c8f78' : hint ? '#ffd54f' : '#f4e6c8');
        continue;
      }

      // 酱缸（2026-11-20）：牌子上要说「空缸几只」，而不是「今天还能做几次」——
      // 三缸都在腌的时候，「今日 0/3」会被读成额度用完了，其实只是都在等
      if (f.brew) {
        const c = facility.brewCounts(f);
        const empty = c.total - c.filled;
        item.text.setText(`${f.name} · ${f.verb}\n空缸 ${empty}/${c.total}`);
        item.text.setColor(empty === 0 ? '#9c8f78' : '#f4e6c8');
        continue;
      }

      // 不限次数（2026-11-22 矿洞）：牌子不写「今日 N/6」，写「不限次数」
      if (f.unlimited) {
        const unlimitedWrongTool = f.tool && f.tool !== this.tool;
        const unlimitedHint = unlimitedWrongTool ? ` · 需${TOOLS_BY_ID.get(f.tool!)?.name ?? ''}` : '';
        item.text.setText(`${f.name} · ${f.verb}\n不限次数${unlimitedHint}`);
        item.text.setColor(unlimitedHint ? '#ffd54f' : '#f4e6c8');
        continue;
      }

      const left = facility.remaining(f);

      // 工具不对就把提示直接写进牌子 —— 玩家不必先点一下才知道拿错了工具。
      // 只在「还有次数」时才提 —— 次数用完时再叠工具提示会让人以为换个工具就能继续采
      const wrongTool = f.tool && f.tool !== this.tool;
      const hint = wrongTool && left > 0 ? ` · 需${TOOLS_BY_ID.get(f.tool!)?.name ?? ''}` : '';

      // 牌子只报当日剩余次数与工具提示；再生等待天数不在界面播报（周期细节见说明面板）
      item.text.setText(`${f.name} · ${f.verb}\n今日 ${left}/${f.dailyUses}${hint}`);
      item.text.setColor(left === 0 ? '#9c8f78' : hint ? '#ffd54f' : '#f4e6c8');
    }
  }

  /**
   * 摘掉的产出物**从树上消失**，没摘的留在原地。
   *
   * 2026-10-01 改过一次：原本是「变暗留在树上」，想表达「明天还会有」。
   * 但玩家的实际读法是「我摘了，它怎么还在」—— 摘走就该从画面上消失，
   * 这是「我的操作生效了」的最直接反馈；「明天还会长」由换日时它重新出现来表达，
   * 不需要靠一具半透明的尸体留在树上。
   *
   * **这里只看记录、不做任何对齐**。对齐放在 syncPickedWithFacility 里、
   * 只在状态被外部改写的时机跑 —— 原因见那里的注释。
   */
  private renderFacilityPickups(): void {
    for (const [id, list] of this.facilityPickups) {
      const taken = this.pickedSpots.get(id);
      // 取并集：**这一帧刚被拿走的**（pickedSpots，见上面时序说明）
      // ＋ **仍在再生中的**（系统层的真实状态）。
      // 后者是 2026-10-08 加的：换日不再把所有点位放回来，
      // 砍掉的树要等满 regrowDays 才重新出现 —— 少读这一半，
      // 换日时画面会把还没长回来的树又画回林子里。
      const f = FACILITIES.find((x) => x.id === id);
      const regrowing = f ? new Set(facility.regrowingSpotIndices(f)) : new Set<number>();
      // 酱缸常驻（2026-11-20）：空着能放、满着能起，不该因为它「有内容」就藏起来
      const isBrew = f?.brew !== undefined;
      // 矿洞常驻（2026-11-21）：矿石一直立在原地，采了也不消失、不等再生
      const isPersistent = f?.persistent === true;
      list.forEach((img, i) => {
        // 鱼汛（渡口）：今天没鱼群的水面就不画鱼 —— 画面上只剩冒水花那处，
        // 玩家不必记「昨天是哪个点位」，看水面即可。
        // 当天已经撒过网，鱼群就算走了（remaining 归零）—— 否则会画出
        // 一尾「看得见却撒不动」的鱼，那是这类交互最容易招骂的落差
        const tideGone = f?.tide
          ? !facility.hasTide(f, i) || facility.remaining(f) <= 0
          : false;
        // 鸡窝（2026-11-24）：窝里有没有蛋只认对应那只鸡的今日配额。
        // 没喂过、已售出、面板已经收过 → 蛋从画面上消失，不同时留一枚「看得见收不了」的蛋。
        const coopEggGone = f?.id === 'coop' ? coopNestYield(world, i) <= 0 : false;
        const gone = isBrew || isPersistent
          ? false
          : (taken?.has(i) ?? false) || regrowing.has(i) || tideGone || coopEggGone;
        // 水花与鱼影同生共死：鱼汛走了就不该还在冒泡。
        // 只在带 tide 的这处设施上动 —— tideMarks 按 spots 序号排，
        // 别的设施（果园/鸡舍）同样的序号不能去碰它
        if (f?.tide) this.tideMarks[i]?.setVisible(!tideGone);
        img.setVisible(!gone);
        // 连 alpha / scale 一起复位：finishSpot 的 tween 结束才恢复，
        // 若中途被重绘打断（换日、读档），会留下一棵半透明的树
        // 蛋姿例外（2026-11-21）：复位到该窝位的固定姿态而不是 0，
        // 否则换日/读档一次，歪的躺的蛋全被「扶正」回直立
        const eggPoseHere =
          f?.visual?.icon === 'egg' && img.texture.key === PROP_EGG.key
            ? EGG_POSES[i % EGG_POSES.length]
            : null;
        img.setAngle(eggPoseHere ? eggPoseHere.angle : 0);
        const baseScale = (img as unknown as { baseScale?: number }).baseScale;
        img.setScale(
          baseScale ?? (img.texture.key === this.sceneryTree?.texture.key ? TREE_SCALE : 1),
        );
        if (isBrew && f) {
          // 空缸半透明、装了东西就满亮：不用凑近看小字也知道哪只空着
          img.setAlpha(facility.brewInfo(f, i) ? 1 : 0.55);
        } else {
          img.setAlpha(1);
        }
        // 标记与对象同生共死：对象回来（「可砍」/「可采」），标记也得回来
        this.groveMarks[i]?.setVisible(!gone);
        // 摘过的点不再响应点击 —— 它已经不在画面上了
        if (gone) img.disableInteractive();
        else img.setInteractive({ useHandCursor: true });
      });
    }
  }

  /**
   * 找玩家最近的那个**还没拿走**的产出物（世界格坐标比较）。
   *
   * 牌子热区与空格键共用它：三条输入路径（点果子 / 点牌子 / 按空格）
   * 落到的是**同一个具体对象**，玩家不会遇到「点果子要瞄、按空格却是随便一处」。
   */
  /**
   * 找**伸手可及**的那个产出物（按空格 / 点木牌时用）。
   *
   * 2026-10-04 重写。原来只按「最近 + 不超过 reach」筛，实测出两个问题：
   *
   *  ① 林子有 20×17 格、5 个点最远隔 14.8 格，玩家随便走一步，
   *     按空格得到的回复是「附近没有」—— 而牌子明明写着还剩 4 次。
   *     玩家据此认定「次数判断错了」，其实是**点位太稀疏**。
   *  ② 距离筛选直接 return undefined，把「附近没有」和「次数用完」
   *     混成同一句提示，进一步加深误解。
   *
   * 现在的规则：**先看脚下伸手能不能碰到（reach 内）**；
   * 碰不到则返回 undefined，由调用方按各自情形处理（指路提示已按主人拍板移除）。
   * 点位本身也铺开了（沿主走道间距 3.6 格，见 facilities.ts）。
   */
  private nearestSpotIndex(f: Facility): number | undefined {
    const spots = f.visual?.spots ?? [];
    let best: number | undefined;
    let bestD = Infinity;
    const px = (this.tx + 0.5) * TILE;
    const py = (this.ty + 0.5) * TILE;
    const woods = (f.woodSpots?.length ?? 0) > 0;
    spots.forEach((s, i) => {
      // 已经拿走、或还在长的，都不算 —— 与画面上「看不见」严格一致
      if (!facility.isSpotAvailable(f, i)) return;
      // 鸡窝另看畜牧产出：今天没喂过就一个都不能收
      if (f.id === 'coop' && coopNestYield(world, i) <= 0) return;
      // 合并后的树林里树与菌丛混在一起：拿斧头只该「看到」树，
      // 拿镰刀/篮子只该「看到」菌丛 —— 否则空格会去敲最近的那个异类，
      // 然后玩家得到一句「那不是树」，读起来像出 bug 而不像操作规则
      if (woods && (f.woodSpots ?? []).includes(i) !== (this.tool === 'axe')) return;
      const d = Math.hypot(s.x - px, s.y - py);
      // 伸手可及：点得到就必须站得到，按空格也不例外
      if (d > (f.reach ?? 1) * TILE) return;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  /**
   * 把各设施的点位记录对齐到**系统层的真实状态**。只在状态被外部改写时调用：
   * 场景创建（读档）、换日、清档重开。
   *
   * 2026-10-08 改成直接读 `facility.regrowingSpotIndices()`，不再由
   * 「每日上限 − 剩余次数」反推。两个理由：
   *
   *  1. **剩余次数如今还受再生影响**（砍完的树没长回来，今天就是没得砍），
   *     反推出来的数会把「还在长的点位」也算成「今天已经采掉的」——
   *     表现为换日之后本该长回来的树仍然不出现。
   *  2. 真实来源本来就存在。反推是一种间接推断，只在「拿走 = 用掉一次」
   *     这个假设成立时才对；再生让这个假设不再成立。
   *
   * 为什么**不能**在每次渲染时对齐：`facility:used` 是同步事件，
   * 时序是「FacilitySystem 记完次数 → emit → 场景重绘 → useFacility 才记录点位」。
   * 中间夹的那次渲染若做对齐，会覆盖玩家刚点的那一个（实测症状正是
   * 「点第 2 颗果子、灭的是第 1 颗」）。
   */
  private syncPickedWithFacility(): void {
    for (const f of FACILITIES) {
      this.pickedSpots.set(f.id, new Set(facility.regrowingSpotIndices(f)));
    }
  }

  /**
   * 收一个鸡窝（2026-11-24）：蛋不再由设施自己「每天生」，而是对应鸡的今日产物。
   *
   * 走 session.collectCoopNestEgg —— 与右侧畜牧面板的「收取产物」同一条结算：
   * 先试入包、背包满不丢蛋、成功后清掉这只鸡今天的配额。
   * 窝里那一枚蛋是「这一窝」的视觉代表；高心情的鸡一窝两份，收一次全进背包。
   */
  private collectCoopNest(f: Facility, spotIndex: number): void {
    const now = this.time.now;
    if (now - this.lastFacilityHitAt < 500) return;
    this.lastFacilityHitAt = now;

    this.deferAction(() => {
      const spot = f.visual?.spots[spotIndex];
      if (!spot) return;
      const reach = (f.reach ?? 1) * TILE;
      if (Math.abs(spot.x - this.px) > reach || Math.abs(spot.y - this.py) > reach) {
        bus.emit('ui:message', { text: '太远了，走到窝边再收蛋', kind: 'warn' });
        return;
      }

      const r = collectCoopNestEgg(world, spotIndex);
      if (!r.ok) {
        bus.emit('ui:message', { text: r.reason, kind: 'warn' });
        return;
      }
      this.finishSpot(f, spotIndex, `收蛋 —— 鸡蛋 ×${r.qty}`);
    });
  }

  /**
   * 设施操作失败的界面反馈（2026-11-29 第 22 项）。
   *
   * 再生中（regrowing）与当日额度用完（daily-limit）不在界面播报等待天数或「明天再来」，
   * 统一收口为中性提示；其余原因（工具不对 / 缺材料 / 背包满 / 指错位置等）
   * 原样带出系统层的可执行指引。系统层的判定与返回值本身保留不动。
   */
  private facilityFailToast(f: Facility, r: { reason?: string; message: string }): void {
    if (r.reason === 'regrowing' || r.reason === 'daily-limit') {
      bus.emit('ui:message', { text: `${f.name}今天没有可采的`, kind: 'warn' });
    } else if (r.message) {
      bus.emit('ui:message', { text: r.message, kind: 'warn' });
    }
  }

  /**
   * 左键点一个产出物：敲一下，敲满才拿走（2026-10-04）。
   *
   * 与旧路径（`useFacility`，走木牌或空格）的区别就是这一条：
   * **玩家必须点中那个具体的东西**，而且一次点击只推进一下。
   * 采果子/收蛋/拾菌 1 下就摘走，砍树 3 下才倒。
   *
   * 为什么要多这一步：原交互是「站在范围内按空格 → 次数 −1」，
   * 采果子、收蛋、砍树**长得完全一样**，玩家既不用瞄、也看不到自己在干什么，
   * 那不是「割草挖石头」，只是点一下按钮。视觉反馈要跟着每一次敲击走
   * （东西晃一下、飘出「1/3」），玩家才知道「我在砍它，还差两下」。
   */
  private hitFacilitySpot(f: Facility, spotIndex: number): void {
    // 鸡窝不吃 FacilitySystem 的「点数再生」：有没有蛋看畜牧系统
    if (f.id === 'coop') {
      this.collectCoopNest(f, spotIndex);
      return;
    }
    // 酱缸与撒网都不该走「敲几下」那套（2026-11-20）：
    // 缸是放/起，网是撒/收，一次点击就是一个完整意图，没有进度可数
    if (f.brew) {
      this.brewSpot(f, spotIndex);
      return;
    }
    if (f.tide) {
      this.castNet(f, spotIndex);
      return;
    }
    // 抡斧节奏冷却：500ms 内不重复结算，动作看起来是一斧一斧抡出来的，不是连点
    const now = this.time.now;
    if (now - this.lastFacilityHitAt < 500) return;
    this.lastFacilityHitAt = now;
    // 交互动作一律延后一拍（见 deferAction 的注释：输入回调里直接改状态会卡死）
    this.deferAction(() => {
      const list = this.facilityPickups.get(f.id);
      const img = list?.[spotIndex];
      if (!img || !img.visible) return; // 已经摘走/砍倒的那个点位

      // 🔴 必须**站在对象旁边**才能操作（2026-10-04）。
      // 原来的注释说「看得见就隐含就在附近」—— 在「一屏一区」下不成立：
      // 一个区域占满整屏，站在林子西头也能点到东头那棵树，中间隔了几十格。
      // 走位是这类游戏的核心玩法，绕开它就等于把它删了。
      const spot = f.visual!.spots[spotIndex];
      // 可及半径由数据声明（reach）：林子里的东西贴地（1 格），
      // 树上的果子挂高处（3 格）—— 见 facilities.ts 里 reach 的说明
      const reach = (f.reach ?? 1) * TILE;
      const dx = Math.abs(spot.x - this.px);
      const dy = Math.abs(spot.y - this.py);
      if (dx > reach || dy > reach) {
        return;
      }

      const r = facility.hit(f, spotIndex, this.tool);
      if (!r.ok) {
        if (r.reason !== 'already-gone') this.facilityFailToast(f, r);
        return;
      }

      // 每一下都挥工具 + 给视觉反馈 —— 哪怕还没敲满
      this.swingTool();

      if (r.done) {
        this.finishSpot(f, spotIndex, r.message);
        return;
      }

      // 没敲满：东西晃一下 + 飘出进度，别让玩家以为点击没生效
      this.tweens.add({
        targets: img,
        x: img.x + 3,
        duration: 55,
        yoyo: true,
        repeat: 1,
        onComplete: () => img.setX(f.visual!.spots[spotIndex].x),
      });
      // 树比图标晃得明显（幅度大、还有轻微角度）
      if (f.kind === 'grove') {
        this.tweens.add({
          targets: img,
          angle: { from: -2.5, to: 2.5 },
          duration: 90,
          yoyo: true,
          repeat: 1,
          onComplete: () => img.setAngle(0),
        });
      }
      this.floatTextAt(
        img.x,
        img.y - ((f.woodSpots ?? []).includes(spotIndex) ? 58 : 16),
        `${r.hits}/${r.needed}`,
        '#ffd54f',
      );
    });
  }

  /**
   * 点酱缸：空的放料、满的起酱（2026-11-20）。
   *
   * 与 hitFacilitySpot 的分工：缸没有「敲几下」这个中间态，
   * 一次点击要么放入、要么起出，所以这里直接走系统层的 brewAt，
   * 不再经过 hit 的进度计数。
   */
  private brewSpot(f: Facility, spotIndex: number): void {
    const now = this.time.now;
    if (now - this.lastFacilityHitAt < 400) return;
    this.lastFacilityHitAt = now;

    this.deferAction(() => {
      const spot = f.visual?.spots[spotIndex];
      if (!spot) return;
      const reach = (f.reach ?? 1) * TILE;
      if (Math.abs(spot.x - this.px) > reach || Math.abs(spot.y - this.py) > reach) {
        return;
      }

      const r = facility.use(f, this.tool, spotIndex);
      if (!r.ok) {
        this.facilityFailToast(f, r);
        return;
      }

      bus.emit('ui:message', { text: r.message, kind: 'success' });
      // 放料是「沉下去」，起酱是「弹出来」—— 两种反馈方向相反，玩家一眼能分清
      const img = this.facilityPickups.get(f.id)?.[spotIndex];
      if (img) {
        const put = r.gained === undefined;
        this.tweens.add({
          targets: img,
          scale: put ? img.scale * 0.9 : img.scale * 1.18,
          duration: 110,
          yoyo: true,
          onComplete: () => img.setScale(1),
        });
      }
      this.floatTextAt(spot.x, spot.y - 24, r.gained ? `+1 ${ITEM_BY_ID.get(r.gained.itemId)?.name ?? ''}` : '入缸', '#ffd54f');
      this.renderFacilityState();
      saveNow();
    });
  }

  /**
   * 渡口撒网（2026-11-20）：先看鱼汛、再撒、等网沉住再收。
   *
   * 原来这里是「点一下 → 直接给鱼」，和河边抛竿是同一件事的两种入口，
   * 而且撒网竟然要求手上拿钓竿。现在拆成两步：
   *   ① 只有**今天冒水花的那处水面**才有鱼（tide 轮转，见 facilities.ts）
   *   ② 撒下去后网里有浮标，`NET_WAIT_MS` 之后才收得起来
   * 于是「撒在哪」和「什么时候收」都由玩家判断，不再是站桩连点。
   */
  private castNet(f: Facility, spotIndex: number): void {
    if (this.netDrop) {
      bus.emit('ui:message', { text: '网还在水里 —— 等浮标沉住再收', kind: 'info' });
      return;
    }
    const now = this.time.now;
    if (now - this.lastFacilityHitAt < 400) return;
    this.lastFacilityHitAt = now;

    this.deferAction(() => {
      const spot = f.visual?.spots[spotIndex];
      if (!spot) return;
      const reach = (f.reach ?? 1) * TILE;
      if (Math.abs(spot.x - this.px) > reach || Math.abs(spot.y - this.py) > reach) {
        return;
      }

      // 鱼汛：这片水面今天没有鱼群。提示要指路 —— 说「看哪儿冒水花」，
      // 而不是一句「这里没鱼」让玩家自己在三处水面之间瞎试
      if (!facility.hasTide(f, spotIndex)) {
        bus.emit('ui:message', { text: '这片水面没有鱼汛 —— 看哪处冒水花就往哪撒', kind: 'warn' });
        return;
      }
      if (!inventory.has(BAIT_ID, 1)) {
        bus.emit('ui:message', { text: '撒网要鱼饵 —— 去村里找小满买（5 文），或用纤维搓', kind: 'warn' });
        return;
      }
      if (facility.remaining(f) <= 0) {
        bus.emit('ui:message', { text: `${f.name}今天已经${f.verb}过了，明天鱼群才回来`, kind: 'warn' });
        return;
      }

      inventory.remove(BAIT_ID, 1);
      const mark = this.spawnNetMark(spot.x, spot.y);
      this.netDrop = { facilityId: f.id, spotIndex, readyAt: now + NET_WAIT_MS, mark };
      this.swingTool();
      this.waterRipple(spot.x, spot.y);
      bus.emit('ui:message', { text: '网撒下去了 —— 等浮标沉住', kind: 'info' });
    });
  }

  /**
   * 鱼汛水面「在冒水花」的标记（2026-11-20）。
   *
   * 三处水面每天只有一处有鱼汛，但如果画面上什么都没变，
   * 「看哪处冒水花就往哪撒」这句提示等于让玩家自己瞎点三下试出来。
   * 这里给每处水面配一枚标记：一圈淡蓝光晕（缓慢呼吸，表达「水面不平静」）
   * + 三颗水珠从水面弹起落下（错开相位，读起来像鱼群在翻水）。
   *
   * 只在**今天有鱼汛、且还没撒过网**时可见 —— 由 renderFacilityPickups 同步，
   * 与鱼影图标同生共死，避免出现「水花在冒、鱼却没了」的矛盾画面。
   */
  private makeTideMark(x: number, y: number): Phaser.GameObjects.Container {
    const halo = this.add.ellipse(0, 1, 30, 14, 0x8ecae6, 0.22);
    const parts: Phaser.GameObjects.GameObject[] = [halo];
    for (let i = 0; i < 3; i += 1) {
      const drop = this.add.circle(-6 + i * 6, 1, i === 1 ? 2.4 : 1.8, 0xe4f6ff, 0.95);
      parts.push(drop);
      // 弹起 → 落回：用 yoyo 而不是 repeat 重置，省得每轮手写 alpha 复位
      this.tweens.add({
        targets: drop,
        y: -9,
        alpha: 0.2,
        duration: 480 + i * 90,
        delay: i * 180,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeOut',
      });
    }
    const c = this.add.container(x, y, parts).setDepth(DEPTH_CROP + 0.6);
    this.tweens.add({
      targets: halo,
      scaleX: 1.35,
      scaleY: 1.15,
      alpha: 0.06,
      duration: 950,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    return c;
  }

  /** 水面上的浮标（一个小圈 + 一根竖杆），收网时销毁 */
  private spawnNetMark(x: number, y: number): Phaser.GameObjects.Container {
    const ring = this.add.circle(0, 0, 4, 0xe8f4ff, 0.9).setStrokeStyle(1, 0x5b8aa6, 0.9);
    const pole = this.add.rectangle(0, -5, 1.5, 6, 0x8a5a2b, 0.9);
    const c = this.add.container(x, y, [ring, pole]);
    c.setDepth(DEPTH_CROP + 2);
    c.setData('baseY', y);
    // 浮标随水轻轻起伏：玩家能看出「这是我的网，还在等」
    this.tweens.add({ targets: c, y: y - 3, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    return c;
  }

  /** 每帧检查网有没有沉够时间，到点就起网结算 */
  private tickNet(): void {
    if (!this.netDrop) return;
    if (this.time.now < this.netDrop.readyAt) return;

    const { facilityId, spotIndex, mark } = this.netDrop;
    this.netDrop = undefined;
    this.tweens.killTweensOf(mark);
    mark.destroy();

    const f = FACILITIES.find((x) => x.id === facilityId);
    if (!f || !f.visual) return;
    const spot = f.visual.spots[spotIndex];
    const r = facility.use(f, this.tool, spotIndex);
    if (!r.ok) {
      this.facilityFailToast(f, r);
      return;
    }
    // 鱼汛当天只有一次：拉起网后这处水面就空了（renderFacilityState 会把它收掉）
    this.floatTextAt(spot.x, spot.y - 20, `+1 ${r.gained ? (ITEM_BY_ID.get(r.gained.itemId)?.name ?? '') : ''}`, '#8ecae6');
    bus.emit('ui:message', { text: `收网 —— ${r.message}`, kind: 'success' });
    this.waterRipple(spot.x, spot.y);
    this.renderFacilityState();
    saveNow();
  }

  /** 酱缸旁的小字（目前只有晒场一处带 brew） */
  private renderBrewBadges(): void {
    const f = FACILITIES.find((x) => x.brew !== undefined);
    if (!f?.visual) return;
    f.visual.spots.forEach((_s, i) => {
      const badge = this.brewBadges[i];
      if (!badge) return;
      const info = facility.brewInfo(f, i);
      if (!info) {
        badge.setText('');
        return;
      }
      const name = ITEM_BY_ID.get(info.itemId)?.name ?? info.itemId;
      const tail = info.nextStageIn !== undefined ? `再等${info.nextStageIn}天` : '可起老酱';
      badge.setText(`${name} ${info.days}天\n${tail}`);
    });
  }

  /** 一个产出物被敲掉：飘字、消失、刷新牌子 */
  private finishSpot(f: Facility, spotIndex: number, message: string): void {
    if (message) bus.emit('ui:message', { text: message, kind: 'success' });

    const img = this.facilityPickups.get(f.id)?.[spotIndex];
    // 常驻点位（矿洞，2026-11-21）：矿石敲完还立在原地，不做消散、不记「已拿走」。
    // 反馈参照酱缸：缩放一收一放 + 飘字；矿洞 unlimited 当天不限次数，不按 dailyUses 拦。
    if (f.persistent) {
      if (img) {
        const bs = (img as unknown as { baseScale?: number }).baseScale ?? 1;
        this.tweens.add({
          targets: img,
          scale: bs * 1.15,
          duration: 120,
          yoyo: true,
          onComplete: () => img.setScale(bs),
        });
      }
      this.renderFacilityState();
      saveNow();
      return;
    }

    if (img) {
      this.tweens.add({
        targets: img,
        alpha: 0,
        scale: f.kind === 'grove' ? img.scale * 0.75 : img.scale * 1.4,
        y: img.y - ((f.woodSpots ?? []).includes(spotIndex) ? 6 : 10),
        duration: 220,
        onComplete: () => {
          img.setVisible(false);
          img.setAlpha(1);
          img.setScale((f.woodSpots ?? []).includes(spotIndex) ? TREE_SCALE : 1);
          img.disableInteractive();
        },
      });
    }

    // 记下是哪一个点位被拿走 —— 渲染层靠它决定哪几个还亮着
    let set = this.pickedSpots.get(f.id);
    if (!set) {
      set = new Set<number>();
      this.pickedSpots.set(f.id, set);
    }
    set.add(spotIndex);

    if (f.kind === 'grove') this.spawnWoodChips(f.visual!.spots[spotIndex]);
    this.renderFacilityState();
    saveNow();
  }

  /** 树倒下时的木屑：几片棕色小方块向上散开 */
  private spawnWoodChips(spot: { x: number; y: number }): void {
    for (let i = 0; i < 6; i += 1) {
      const chip = this.add.rectangle(
        spot.x + (i - 2.5) * 5,
        spot.y - 4,
        4,
        3,
        i % 2 === 0 ? 0x9c8055 : 0x6b4a2e,
        1,
      );
      chip.setDepth(DEPTH_CROP + 1);
      this.tweens.add({
        targets: chip,
        y: chip.y - 18 - i * 2,
        x: chip.x + (i - 2.5) * 4,
        angle: 180,
        alpha: 0,
        duration: 520,
        onComplete: () => chip.destroy(),
      });
    }
  }

  /** 摆出水车并让它转起来（幂等：已摆过就不再摆） */
  private placeWaterwheel(): void {
    if (this.waterwheelSprite) return;
    const wheel = this.add
      .image(132, 2408, makeWaterwheelTexture(this))
      .setDepth(DEPTH_CROP);
    this.waterwheelSprite = wheel;
    this.tweens.add({
      targets: wheel,
      angle: 360,
      duration: 12000,
      repeat: -1,
    });
  }

  // ---------------------------------------------------------------------------
  // 钓鱼：按住蓄力 → 松手抛竿 → 入水 → 咬钩 → 收竿
  // （蓄力越久抛得越远，越远的水域渔获越好）
  // ---------------------------------------------------------------------------

  /**
   * 钓鱼输入：**原生 DOM 事件**，不用 Phaser 的输入系统。
   *
   * 理由与右键切地图一致（那条链路曾在某些机器上整片卡死）：这里要的是
   * 「按住 → 拖动 → 松开」三段连续状态，原生事件简单、可预测，代价只是
   * 自己做一次「屏幕坐标 → 世界坐标」的换算，而那两个量（canvas 的 CSS 尺寸
   * 与 camera.worldView）都已经在别处验证过。
   *
   * 只有真正进入蓄力时才 preventDefault —— 否则农田的左键点击（走 Phaser）
   * 会被这里干扰。
   */
  private bindFishing(): void {
    const canvas = this.game.canvas;

    const toWorld = (e: MouseEvent): { x: number; y: number } | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      // 与右键切区同理：用 worldView 实际宽高（含 userZoom），
      // 2 倍放大下不能用基础设计尺寸，否则抛竿落点偏移
      const view = this.cameras.main.worldView;
      const dx = ((e.clientX - rect.left) / rect.width) * view.width;
      const dy = ((e.clientY - rect.top) / rect.height) * view.height;
      return { x: view.x + dx, y: view.y + dy };
    };

    const onDown = (e: MouseEvent): void => {
      if (e.button !== 0 || this.transitioning || this.fishing !== 'idle') return;
      const w = toWorld(e);
      if (!w || !this.canStartCast(w.x, w.y)) return;
      e.preventDefault();
      this.fishing = 'charging';
      this.chargeStart = this.time.now;
      this.chargePower = 0;
      this.aimX = w.x;
      // 每一竿都有一条鱼影：位置在可达水面内随机，玩家靠「方向 + 力度」把落点套进圈
      this.fishGoal = this.newFishGoal();
    };

    const onMove = (e: MouseEvent): void => {
      if (this.fishing === 'tension') {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0) {
          // 指针按整屏横向归一化，条上指针与绿区共用同一坐标
          this.tensionPointer = Phaser.Math.Clamp((e.clientX - rect.left) / rect.width, 0, 1);
        }
        return;
      }
      if (this.fishing !== 'charging') return;
      const w = toWorld(e);
      if (!w) return;
      this.aimX = w.x;
    };

    const onUp = (e: MouseEvent): void => {
      if (e.button !== 0 || this.fishing !== 'charging') return;
      e.preventDefault();
      this.releaseCast();
    };

    // 鼠标划出画布 = 放弃这一竿（比「松手时已经找不到指针」更可预期）
    const onLeave = (): void => {
      if (this.fishing === 'charging') this.cancelFishing();
    };

    canvas.addEventListener('mousedown', onDown);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseup', onUp);
    canvas.addEventListener('mouseleave', onLeave);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      canvas.removeEventListener('mousedown', onDown);
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('mouseleave', onLeave);
    });
  }

  /**
   * 这一下按下算不算「要抛竿」。
   *
   * 三个条件缺一不可，且每个都给出理由：手持鱼竿（否则这是农田操作，
   * 交给 Phaser 那一路处理，这里什么都不做）、点在水面上、人站在岸边。
   */
  private canStartCast(wx: number, wy: number): boolean {
    if (this.tool !== FISHING_TOOL) return false;
    if (!inventory.has(BAIT_ID)) {
      bus.emit('ui:message', { text: '没有鱼饵了 —— 去村里找小满买（5 文一包）', kind: 'warn' });
      return false;
    }

    const gx = Math.floor(wx / TILE);
    const gy = Math.floor(wy / TILE);
    const inWater =
      gx >= WATER_RECT.x1 && gx <= WATER_RECT.x2 && gy >= WATER_RECT.y1 && gy <= WATER_RECT.y2;
    if (!inWater) return false;

    if (Math.abs(gx - this.tx) > 4 || Math.abs(gy - this.ty) > 3) {
      bus.emit('ui:message', { text: '站到岸边再抛竿', kind: 'warn' });
      return false;
    }
    return true;
  }

  /**
   * 力度 → 落点。
   *
   * x 由鼠标指向决定（只夹在水面范围内），y 由力度决定远近。河流是横着的一条，
   * 玩家永远在它北岸，所以「抛得远」就是「往南推得更深」—— 方向不需要玩家操心，
   * 只需要控制力度这一件事。
   */
  private castSpotFor(power: number): { x: number; y: number } {
    const shoreY = WATER_RECT.y1 * TILE;
    const dist = CAST_MIN_DIST + power * (CAST_MAX_DIST - CAST_MIN_DIST);
    const x = Phaser.Math.Clamp(
      this.aimX,
      (WATER_RECT.x1 + 0.5) * TILE,
      (WATER_RECT.x2 + 0.5) * TILE,
    );
    const y = Phaser.Math.Clamp(shoreY + dist, shoreY + 6, (WATER_RECT.y2 + 1) * TILE - 8);
    return { x, y };
  }

  /**
   * 生成这一竿的鱼影位置。
   *
   * 距离取可达范围的 25%–85%，横坐标在指向点左右 ±40 内随机 —— 两个值都落在
   * 「玩家用 aimX + 力度能覆盖」的区间里，所以每一竿都瞄得到，只是准头不同。
   */
  private newFishGoal(): { x: number; y: number } {
    const shoreY = WATER_RECT.y1 * TILE;
    const dist = CAST_MIN_DIST + (0.25 + Math.random() * 0.6) * (CAST_MAX_DIST - CAST_MIN_DIST);
    const x = Phaser.Math.Clamp(
      this.aimX + (Math.random() * 2 - 1) * 40,
      (WATER_RECT.x1 + 0.6) * TILE,
      (WATER_RECT.x2 - 0.6) * TILE,
    );
    const y = Phaser.Math.Clamp(shoreY + dist, shoreY + 8, (WATER_RECT.y2 + 1) * TILE - 10);
    return { x, y };
  }

  /** 蓄力中：鱼影 + 目标圈 + 落点预览 + 力度条（每帧重画，成本只是几个图形） */
  private drawCastPreview(): void {
    const g = this.castGfx;
    if (!g) return;
    g.clear();

    const power = this.chargePower;
    const spot = this.castSpotFor(power);

    // 第一段的核心反馈：水面先有鱼影，再由「方向 + 力度」把落点套进目标圈
    let quality: CastQuality = 'poor';
    if (this.fishGoal) {
      const goal = this.fishGoal;
      // 鱼影：半潜水面的一尾鱼 + 一圈呼吸涟漪。原来只画一个 20×10 的深青半透明
      // 椭圆，压在 0x2f6f8f 的蓝水面上几乎融成一片，玩家根本找不到该瞄哪儿。
      const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 210);
      // 涟漪：半径随呼吸微微胀缩，让静止的鱼影「在动」，一眼能注意到
      g.lineStyle(1.5, 0xdff3ff, 0.22 + 0.22 * pulse);
      g.strokeCircle(goal.x, goal.y, 17 + 3 * pulse);
      g.lineStyle(1, 0xdff3ff, 0.14);
      g.strokeCircle(goal.x, goal.y, 22 + 4 * pulse);

      // 鱼身：扁椭圆 + 右侧尾鳍，深色压水、浅青描边提对比
      g.fillStyle(0x12303a, 0.9);
      g.fillEllipse(goal.x, goal.y, 22, 11);
      g.fillTriangle(goal.x + 10, goal.y, goal.x + 17, goal.y - 5, goal.x + 17, goal.y + 5);
      g.lineStyle(1, 0xdff3ff, 0.75);
      g.strokeEllipse(goal.x, goal.y, 22, 11);
      // 眼睛 + 背部高光，让剪影读得出「鱼头朝左」
      g.fillStyle(0xffffff, 0.85);
      g.fillCircle(goal.x - 6, goal.y - 1, 1.4);
      g.fillStyle(0x9ed4ea, 0.5);
      g.fillEllipse(goal.x - 1, goal.y - 3, 10, 3);

      g.lineStyle(1, 0x9ed4ea, 0.5);
      g.strokeCircle(goal.x, goal.y, GOOD_RADIUS);
      g.lineStyle(2, 0x9ed4ea, 0.85);
      g.strokeCircle(goal.x, goal.y, PERFECT_RADIUS);
      quality = castQuality(Phaser.Math.Distance.Between(spot.x, spot.y, goal.x, goal.y));
    }

    // 落点配色即时说明准头：绿=完美、青=良好、红=落空（不再靠事后随机）
    const color = quality === 'perfect' ? 0x7ee081 : quality === 'good' ? 0x4dd0c1 : 0xff8a8a;
    g.lineStyle(2, color, 0.95);
    g.strokeCircle(spot.x, spot.y, 10);
    g.lineStyle(1, 0xffffff, 0.5);
    g.strokeCircle(spot.x, spot.y, 4);

    // 力度条：跟角色头顶
    const bw = 46;
    const bx = this.player.x - bw / 2;
    const by = this.player.y - 50;

    g.fillStyle(0x0f1a0c, 0.78);
    g.fillRect(bx - 2, by - 2, bw + 4, 11);

    // 三档配色 + 档位分隔线：让玩家看得见「还差多远到深水区」
    const zone = castZone(power);
    const zoneColor = zone === 'shallow' ? 0x8ecae6 : zone === 'mid' ? 0x4dd0c1 : 0xffd54f;
    g.fillStyle(zoneColor, 0.95);
    g.fillRect(bx, by, bw * power, 7);
    g.lineStyle(1, 0xffffff, 0.4);
    g.lineBetween(bx + bw * CAST_MID, by, bx + bw * CAST_MID, by + 7);
    g.lineBetween(bx + bw * CAST_FAR, by, bx + bw * CAST_FAR, by + 7);
  }

  /** 松手：算抛准质量、扣鱼饵、把线抛出去，0.35 秒后入水 */
  private releaseCast(): void {
    const power = this.chargePower;
    const goal = this.fishGoal;
    const spot = this.castSpotFor(power);
    const dist = goal ? Phaser.Math.Distance.Between(spot.x, spot.y, goal.x, goal.y) : Infinity;
    const quality = castQuality(dist);
    this.fishing = 'idle';
    this.castGfx?.clear();

    if (!inventory.remove(BAIT_ID, 1).ok) {
      this.fishGoal = null;
      return;
    }

    this.bobber = spot;
    this.showTool('rod');
    bus.emit('fishing:cast', { power });
    const label = quality === 'perfect' ? '完美抛竿！' : quality === 'good' ? '良好 · 有鱼来' : '落空了';
    this.floatTextAt(
      this.player.x,
      this.player.y - 56,
      label,
      quality === 'poor' ? '#ff9a9a' : '#dff3ff',
    );

    this.time.delayedCall(350, () => {
      // 这期间可能已经切了地图（cancelFishing 会把 bobber 清掉）
      if (!this.bobber) return;
      bus.emit('fishing:splash', { power });
      this.spawnRipple(this.bobber.x, this.bobber.y);
      this.showBobber();
      this.floatTextAt(this.bobber.x, this.bobber.y - 28, 'X 收竿', '#b9bec4');

      // 第一段的结论：落空就是空钩，给明确文案（不再是隐藏概率）
      if (!castAttractsFish(quality)) {
        this.fishing = 'waiting';
        this.biteTimer = this.time.delayedCall(1200, () => {
          this.floatTextAt(spot.x, spot.y - 16, '没有鱼上钩', '#b9bec4');
          bus.emit('ui:message', { text: '落点离鱼影太远 —— 靠近目标圈再抛', kind: 'info' });
          this.clearBobber();
          this.fishGoal = null;
          // 必须把状态机收回 idle：原来这里只清浮标，fishing 一直停在 waiting，
          // onDown 被「非 idle 不入蓄力」挡住，第二杆永远抛不出去（实测卡死）。
          this.fishing = 'idle';
          this.chargePower = 0;
          this.biteTimer = undefined;
        });
        return;
      }

      this.fishing = 'waiting';
      this.biteTimer = this.time.delayedCall(biteDelayMs(quality), () => this.resolveCast(quality, power));
    });
  }

  /**
   * 咬钩 → 进入第二段：收线张力。
   *
   * 鱼种先按「水域 + 天气 + 节气」抽好（方案 7.2），张力难度由稀有度决定。
   * 是否钓上完全取决于玩家能否把指针保持在绿区，不再有隐藏命中概率（方案 7.1 / 7.4）。
   */
  private resolveCast(quality: CastQuality, power: number): void {
    const spot = this.bobber;
    if (!spot) {
      this.fishing = 'idle';
      return;
    }

    bus.emit('fishing:bite', {});
    if (this.bobberSprite) this.bobberSprite.setFillStyle(0xff5252, 1);
    // 轻微震屏 + 感叹号：咬钩那一下要让人「手里一沉」
    this.cameras.main.shake(90, 0.0022);
    this.floatTextAt(spot.x, spot.y - 24, '咬钩！', '#ffd54f');

    const zone = castZone(power);
    const candidates = fishCandidates(zone, weather.currentWeather, time.currentSeason.id);
    const fish = pickFish(candidates);
    const cfg = tensionConfigFor(
      fish?.rarity ?? 'common',
      false,
      passiveFactor('fishing', world.skill.levelOf('fishing')),
    );

    this.tensionCfg = cfg;
    this.tensionState = createTension();
    this.tensionPointer = 0.5;
    this.lastTensionAt = this.time.now;
    this.lastTensionResult = null;
    this.fishing = 'tension';

    bus.emit('ui:message', {
      text:
        quality === 'perfect'
          ? '完美圈里的鱼咬钩了 —— 让指针停在绿区'
          : '鱼咬钩了 —— 让指针停在绿区',
      kind: 'info',
    });
  }

  /** 每帧推进张力小游戏，并重画张力条 */
  private tickTension(): void {
    const cfg = this.tensionCfg;
    const state = this.tensionState;
    if (!cfg || !state) return;

    const dt = Math.max(0, this.time.now - this.lastTensionAt);
    this.lastTensionAt = this.time.now;
    const next = tensionStep(state, this.tensionPointer, dt, cfg);
    this.tensionState = next;
    this.drawTension();

    if (next.status !== 'running') this.finishTension(next.status);
  }

  /** 张力条的世界几何（浮标上方；绘制与探针共用同一份） */
  private tensionBarRect(): { x: number; y: number; w: number; h: number } {
    const spot = this.bobber ?? { x: this.player.x, y: this.player.y - 40 };
    const w = 90;
    return { x: spot.x - w / 2, y: spot.y - 52, w, h: 6 };
  }

  /** 张力条：浮标上方、进度 + 绿区 + 指针 */
  private drawTension(): void {
    const g = this.tensionGfx;
    const cfg = this.tensionCfg;
    const state = this.tensionState;
    if (!g || !cfg || !state) return;
    g.clear();

    const bar = this.tensionBarRect();
    const barX = bar.x;
    const barY = bar.y;
    const barW = bar.w;
    const barH = bar.h;

    // 底条
    g.fillStyle(0x11180f, 0.86);
    g.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);

    // 绿区（随时间移动、收窄）
    const center = tensionZoneCenter(state.elapsedMs, cfg);
    const width = tensionZoneWidth(state.elapsedMs, cfg);
    this.lastTensionCenter = center;
    this.lastTensionWidth = width;
    const zoneX = barX + (center - width / 2) * barW;
    g.fillStyle(0x7ee081, 0.85);
    g.fillRect(zoneX, barY, width * barW, barH);

    // 进度（条下方一条细线）
    g.fillStyle(0xffd54f, 0.9);
    g.fillRect(barX, barY + barH + 2, barW * state.progress, 2);

    // 指针
    const px = barX + this.tensionPointer * barW;
    g.fillStyle(0xffffff, 1);
    g.fillRect(px - 1, barY - 3, 2, barH + 6);
  }

  /** 收线结束：成功抽鱼并记图鉴 / 失败放走 */
  private finishTension(status: 'success' | 'failed'): void {
    const spot = this.bobber;
    const power = this.chargePower;
    this.lastTensionResult = status;
    this.fishing = 'idle';
    this.tensionGfx?.clear();
    this.tensionState = null;
    this.tensionCfg = null;
    this.biteTimer?.remove();
    this.biteTimer = undefined;

    if (!spot) {
      this.clearBobber();
      this.fishGoal = null;
      return;
    }

    if (status === 'success') {
      const zone = castZone(power);
      const candidates = fishCandidates(zone, weather.currentWeather, time.currentSeason.id);
      const fish = pickFish(candidates);
      // 尺寸只影响图鉴记录，不参与「是否成功」——
      // 但场景里没有「power→尺寸」的可信映射，这里用固定区间随机，仅用于图鉴展示
      const size = 18 + Math.round(Math.random() * 30);
      if (fish) {
        fishJournal.recordCatch(fish.id, size);
        bus.emit('ui:message', {
          text: `钓到${fish.name}（${size} 寸），已记入图鉴`,
          kind: 'success',
        });
        this.floatTextAt(spot.x, spot.y - 16, `钓到${fish.name}！`, '#8ecae6');
      } else {
        bus.emit('ui:message', { text: '钓到一条鲜鱼', kind: 'success' });
        this.floatTextAt(spot.x, spot.y - 16, '钓到鲜鱼！', '#8ecae6');
      }
      inventory.add(FISH_ID, 1);
      bus.emit('fishing:reel', {});
    } else {
      this.floatTextAt(spot.x, spot.y - 16, '鱼脱钩了…', '#b9bec4');
      bus.emit('ui:message', { text: '鱼脱钩了 —— 下次把指针稳在绿区', kind: 'info' });
    }

    this.clearBobber();
    this.fishGoal = null;
    this.chargePower = 0;
    saveNow();
  }

  /** 收竿 / 取消后把浮标收起来 */
  private clearBobber(): void {
    this.bobber = null;
    if (this.bobberSprite) {
      this.tweens.killTweensOf(this.bobberSprite);
      this.bobberSprite.setVisible(false);
    }
  }

  /**
   * 取消钓鱼（鼠标划出画布、切地图、重开，或等待咬钩时主动按 X 收竿）。
   *
   * 必须把**尚未触发的咬钩定时器**一起取消 —— 否则它会在别的地图、
   * 甚至下一局里响一声，看起来像灵异事件。
   *
   * @param manual 玩家主动收竿（按 X）时给一句明确提示；切地图/重开等静默取消不打扰
   */
  private cancelFishing(manual = false): void {
    this.fishing = 'idle';
    this.chargePower = 0;
    this.castGfx?.clear();
    this.tensionGfx?.clear();
    this.tensionState = null;
    this.tensionCfg = null;
    this.biteTimer?.remove();
    this.biteTimer = undefined;
    this.lastTensionResult = null;
    this.fishGoal = null;
    this.clearBobber();
    if (manual) bus.emit('ui:message', { text: '已收竿', kind: 'info' });
  }

  /** 水面上的浮标：红白小点，轻轻上下浮动（静止的红点会让人以为画面卡住了） */
  private showBobber(): void {
    if (!this.bobber) return;
    if (!this.bobberSprite) {
      this.bobberSprite = this.add
        .circle(0, 0, 5, 0xff5252, 1)
        .setStrokeStyle(2, 0xffffff, 0.9)
        .setDepth(DEPTH_CURSOR + 1);
    }
    this.bobberSprite
      .setPosition(this.bobber.x, this.bobber.y)
      .setVisible(true)
      .setFillStyle(0xff5252, 1);

    // 同一个精灵上只留一个浮动 tween，否则重复呼叫会叠出一串互相打架的动画
    this.tweens.killTweensOf(this.bobberSprite);
    this.tweens.add({
      targets: this.bobberSprite,
      y: this.bobber.y + 3,
      duration: 700,
      yoyo: true,
      repeat: -1,
    });
  }

  /** 入水的水花：两圈扩散的环 */
  private spawnRipple(x: number, y: number): void {
    for (let i = 0; i < 2; i += 1) {
      const ring = this.add
        .circle(x, y, 6, 0xffffff, 0)
        .setStrokeStyle(2, 0xdff3ff, 0.9)
        .setDepth(DEPTH_CURSOR);
      this.tweens.add({
        targets: ring,
        scale: 3 + i * 1.8,
        alpha: 0,
        duration: 620 + i * 180,
        onComplete: () => ring.destroy(),
      });
    }
  }

  /**
   * 给素材图裁一帧「实体边界」。
   *
   * 外部素材（Cute Fantasy 等）原图四周都留了透明边：房屋 96×128 里
   * 实际墙体只有 x13..82 / y1..114，树 64×80 里只有 x11..51 / y9..71。
   * 直接用 origin(0.5, 1) 摆放会让透明边参与定位 —— 房子与树都会浮在
   * 地面之上，NPC 也会站到门框中间。这里按实测边界裁帧，让「底边 = 地面」。
   */
  private styleFrame(key: string, frame: string, x: number, y: number, w: number, h: number): string | null {
    if (!this.textures.exists(key)) return null;
    const tex = this.textures.get(key);
    if (!tex.has(frame)) tex.add(frame, 0, x, y, w, h);
    return frame;
  }

  private createScenery(): void {
    const keys = makeSceneryTextures(this);
    // 素材图是像素画：放大时必须用最近邻，否则树冠与屋顶的边缘会被双线性插值糊成一片
    for (const key of Object.values(YARD_TEXTURE)) {
      if (this.textures.exists(key)) {
        this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
      }
    }
    const hasStyleAssets = this.textures.exists(YARD_TEXTURE.oakTree) && this.textures.exists(YARD_TEXTURE.house);
    const treeKey = hasStyleAssets ? YARD_TEXTURE.oakTree : keys.tree;
    const trunkFrame = hasStyleAssets ? this.styleFrame(YARD_TEXTURE.oakTree, 'body', 11, 9, 41, 63) : null;

    // 老树从西侧畜棚区移到农田与果园之间的南端，给三棚让出完整的 x0..8；
    // 树冠仍在院子东侧，与池塘、果园同一片景，不挡棚体也不挡走道。
    const yardTreeX = 944;
    const yardTreeBaseY = REGION_HEIGHT - 6;
    // 素材树裁掉透明边后 41×63，按 2 倍落地（82×126），并垫一层贴地投影，
    // 让树从「贴在草面上的贴纸」变成「站在地上的物体」
    if (hasStyleAssets) {
      this.add
        .ellipse(yardTreeX, yardTreeBaseY - 2, 72, 18, 0x20301a, 0.16)
        .setDepth(DEPTH_SCENERY - 0.2);
    }
    this.sceneryTree = this.add
      .image(yardTreeX, yardTreeBaseY, treeKey, trunkFrame ?? undefined)
      .setOrigin(0.5, 1)
      .setScale(hasStyleAssets ? 2 : 1.5)
      .setDepth(DEPTH_SCENERY);
    this.occluders.push({ img: this.sceneryTree, hidden: false });
    // 我的家：农田正上方（用户要求），略缩小以嵌进标题与农田之间的横带。
    // 锚点跟着**农田**而不是视口 —— 世界加宽后视口中心与农田中心不再重合，
    // 用视口中心的话房子会飘到农田左边去，门垫也就对不上了。
    // 2026-11-20：整体右移 16px（见 HOME_CX），让贴图里的门洞正对 15 列 ——
    // 原来门洞偏在 480，而门洞格在 496，门框根本没地方立。
    // 房子的贴地投影：房屋底板压在草地上，不垫投影会像被贴上去的
    if (hasStyleAssets) {
      this.add
        .ellipse(HOME_CX, GRID_ORIGIN_Y + 34, 96, 18, 0x20301a, 0.16)
        .setDepth(DEPTH_SCENERY - 0.3);
    }
    const homeFrame = hasStyleAssets ? this.styleFrame(YARD_TEXTURE.house, 'body', 13, 1, 70, 114) : null;
    this.add
      .image(
        HOME_CX,
        GRID_ORIGIN_Y + (hasStyleAssets ? 32 : 22),
        hasStyleAssets ? YARD_TEXTURE.house : keys.house,
        homeFrame ?? undefined,
      )
      .setOrigin(0.5, 1)
      .setScale(hasStyleAssets ? 1.15 : 1.08)
      .setDepth(DEPTH_SCENERY);

    this.createYardLifestyle(keys);

    this.applyTreeTint();
    this.applyWeedTint();
    this.applyGroundTint();
    this.applyGroundOverlay();
  }

  /**
   * 院子的生活化装饰层：池水、木桥、树冠和一小群动物。
   *
   * 这些对象只改变可见画面，不参与地块状态。池塘单独提供脚底碰撞，
   * 其余树与动物作为环境层次，避免为了“看起来好看”去重写农田坐标系。
   */
  private createYardLifestyle(keys: { tree: string; house: string }): void {
    const style = makeYardStyleTextures(this);
    // 池塘留在原位置（农田东移后仍在田南），不跟着 ORIGIN_X 漂到果园/晒场
    const pondX = (VIEW_WIDTH - GRID_W) / 2 + GRID_W - 40;
    const pondY = GRID_ORIGIN_Y + 470;

    this.yardPondRect = new Phaser.Geom.Rectangle(
      pondX - YARD_POND_W / 2 + 14,
      pondY - YARD_POND_H / 2 + 12,
      YARD_POND_W - 28,
      YARD_POND_H - 24,
    );

    const pond = this.add
      .image(pondX, pondY, style.pond)
      .setOrigin(0.5, 0.5)
      .setDepth(DEPTH_SCENERY - 0.8);
    const hasBridgeSprite = this.textures.exists(YARD_TEXTURE.bridge);
    // 桥优先用中式小板桥插画（2026-11-20）：原来的 style/bridge 缩到 0.68 后
    // 满桥面都是 16px 方块，池塘中央最显眼的一块像素。
    const bridgeArt = this.textures.exists(PROP_BRIDGE.key) ? PROP_BRIDGE : null;
    this.add
      .image(
        pondX + 4,
        pondY + 22,
        bridgeArt
          ? bridgeArt.key
          : hasBridgeSprite
            ? YARD_TEXTURE.bridge
            : style.bridge,
      )
      .setOrigin(0.5, 0.5)
      .setScale(bridgeArt ? 1 : hasBridgeSprite ? 0.68 : 1.02)
      .setDepth(DEPTH_SCENERY - 0.55);
    this.tweens.add({
      targets: pond,
      alpha: 0.94,
      duration: 3200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // 家畜（2026-11-20 插画化）：原来用的是 style/*.png 的 16px 像素帧，
    // 再放大 2.4–2.7 倍 —— 一只鸡被拉到 25px，每片羽毛都是一块方形色，
    // 与旁边的插画树、插画角色、插画摊位是两种语言。
    // art 给出按世界像素出好的插画（scale = 1）；缺图则退回像素帧那条路径。
    //
    // 圈养（2026-11-24 迁回院子西侧）：农田东让 4 格后，三棚与鸡窝落在 x0..8；
    // 这里先铺畜棚地面、画 AI 棚体和蛋窝，再按畜牧档案创建牲口与公共食槽。
    this.createWestBarns();
    this.createAnimals();
    this.createTrough();

    for (const [x, y] of [
      [pondX - 116, pondY + 86],
      [pondX + 92, pondY + 92],
      [pondX - 176, pondY + 54],
      [pondX + 146, pondY + 60],
    ] as const) {
      this.add
        .image(x, y, style.flowers)
        .setOrigin(0.5, 1)
        .setScale(1.1)
        .setDepth(DEPTH_SCENERY + 0.15);
    }

    const hasOakSprites = this.textures.exists(YARD_TEXTURE.oakTree);
    const hasSmallOakSprite = this.textures.exists(YARD_TEXTURE.oakTreeSmall);
    const extraTrees: Array<[number, number, number, string, string | null]> = [
      [ORIGIN_X + GRID_W + 18, GRID_ORIGIN_Y + 72, hasOakSprites ? 2 : 1.28, hasOakSprites ? YARD_TEXTURE.oakTree : keys.tree, hasOakSprites ? this.styleFrame(YARD_TEXTURE.oakTree, 'body', 11, 9, 41, 63) : null],
      [ORIGIN_X + GRID_W + 24, GRID_ORIGIN_Y + 306, hasSmallOakSprite ? 1 : 1.04, hasSmallOakSprite ? YARD_TEXTURE.oakTreeSmall : keys.tree, hasSmallOakSprite ? this.styleFrame(YARD_TEXTURE.oakTreeSmall, 'body', 13, 3, 79, 34) : null],
    ];
    extraTrees.forEach(([x, y, scale, texture, frame], index) => {
      // 贴地投影：与主体分开的椭圆，深浅两层，避免树像浮在草面上
      this.add
        .ellipse(x, y - 2, (index === 0 ? 72 : 64), 16, 0x20301a, 0.15)
        .setDepth(DEPTH_SCENERY - 0.2);
      const tree = this.add
        .image(x, y, texture, frame ?? undefined)
        .setOrigin(0.5, 1)
        .setScale(scale)
        .setDepth(DEPTH_SCENERY);
      this.yardDecorTrees.push(tree);
      this.occluders.push({ img: tree, hidden: false });
      this.tweens.add({
        targets: tree,
        angle: index === 0 ? 0.8 : -0.6,
        duration: 3600 + index * 700,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });
  }

  /** 树的染色跟着节气走（见 TREE_TINTS 的说明） */
  private applyTreeTint(): void {
    const tint = TREE_TINTS[time.currentSeasonIndex];
    if (this.sceneryTree) this.sceneryTree.setTint(tint);
    for (const tree of this.yardDecorTrees) tree.setTint(tint);
  }

  /** 杂草跟草地基底套同一层季节 tint，避免秋黄地上长一丛鲜绿野草 */
  private applyWeedTint(): void {
    const tint = TREE_TINTS[time.currentSeasonIndex];
    for (const weed of this.weedSprites) {
      if (weed && weed.active) weed.setTint(tint);
    }
  }

  /** 草地基底跟着节气重染（开局与换季都调），避免跨季后基底停留在旧节气色 */
  private applyGroundTint(): void {
    this.groundGrass?.setTint(TREE_TINTS[time.currentSeasonIndex]);
  }

  /** 草地基底暖色叠加层归位到当前节气（开局/读档直接切，不做过渡） */
  private applyGroundOverlay(): void {
    const o = GROUND_OVERLAY[time.currentSeasonIndex];
    this.groundOverlay?.setFillStyle(o.color, o.alpha);
  }

  /** 换季过渡中按 mix 插值叠加层的颜色与透明度，与 sky/土壤色走同一 tween 节奏 */
  private refreshGroundOverlayMix(): void {
    const overlay = this.groundOverlay;
    if (!overlay) return;
    const from = GROUND_OVERLAY[this.colorFrom];
    const to = GROUND_OVERLAY[this.colorTo];
    const t = this.colorMix;
    const settled = t >= 1 || this.colorFrom === this.colorTo;
    const color = settled ? to.color : lerpColor(from.color, to.color, t);
    const alpha = settled ? to.alpha : from.alpha + (to.alpha - from.alpha) * t;
    overlay.setFillStyle(color, alpha);
  }

  /**
   * 把三位邻居放进村里的各自家门口。
   *
   * 邻居搬出「我的农田」后，他们的格子不再属于农田网格 —— 点击命中
   * 用独立的世界格 hit 区承载，距离检查也直接在世界格上做。
   */
  private createNpcs(): void {
    this.npcKeys = makeNpcTextures(this);

    NPC_SPOTS.forEach((spot, i) => {
      // 角色本体画在**自家门洞里**（见 worldMap 里 NPC_SPOTS 的注释）；
      // 交互判定仍用 spot.x / spot.y 那一格，玩家走到门前即可交谈。
      // 门洞的相对位置取自 makeHouseVariant：门在贴图底部正中，
      // 屋子原点在底边中点；换成素材木屋后房门更窄，站位贴到门槛线上
      const x = (spot.houseX + 0.5) * TILE + 1;
      const y = VILLAGE_HOUSE_BASE_Y + 16;

      // 脚下的影子：让 NPC「站」在地上而不是浮在门框里
      const shadow = this.add.ellipse(x, y + 14, 20, 7, 0x000000, 0.18).setDepth(DEPTH_NPC - 0.5);

      // 深度沿用 DEPTH_NPC：屋子在 DEPTH_SCENERY(-1)，本来就压不过 NPC，
      // 改成「比屋子高一点」反而会掉到地块/光标下面去
      //
      // 贴图优先用插画全身像（2026-11-20）；缺图退回 makeNpcTextures 的方块小人，
      // 两者高度相近（46 / 44），origin 0.9 让脚底落在同一条线上
      const art = NPC_ART[spot.npcId];
      const texKey = art && this.textures.exists(art.key) ? art.key : this.npcKeys[spot.npcId];
      const npcImg = this.add
        .image(x, y, texKey)
        .setOrigin(0.5, 0.9)
        .setDepth(DEPTH_NPC);

      // 原地呼吸：极轻微的纵向起伏 + 错开相位，避免三个人钉成木桩；
      // 只缩放不挪位，交谈距离判定完全不变
      this.tweens.add({
        targets: npcImg,
        scaleY: 1.04,
        duration: 1500 + i * 350,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
        delay: i * 500,
      });

      // 世界格 hit 区：NPC 不在农田网格里，必须自带可点区域
      const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
      hit.setDepth(DEPTH_NPC - 1);
      hit.setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        // 位置随日程变化，距离按「当前格」判定，而不是创建时的静态格
        const cell = this.npcViews.get(spot.npcId)?.cell ?? { x: spot.x, y: spot.y };
        if (Math.abs(cell.x - this.tx) <= 1 && Math.abs(cell.y - this.ty) <= 1) {
          bus.emit('npc:interact', { npcId: spot.npcId });
          // 第一章节点：陈伯登场（第一次与他交谈，一次性）
          if (spot.npcId === 'N01') this.advanceStory('n4-chenbo');
        } else {
          bus.emit('ui:message', { text: '太远了，走近再聊', kind: 'warn' });
        }
      });

      this.npcViews.set(spot.npcId, { img: npcImg, shadow, hit, cell: { x: spot.x, y: spot.y } });
      this.npcAt.set(`${spot.x},${spot.y}`, spot.npcId);
    });

    // 创建完立刻按当天日程落位（开局多为早/午，可能已经有人在外）
    this.refreshNpcPositions();
  }

  // ---- 畜牧（B3 阶段 2）：在栏牲口 + 食槽 ----------------------------------

  /** 物种 → 立绘素材 / 回退贴图 / 缩放（沿用阶段 1 插画化口径） */
  private animalArt(species: SpeciesId, style: ReturnType<typeof makeYardStyleTextures>): {
    art: PropArtAsset;
    tex: string;
    fb: string;
    scale: number;
    fbScale: number;
  } {
    if (species === 'cow') {
      return { art: PROP_COW, tex: YARD_TEXTURE.cow, fb: style.cow, scale: 2.7, fbScale: 1.1 };
    }
    if (species === 'pig') {
      return { art: PROP_PIG, tex: YARD_TEXTURE.pig, fb: style.pig, scale: 2.45, fbScale: 1.05 };
    }
    return { art: PROP_CHICKEN, tex: YARD_TEXTURE.chicken, fb: style.chicken, scale: 1.5, fbScale: 1.05 };
  }

  /** 按当前在栏档案重画一遍牲口；售出的不再出现，切时空 / 重开也走这里重建 */
  private createAnimals(): void {
    for (const v of this.animalViews.values()) {
      v.img.destroy();
      v.shadow.destroy();
      v.hit.destroy();
    }
    this.animalViews.clear();

    const style = makeYardStyleTextures(this);
    animal.list().forEach((ref, i) => {
      const spot = this.animalSpotFor(ref.id, ref.species);
      this.spawnAnimalView(ref, spot, style, i);
    });
  }

  /** 某只牲口在本物种槽位里的序号 → 取对应站位；超出槽位数量叠最后一格兜底 */
  private animalSpotFor(animalId: string, species: SpeciesId): { x: number; y: number } {
    const spots = ANIMAL_SPOTS[species];
    const sameSpecies = animal.list().filter((a) => a.species === species);
    const idx = Math.max(0, sameSpecies.findIndex((a) => a.id === animalId));
    return spots[Math.min(idx, spots.length - 1)];
  }

  /** 创建一只牲口的立绘 / 影子 / hit 区，登记进 animalViews；开局重建与添购补画共用 */
  private spawnAnimalView(
    ref: { id: string; species: SpeciesId; mood: number },
    spot: { x: number; y: number },
    style: ReturnType<typeof makeYardStyleTextures>,
    phase: number,
  ): void {
    const x = (spot.x + 0.5) * TILE;
    const y = (spot.y + 0.5) * TILE;
    const art = this.animalArt(ref.species, style);

    const shadow = this.add.ellipse(x, y + 12, 22, 8, 0x000000, 0.16).setDepth(DEPTH_SCENERY - 0.2);

    const hasArt = this.textures.exists(art.art.key);
    const styled = !hasArt && this.textures.exists(art.tex);
    const baseScale = hasArt ? 1 : styled ? art.scale : art.fbScale;
    const vis = moodVisual(ref.mood);
    const img = (
      hasArt
        ? this.add.image(x, y, art.art.key)
        : styled
          ? this.add.image(x, y, art.tex, 0)
          : this.add.image(x, y, art.fb)
    )
      .setOrigin(0.5, 1)
      .setScale(baseScale * vis.scale)
      .setAlpha(vis.alpha)
      .setDepth(DEPTH_SCENERY + 0.3);
    if (vis.tint !== null) img.setTint(vis.tint);

    // 呼吸起伏，错开相位；只纵向微动，站位与距离判定不变。
    // 欠佳更慢更轻、上佳更快更挺，与色温/体态一起表达心情档位。
    this.tweens.add({
      targets: img,
      y: y - vis.breathAmp,
      duration: vis.breathMs + phase * 260,
      delay: phase * 180,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
    hit.setDepth(DEPTH_NPC - 1);
    hit.setInteractive({ useHandCursor: true });
    hit.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.inputGateOpen) return;
      // 右键查看牲口；左键留给采摘 / 农活，不在动物身上触发
      if (pointer.button !== 2) return;
      if (Math.abs(spot.x - this.tx) <= 1 && Math.abs(spot.y - this.ty) <= 1) {
        bus.emit('animal:inspect', { animalId: ref.id });
      } else {
        bus.emit('ui:message', { text: '太远了，走近再看牲口', kind: 'warn' });
      }
    });

    this.animalViews.set(ref.id, { img, shadow, hit, cell: { x: spot.x, y: spot.y }, home: { x, y }, feeding: false, baseScale });
  }

  /**
   * 投喂或跨日改变心情后，按新档位刷新立绘的色温、体态与透明度。
   * 只改视觉，不动站位 / 碰撞 / 右键距离判定；呼吸 tween 不重启动，避免打断进食动画。
   */
  private applyAnimalMood(animalId: string, mood: number): void {
    const v = this.animalViews.get(animalId);
    if (!v) return;
    const vis = moodVisual(mood);
    v.img.setScale(v.baseScale * vis.scale).setAlpha(vis.alpha);
    if (vis.tint === null) v.img.clearTint();
    else v.img.setTint(vis.tint);
  }

  /** 跨日心情衰减后统一刷新一遍外观（等动物系统结算完再取快照） */
  private refreshAnimalMoods(): void {
    for (const ref of animal.list()) this.applyAnimalMood(ref.id, ref.mood);
  }


  /** 绘制食槽（木槽 + 槽内料堆），并挂左键放料的 hit 区 */
  private createTrough(): void {
    this.troughHit?.destroy();
    this.troughFeedGfx?.destroy();

    const g = this.add.graphics().setDepth(DEPTH_SCENERY + 0.1);
    this.troughFeedGfx = g;
    this.refreshTrough();
    addText(this, (TROUGH_CELL.x + 0.5) * TILE, (TROUGH_CELL.y + 0.5) * TILE + 4, '食槽', {
      fontFamily: FONT_FAMILY,
      fontSize: '8px',
      color: '#f4e6c8',
    })
      .setOrigin(0.5, 0.5)
      .setDepth(DEPTH_SCENERY + 0.2);

    const x = (TROUGH_CELL.x + 0.5) * TILE;
    const y = (TROUGH_CELL.y + 0.5) * TILE;
    const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
    hit.setDepth(DEPTH_NPC - 1);
    hit.setInteractive({ useHandCursor: true });
    hit.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.inputGateOpen) return;
      if (pointer.button !== 0) return;
      this.onTroughClicked();
    });
    this.troughHit = hit;
  }

  /** 按槽内存量重画料堆：草料浅黄、精饲料深褐；空槽只画木槽 */
  private refreshTrough(): void {
    const g = this.troughFeedGfx;
    if (!g) return;
    const x = (TROUGH_CELL.x + 0.5) * TILE;
    const y = (TROUGH_CELL.y + 0.5) * TILE;
    g.clear();
    // 槽体：两条木腿 + 厚木外框 + 深色内槽，空槽也一眼能认成「料槽」而不是一块木板。
    g.fillStyle(0x5a4228, 1);
    g.fillRect(x - 14, y + 5, 4, 7);
    g.fillRect(x + 10, y + 5, 4, 7);
    g.fillStyle(0x6a4f2e, 0.98);
    g.fillRect(x - 18, y - 9, 36, 17);
    g.fillStyle(0x9a7045, 1);
    g.fillRect(x - 16, y - 7, 32, 13);
    g.fillStyle(0x4b3526, 0.55);
    g.fillRect(x - 14, y - 5, 28, 8);
    g.lineStyle(1, 0x5a4228, 0.8);
    g.strokeRect(x - 18, y - 9, 36, 17);

    const snap = feeder.snapshot();
    if (snap.total > 0) {
      const color = snap.feed > 0 ? 0x7a5a2e : 0xc9b25e;
      g.fillStyle(color, 0.95);
      const n = Math.min(snap.total, 3);
      for (let i = 0; i < n; i += 1) {
        g.fillRect(x - 10 + i * 8, y - 10, 7, 6);
      }
    }
  }

  /** 点食槽：背包放一份料进槽，随后槽里有料就叫还没喂的牲口来吃 */
  private onTroughClicked(): void {
    if (Math.abs(TROUGH_CELL.x - this.tx) > 1 || Math.abs(TROUGH_CELL.y - this.ty) > 1) {
      bus.emit('ui:message', { text: '太远了，走到槽边再放料', kind: 'warn' });
      return;
    }
    this.deferAction(() => {
      const r = addFeedToTrough();
      if (!r.ok) {
        bus.emit('ui:message', { text: r.reason, kind: 'warn' });
        return;
      }
      const name = ITEM_BY_ID.get(r.feedItemId)?.name ?? '饲料';
      this.floatTextAt((TROUGH_CELL.x + 0.5) * TILE, (TROUGH_CELL.y + 0.2) * TILE, `+${name}`, '#ffd54f');
      const { fed } = feedAnimalsFromTrough();
      if (fed > 0) {
        bus.emit('ui:message', { text: `牲口过来吃了 ${fed} 份`, kind: 'success' });
      }
    });
  }

  /** 某只牲口被投喂后：走到槽边吃一口，再踱回原位（短动画，不做持续寻路） */
  private onAnimalFed(p: { animalId: string }): void {
    const v = this.animalViews.get(p.animalId);
    const ref = animal.byId(p.animalId);
    if (ref) this.applyAnimalMood(p.animalId, ref.mood);
    if (!v || v.feeding) return;
    v.feeding = true;
    const troughX = (TROUGH_CELL.x + 0.5) * TILE - 6;
    const troughY = (TROUGH_CELL.y + 0.5) * TILE;
    const distance = Phaser.Math.Distance.Between(v.img.x, v.img.y, troughX, troughY) / TILE;
    // 三棚拉长后，牛离公共食槽有 7 格。让它用 320ms 横穿整条走道，
    // 看起来是瞬移而不是「走过去吃」—— 远处的牲口只在原地低头，近处的才跑槽边。
    if (distance > 3) {
      this.tweens.add({
        targets: v.img,
        y: v.img.y - 4,
        duration: 180,
        yoyo: true,
        hold: 120,
        onComplete: () => {
          v.feeding = false;
        },
      });
      return;
    }
    this.tweens.add({
      targets: v.img,
      x: troughX,
      y: troughY,
      duration: 320,
      yoyo: true,
      hold: 320,
      onComplete: () => {
        v.feeding = false;
      },
    });
  }

  /** 某只牲口被卖掉：从场景移除立绘 / 影子 / hit 区 */
  private onAnimalSold(p: { animalId: string }): void {
    const v = this.animalViews.get(p.animalId);
    if (!v) return;
    v.img.destroy();
    v.shadow.destroy();
    v.hit.destroy();
    this.animalViews.delete(p.animalId);
    // 鸡被卖掉后，它在东棚对应的窝不该再留一枚蛋
    this.renderFacilityState();
  }

  /** 添购一只牲口入栏：按物种槽位补画立绘；容量 / 校验在编排层完成 */
  private onAnimalBought(p: { animalId: string; species: SpeciesId }): void {
    const ref = animal.byId(p.animalId);
    if (!ref) return;
    const spot = this.animalSpotFor(ref.id, ref.species);
    const style = makeYardStyleTextures(this);
    this.spawnAnimalView(ref, spot, style, this.animalViews.size);
    this.renderFacilityState();
  }

  /**
   * 按日程把邻居放到当下该在的位置。
   *
   * 自家（n1/n2/n3 等未登记外出点）回门洞；外出地点用 worldMap 的
   * NPC_SCHEDULE_SPOTS 给出的格子。位置一变，npcAt 与点击判定同步更新，
   * 玩家看到「人不在门口」时点过去也不会再弹出对话。
   */
  private refreshNpcPositions(): void {
    if (this.npcViews.size === 0) return;
    const ctx = {
      day: time.currentDay,
      weather: weather.currentWeather,
      act: story.currentAct(),
      progress: time.dayProgress,
    };
    for (const spot of NPC_SPOTS) {
      const view = this.npcViews.get(spot.npcId);
      if (!view) continue;
      const loc = npcSchedule.locationOf(spot.npcId, ctx);
      const out = loc ? NPC_SCHEDULE_SPOTS[spot.npcId]?.[loc] : undefined;
      const target = out
        ? {
            cellX: out.x,
            cellY: out.y,
            px: (out.x + 0.5) * TILE,
            py: (out.y + 0.5) * TILE,
          }
        : {
            cellX: spot.x,
            cellY: spot.y,
            px: (spot.houseX + 0.5) * TILE + 1,
            py: VILLAGE_HOUSE_BASE_Y + 16,
          };
      if (view.cell.x === target.cellX && view.cell.y === target.cellY) continue;
      this.npcAt.delete(`${view.cell.x},${view.cell.y}`);
      this.npcAt.set(`${target.cellX},${target.cellY}`, spot.npcId);
      view.cell = { x: target.cellX, y: target.cellY };
      view.img.setPosition(target.px, target.py);
      view.shadow.setPosition(target.px, target.py + 14);
      view.hit.setPosition(target.px, target.py);
      bus.emit('npc:locationChanged', { npcId: spot.npcId, locationId: loc ?? 'n1' });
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
   * 点击一个农田格的分流：杂物优先于农活。
   * 邻居已搬进村里（世界格 hit 区在 createNpcs），这里只剩农田自己的事。
   */
  private onCellClicked(col: number, row: number): void {
    this.hideCellHint();
    // 距离检查对所有交互生效 ——
    // 「人到不了就做不了」是这一类游戏空间感的基础
    if (!this.isWithinReach(col, row)) {
      bus.emit('ui:message', { text: '太远了，走过去再操作', kind: 'warn' });
      return;
    }
    // 手持水壶时记下按住目标格，供长按连续浇水（仅浇水，播种等不连续）
    this.markHoldPointer(col, row, false);

    // 杂物优先于农活：点击有杂草/石块的格子是「清除」，而不是锄地。
    // 这是低门槛即时反馈 —— 玩家在作物生长的空档也能「捡点东西」。
    // 同 deferAction 的理由：清除杂物与农活都会改状态、起 tween
    this.deferAction(() => {
      const kind = farm.debrisAt(col, row);
      if (kind) this.clearDebris(col, row);
      else this.act(col, row);
    });
  }

  /**
   * 清除一格杂物：给点小钱，让「捡」这件事有即时回报。
   * 钱由经济系统入账（这里调用 economy 的公开接口），并飘一个「+N 文」。
   *
   * 工具门槛：拔杂草用镰刀、搬石头用锄头 —— 「干不同的活用不同的工具」
   * 同样适用于杂活；工具不对时提示该拿哪一件。
   */
  private clearDebris(col: number, row: number): void {
    // 割哪丛草就转向哪丛：杂物的方向常常和人物正脸差 90°，
    // 不转身的话「镰刀凭空挥了一下，远处那丛草没了」
    this.faceToCell(col, row);
    const kind = farm.debrisAt(col, row);
    if (!kind) return;

    // 杂草用镰刀、石头与枯枝用锄头（枯枝是「扒拉到一边」，归在锄头下）
    const need: ToolId = kind === 'weed' ? 'sickle' : 'hoe';
    if (this.tool !== need) {
      const hint = kind === 'weed' ? '拔杂草要用镰刀' : '这个要用锄头清';
      bus.emit('ui:message', { text: `${hint}（工具条切换，或按数字键）`, kind: 'warn' });
      return;
    }

    // 先入包、成功才清地 —— 反过来会导致「草没了、东西也没拿到」两头落空。
    // 产出制造物资（需求 13）：清杂物不再直接给钱，而是「捡到即入背包」——
    // 想换钱就拿到货郎那儿卖，想做东西就留着。价值统一由物资的 price 承载
    const material = DEBRIS_MATERIAL[kind];
    const added = material ? inventory.add(material.itemId, material.qty) : null;
    if (material && added && !added.ok) {
      bus.emit('ui:message', { text: added.reason, kind: 'warn' });
      return; // 地不动，杂物还在
    }

    const removed = farm.clearDebris(col, row);
    if (!removed) return;

    // 移除该格的全部精灵（一格可能有多株草）—— 带一点向上飘散的消失动画
    const sprites = this.debrisSprites.get(`${col},${row}`) ?? [];
    for (const sprite of sprites) {
      this.tweens.add({
        targets: sprite,
        y: sprite.y - 10,
        alpha: 0,
        scale: sprite.scale * 0.6,
        duration: 180,
        onComplete: () => sprite.destroy(),
      });
    }
    this.debrisSprites.delete(`${col},${row}`);
    if (removed === 'weed') {
      const gone = new Set(sprites);
      this.weedSprites = this.weedSprites.filter((w) => !gone.has(w));
    }

    // 飘字：+物资名
    const matName = material ? (ITEM_BY_ID.get(material.itemId)?.name ?? material.itemId) : '';
    this.floatText(col, row, `+${matName} ×${material!.qty}`, '#ffd54f');
    this.showTool(need);
    const what = removed === 'weed' ? '割掉了一丛杂草' : removed === 'rock' ? '搬走了一块石头' : '拾起一根枯枝';
    bus.emit('ui:message', { text: `${what}，得到${matName} —— 可到货郎那儿卖，或留着做东西`, kind: 'info' });
    saveNow();
  }

  private createGrid(): void {
    const soilKey = makeSoilTexture(this);

    // 未开垦的整片「板结地」：不是一块纯色矩形 —— 那样像贴在草地上的棕色卡纸。
    // 画土色底 + 一道道犁沟横纹 + 四周压暗，读起来才像「一块还没翻的地」。
    // 2026-11-18：此前未锄格完全隐藏，草地与农田没有色差，玩家找不到可耕区。
    const bedX = ORIGIN_X;
    const bedY = GRID_ORIGIN_Y;
    const bedW = GRID_W;
    const bedH = farm.height * TILE;
    const bed = this.add.graphics().setDepth(DEPTH_SOIL - 0.1);
    bed.fillStyle(0x8d6a3f, 0.62);
    bed.fillRect(bedX, bedY, bedW, bedH);
    for (let ly = bedY + 7; ly < bedY + bedH - 2; ly += 9) {
      bed.lineStyle(1, 0x7a5732, 0.3);
      bed.lineBetween(bedX + 2, ly, bedX + bedW - 2, ly);
      bed.lineStyle(1, 0xa4805a, 0.22);
      bed.lineBetween(bedX + 2, ly + 2, bedX + bedW - 2, ly + 2);
    }
    // 四周压暗一圈：只留很淡的湿土边，边框收窄、降透明，
    // 避免一圈深色直角把土块像卡纸一样切在草皮上。
    bed.fillStyle(0x6f5030, 0.16);
    bed.fillRect(bedX, bedY, bedW, 4);
    bed.fillRect(bedX, bedY + bedH - 4, bedW, 4);
    bed.fillRect(bedX, bedY, 4, bedH);
    bed.fillRect(bedX + bedW - 4, bedY, 4, bedH);

    // 已锄地的垄沟与外沿：整片一张 Graphics，按连通块重绘（见 rebuildTilledEdges）
    this.tilledEdges = this.add.graphics().setDepth(DEPTH_SOIL_EDGE);

    for (let row = 0; row < farm.height; row += 1) {
      this.soilRects[row] = [];
      this.soilGrains[row] = [];
      this.cropSprites[row] = [];

      for (let col = 0; col < farm.width; col += 1) {
        const x = this.cellX(col);
        const y = this.cellY(row);

        // 未锄的地：淡土色底（不是完全隐藏）—— 隐藏会让整片农田在草地上「消失」，
        // 玩家开局找不到可耕区；留 0.18 透明度的土色，翻过的地才是实土。
        // 注意土色必须是矩形 fill 而不是「颗粒纹理 + tint」：
        // 颗粒纹理只有半透明斑点、没有底色，tint 透明区域等于没上色。
        //
        // 2026-11-18 第二轮：尺寸给满一格、去掉每格的 1px 描边。
        // 原先 29×29 + 深色描边，相邻两块已锄地之间永远夹着 3px 缝和两条边线，
        // 整片地像贴了一地瓷砖；现在的接缝只在外沿画（rebuildTilledEdges）。
        const soil = this.add.rectangle(x, y, TILE, TILE, 0xffffff);
        soil.setDepth(DEPTH_SOIL);
        soil.setVisible(false);

        // 独立的透明交互层：承载点击命中。
        // 不能挂在 soil 上 —— 未锄地时 soil 会 setVisible(false)，
        // 而 Phaser 里隐藏的 interactive 对象不再参与命中判定，
        // 那整块农田就点不动了。交互层始终可见（透明），与土色解耦。
        const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
        hit.setDepth(DEPTH_CURSOR - 1);
        hit.setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => this.showCellHint(col, row));
        hit.on('pointerout', () => this.hideCellHint());
        hit.on('pointerdown', () => this.onCellClicked(col, row));

        // 颗粒质感只在「已锄地」时显示（叠在土色之上）
        const grain = this.add.image(x, y, soilKey);
        grain.setDepth(DEPTH_GRAIN);
        grain.setVisible(false);
        // 同一张粒子纹理逐格平铺必然看出重复：按格子的奇偶翻四个方向打散
        grain.setFlipX(((col + row) & 1) === 1);
        grain.setFlipY((col & 1) === 1);

        // 初始纹理只是占位：种子阶段各作物共用形状，取任一作物均可（创建时不可见）
        const crop = this.add.image(x, y, this.cropKeys.C01.seed);
        crop.setDepth(DEPTH_CROP);
        crop.setVisible(false);
        this.applyCropDisplay(crop);

        this.soilRects[row][col] = soil;
        this.soilGrains[row][col] = grain;
        this.cropSprites[row][col] = crop;
      }
    }

    // 农田外框：未锄的地与草地融为一体后，「哪里能种」变得不可读 ——
    // 一个木色边框把可耕区明确圈出来，草地与农田的边界一眼可辨。
    // 2026-11-18：深绿 2px 框在满屏草里几乎看不见，改成土色宽带 + 四角标记。
    const frame = this.add.graphics().setDepth(DEPTH_SOIL - 0.5);
    const fx = ORIGIN_X - 4;
    const fy = GRID_ORIGIN_Y - 4;
    const fw = GRID_W + 8;
    const fh = farm.height * TILE + 8;
    frame.fillStyle(0xa98c5c, 0.28);
    frame.fillRect(fx, fy, fw, 3);
    frame.fillRect(fx, fy + fh - 3, fw, 3);
    frame.fillRect(fx, fy, 3, fh);
    frame.fillRect(fx + fw - 3, fy, 3, fh);
    frame.lineStyle(1, 0x4a3b26, 0.55);
    frame.strokeRect(fx, fy, fw, fh);
    // 四角短角标：小尺寸下也比一条 1px 线更容易读成「这是地块」
    frame.fillStyle(0xd8c49a, 0.85);
    for (const [cx, cy] of [
      [fx, fy],
      [fx + fw - 10, fy],
      [fx, fy + fh - 10],
      [fx + fw - 10, fy + fh - 10],
    ] as Array<[number, number]>) {
      frame.fillRect(cx, cy, 10, 3);
      frame.fillRect(cx, cy, 3, 10);
    }

    // 存档里可能已经有锄好的地：建完格子立刻按当前状态铺一次
    this.rebuildTilledEdges();
  }

  /**
   * 重绘「已锄地」的垄沟与外沿轮廓（2026-11-18）。
   *
   * 这个问题不在「格子不好看」，而在「格子被看见了」：逐格画底色、逐格画边框，
   * 相邻两格之间就永远有缝、有两道边，一整片翻过的地在眼里是一格一格的瓷砖。
   * 这里改成按**连通块**画：
   *   - 垄沟按「一行里的连续段」横穿整段，跨格不断；
   *   - 只在邻格没锄的那条边上描深线、往内压一道阴影，内部接缝什么都不画。
   * 于是相邻的已锄格连成一整片，而未锄的板结地与它的边界依然清楚。
   *
   * 调用时机：整片重建（refreshAllPlots）或单格操作（refreshPlot）之后。
   * 20×13 最多 260 格、每格四条边判断，一次重建是毫秒级的事，
   * 不做增量缓存 —— 少一层状态，就少一类「轮廓和地块对不上」的错位。
   */
  private rebuildTilledEdges(): void {
    const g = this.tilledEdges;
    if (!g) return;
    g.clear();

    const cols = farm.width;
    const rows = farm.height;
    const tilled = (c: number, r: number): boolean =>
      c >= 0 && r >= 0 && c < cols && r < rows && farm.plotAt(c, r).tilled;

    // 1) 垄沟：每行把连续已锄格并成一段，横线一次画穿整段。
    //    与未锄板结地共用同一套 9px 节奏，两种地的纹理才能接得上。
    for (let r = 0; r < rows; r += 1) {
      let c = 0;
      while (c < cols) {
        if (!tilled(c, r)) {
          c += 1;
          continue;
        }
        let end = c;
        while (end + 1 < cols && tilled(end + 1, r)) end += 1;

        const x0 = ORIGIN_X + c * TILE + 1;
        const x1 = ORIGIN_X + (end + 1) * TILE - 1;
        const rowTop = GRID_ORIGIN_Y + r * TILE;
        const rowBottom = rowTop + TILE;
        // 沟纹走全局网格（与未锄板结地同一个 7 + 9k），两种地的纹理才接得上。
        // 若按「每行 +8」起算，行高 32 不是 9 的整数倍，行与行之间会错 1px，
        // 已锄与未锄的交界处就看得出两套节奏。
        let ly = GRID_ORIGIN_Y + 7;
        while (ly < rowTop) ly += 9;
        for (; ly < rowBottom; ly += 9) {
          // 3px：1px 的线在 2.5 倍放大下会被抗锯齿抹成一层薄雾，读不出沟；
          // 翻过的土比板结地的浅犁沟更深，沟也要更宽一点
          g.lineStyle(3, 0x64462a, 0.34);
          g.lineBetween(x0, ly, x1, ly);
          // 沟下 2px 一道浅色：有明暗，线才像凹进去的沟，不像画上去的格线
          g.lineStyle(1, 0xc2a172, 0.22);
          g.lineBetween(x0, ly + 2, x1, ly + 2);
        }
        c = end + 1;
      }
    }

    // 2) 土块：翻过的土不会平得像一块布。每格按格子坐标生成 3 块确定性的
    //    小土坷垃（同一格每次重建位置一样，不会闪烁），压在沟纹之上，
    //    让「翻起来」这件事在 2.5 倍放大下也看得出来。
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!tilled(c, r)) continue;
        let seed = ((c * 73856093) ^ (r * 19349663) ^ 20261118) >>> 0;
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) % 4294967296;
          return seed / 4294967296;
        };
        const x0 = ORIGIN_X + c * TILE;
        const y0 = GRID_ORIGIN_Y + r * TILE;
        for (let i = 0; i < 4; i += 1) {
          const w = 3 + Math.floor(rnd() * 3);
          const h = 2 + Math.floor(rnd() * 2);
          const dx = 1 + Math.floor(rnd() * (TILE - w - 2));
          const dy = 1 + Math.floor(rnd() * (TILE - h - 2));
          g.fillStyle(rnd() > 0.5 ? 0xb08a5f : 0x77583a, 0.3);
          g.fillRect(x0 + dx, y0 + dy, w, h);
        }
      }
    }

    // 3) 外沿的内侧阴影：只往「界内」压，内部接缝不压
    g.fillStyle(0x5a4326, 0.18);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!tilled(c, r)) continue;
        const x0 = ORIGIN_X + c * TILE;
        const y0 = GRID_ORIGIN_Y + r * TILE;
        if (!tilled(c, r - 1)) g.fillRect(x0, y0, TILE, 2);
        if (!tilled(c, r + 1)) g.fillRect(x0, y0 + TILE - 2, TILE, 2);
        if (!tilled(c - 1, r)) g.fillRect(x0, y0, 2, TILE);
        if (!tilled(c + 1, r)) g.fillRect(x0 + TILE - 2, y0, 2, TILE);
      }
    }

    // 4) 外沿深线：同理只描外边界，紧贴内侧阴影的外缘
    g.lineStyle(1, 0x4a3b26, 0.32);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!tilled(c, r)) continue;
        const x0 = ORIGIN_X + c * TILE;
        const y0 = GRID_ORIGIN_Y + r * TILE;
        if (!tilled(c, r - 1)) g.lineBetween(x0, y0 + 0.5, x0 + TILE, y0 + 0.5);
        if (!tilled(c, r + 1)) g.lineBetween(x0, y0 + TILE - 0.5, x0 + TILE, y0 + TILE - 0.5);
        if (!tilled(c - 1, r)) g.lineBetween(x0 + 0.5, y0, x0 + 0.5, y0 + TILE);
        if (!tilled(c + 1, r)) g.lineBetween(x0 + TILE - 0.5, y0, x0 + TILE - 0.5, y0 + TILE);
      }
    }
  }

  /**
   * 把杂物（杂草/石块）画到对应格子上。
   *
   * 杂物独立于地块状态机 —— 它们是「点击清除给点小钱」的低门槛反馈，
   * 让玩家在作物生长的空档有事可做、有东西可捡（星露谷式杂活的核心快感）。
   */
  /**
   * 铺开开局杂物。
   *
   * 杂草按「一格多株」摆：同一格里随机 1–3 株不同变体，各带随机的
   * 偏移 / 缩放 / 翻转 —— 试玩反馈「星露谷的杂草一格不止一株，看起来
   * 十分茂盛」，单株一格的排布像插旗子，成簇才有野草的感觉。
   * 清除时按格清（farm 层仍是「一格一个杂物」），视觉与逻辑解耦。
   */
  /**
   * 世界数据整体换了一份之后，把画面同步到新数据上。
   *
   * 两个事件共用：
   *   - `game:restarted` —— 旧版清档重开（保留入口）
   *   - `slot:entered`   —— 启动选时空 / 切换平行时空 / 新建时空
   *
   * 切时空和清档重开对画面来说是同一件事：内存里的世界是旧一份数据画的，
   * 现在数据换成新一份了，地块、杂物、角色位置、节气色都要重画。
   */
  private redrawWorld(): void {
    // 角色落位：startNewGame / loadOrStartNewInner 已把 playerPos 设好
    this.setTile(playerPos.x, playerPos.y, 'down');
    this.updateCursor();
    // 环境色直接归位到当前节气，不做换季过渡 —— 世界是整体换的，不是一天天过渡来的
    this.colorFrom = time.currentSeasonIndex;
    this.colorTo = time.currentSeasonIndex;
    this.colorMix = 1;
    this.cameras.main.setBackgroundColor(GAME_BACKGROUND);
    this.applyTreeTint();
    this.applyWeedTint();
    this.applyGroundTint();
    this.applyGroundOverlay();
    this.refreshAllPlots();
    this.syncPickedWithFacility();
    this.renderFacilityState();
    // 草/石/枯枝是画出来的精灵，数据换了必须重铺，否则旧时空清过的格子永久空着
    this.rebuildDebris();
    // 牲口立绘与食槽同理：切时空 / 重开后按新数据重建（售出的不再出现）
    this.createAnimals();
    this.createTrough();
  }

  /**
   * 把所有杂物精灵销毁后按当前 farm 数据重铺一遍（2026-10-08）。
   *
   * 为什么需要它：清档重开（`game:restarted`）只重置了**数据**，
   * 而草/石/枯枝是 `createDebris` 画出来的精灵。数据回来、精灵没了，
   * 玩家清过的那批格子就永久空着 —— 看起来正是「草和石消失了」。
   *
   * 先销毁再重建，不能只补：不清 `debrisSprites` 就与旧精灵重叠，
   * 那是最糟的状态（一格两株草，点了只清掉一株，看起来像 bug）。
   */
  private rebuildDebris(): void {
    for (const list of this.debrisSprites.values()) {
      for (const im of list) im.destroy();
    }
    this.debrisSprites.clear();
    this.weedSprites = [];
    this.createDebris();
    // 院区点缀同理：数据换了（切时空/重开）精灵也要跟着重铺
    this.createYardScatter();
  }

  private createDebris(): void {
    const weedKeys = makeWeedTextures(this);
    const rockKey = makeRockTexture(this);
    const branchKey = makeBranchTexture(this);

    // 与 farmSystem 同一套确定性随机（固定种子）：杂草的株型与偏移
    // 每次重开都可复现，不会出现「同一份存档读档后杂草换了长相」
    let seed = 20260922;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        const kind = farm.debrisAt(col, row);
        if (!kind) continue;

        this.drawDebrisAt(col, row, kind, rnd, weedKeys, rockKey, branchKey);
      }
    }
  }

  /**
   * 院子框外的自然点缀：草簇 / 小石 / 枯枝均匀铺满整片院子，
   * 而不是只长在中央农田矩形里（避免视觉上杂物全挤在框内）。
   *
   * 2026-11-21 起**杂草与枯枝可拾取割取**（玩家反馈「看得见的枯木和草都该能捡」）：
   * 点位进 farmSystem 的院区杂物表（yard: 前缀键、世界格坐标），点击按
   * 「工具 + 身边一格」结算入包，清掉后按同一套再生周期长回原处，随存档持久化。
   * 小石仍是纯视觉点缀（它是碎石子，不是可搬的石块）。
   *
   * 固定种子保证每次开局长相一致；本方法幂等 —— 切时空/重开时先销毁旧精灵
   * 再按当前存档数据重铺（ensureYardDebris 不会把「清掉还没长回」的点位复活）。
   * 避让中央农田框、屋门垫与村口路牌。
   */
  private createYardScatter(): void {
    // 幂等重铺：先清掉上一遍的精灵与点位表
    for (const list of this.yardScatterSprites.values()) {
      for (const im of list) im.destroy();
    }
    this.yardScatterSprites.clear();
    this.yardScatterSpots.clear();

    const weedKeys = makeWeedTextures(this);
    const rockKey = makeRockTexture(this);
    const branchKey = makeBranchTexture(this);

    let seed = 20261028;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    // 中央农田框（与 createGrid 的外框一致），框内的杂物由 createDebris 负责
    const fx1 = ORIGIN_X - 4;
    const fx2 = ORIGIN_X + GRID_W + 4;
    const fy1 = GRID_ORIGIN_Y - 4;
    const fy2 = GRID_ORIGIN_Y + farm.height * TILE + 4;

    // 固定避让点：屋门垫（DOOR_YARD）、村口门框（格 12,17，2026-11-29 自西侧畜棚场挪出）
    const avoid: Array<[number, number, number]> = [
      [DOOR_YARD.x * TILE, DOOR_YARD.y * TILE, TILE * 1.6],
      [12 * TILE, 17 * TILE, TILE * 1.6],
    ];

    const inPlot = (x: number, y: number): boolean =>
      x >= fx1 && x <= fx2 && y >= fy1 && y <= fy2;
    const nearAvoid = (x: number, y: number): boolean =>
      avoid.some(([ax, ay, r]) => Math.abs(x - ax) < r && Math.abs(y - ay) < r) ||
      Boolean(this.yardPondRect?.contains(x, y));
    // 避让已有固定物：果园果树、鸡舍/鸡窝/蛋、晒场酱缸与晒匾 ——
    // 随机但要符合常理，草石枝不能长到树、鸡蛋上或落进酱缸
    const facilityRects = [ORCHARD_RECT, LIVESTOCK_RECT, WORKSHOP_RECT, ...LIVESTOCK_BARN_RECTS];
    const inFacility = (x: number, y: number): boolean =>
      facilityRects.some(
        (rc) =>
          x >= rc.x1 * TILE &&
          x < (rc.x2 + 1) * TILE &&
          y >= rc.y1 * TILE &&
          y < (rc.y2 + 1) * TILE,
      );
    // 左侧装饰树：getBounds 含向上展开的树冠，石/草/枝不落进树冠里
    const treeBox = this.sceneryTree?.getBounds();
    const inSceneryTree = (x: number, y: number): boolean =>
      !!treeBox &&
      x >= treeBox.left &&
      x <= treeBox.right &&
      y >= treeBox.top &&
      y <= treeBox.bottom;

    // 同一世界格只落一个可拾取点位（80px 单元抖动后可能挤进同一格）
    const usedCells = new Set<string>();

    // 网格化均匀铺满：把地面切成 80px 单元，每单元按概率落 1 个。
    // 纯随机会成簇、大片空地仍空；网格保证框外整片院子都有石/草/枯枝，
    // 而不是视觉上「杂物全挤在中央农田矩形里」。单元内再随机抖动，不排成网。
    const cell = 80;
    const y0 = GRID_ORIGIN_Y;
    const y1 = REGION_HEIGHT;
    const cols = Math.ceil(WORLD_WIDTH / cell);
    const rows = Math.ceil((y1 - y0) / cell);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (rnd() > 0.85) continue;
        const x = c * cell + rnd() * cell;
        const y = y0 + r * cell + rnd() * cell;
        if (inPlot(x, y) || nearAvoid(x, y) || inFacility(x, y) || inSceneryTree(x, y))
          continue;

        const roll = rnd();
        if (roll < 0.46) {
          const idx = Math.floor(rnd() * weedKeys.length);
          const tex = resolveWeedTex(this, weedKeys, idx);
          const scale = tex.base * (0.55 + rnd() * 0.28);
          const flip = rnd() < 0.5;
          this.registerYardScatter(x, y, 'weed', tex.key, tex.frame, scale, flip, usedCells);
        } else if (roll < 0.78) {
          const rockTex = resolveRockTex(this, rockKey, Math.floor(rnd() * 2));
          this.add
            .image(x, y, rockTex.key, rockTex.frame)
            .setScale(rockTex.base * 0.5)
            .setDepth(DEPTH_CROP + 1);
        } else {
          const branchTex = resolveBranchTex(this, branchKey, Math.floor(rnd() * 2));
          this.registerYardScatter(x, y, 'branch', branchTex.key, branchTex.frame, branchTex.base * 0.52, false, usedCells);
        }
      }
    }
  }

  /** 登记一处院区可拾取杂物：进数据表、记点位；当前长着才画精灵（清掉等再生的不画） */
  private registerYardScatter(
    x: number,
    y: number,
    kind: 'weed' | 'branch',
    texKey: string,
    frame: number | undefined,
    scale: number,
    flip: boolean,
    usedCells: Set<string>,
  ): void {
    const col = Math.floor(x / TILE);
    const row = Math.floor(y / TILE);
    const key = `${col},${row}`;
    if (usedCells.has(key)) return;
    usedCells.add(key);
    farm.ensureYardDebris(col, row, kind);
    this.yardScatterSpots.set(key, { x, y, kind, texKey, frame, scale, flip });
    if (farm.yardDebrisAt(col, row) === kind) this.drawYardScatterSprite(key);
  }

  /** 按点位表画一处院区杂物精灵（初铺与再生补画共用），挂点击拾取 */
  private drawYardScatterSprite(key: string): void {
    const spot = this.yardScatterSpots.get(key);
    if (!spot) return;
    const img = this.add
      .image(spot.x, spot.y, spot.texKey, spot.frame)
      .setScale(spot.scale)
      .setFlipX(spot.flip)
      .setDepth(DEPTH_CROP + 1);
    // 命中区 = 贴图外扩 8px：点在草叶/枝梢边缘也算点中
    img.setInteractive({
      useHandCursor: true,
      hitArea: new Phaser.Geom.Rectangle(-8, -8, img.width + 16, img.height + 16),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
    });
    img.on('pointerdown', () => this.deferAction(() => this.clearYardScatter(key)));
    const list = this.yardScatterSprites.get(key) ?? [];
    list.push(img);
    this.yardScatterSprites.set(key, list);
    if (spot.kind === 'weed') this.weedSprites.push(img);
  }

  /**
   * 拾取/割取一处院区杂物：与农田 clearDebris 同一套纪律 ——
   * 身边一格才够得着、工具要对（草用镰刀、枯枝用锄头）、先入包再清地。
   */
  private clearYardScatter(key: string): void {
    const spot = this.yardScatterSpots.get(key);
    if (!spot) return;
    const [col, row] = key.split(',').map(Number);
    if (Math.abs(col - this.tx) > 1 || Math.abs(row - this.ty) > 1) {
      bus.emit('ui:message', { text: '太远了，走过去再操作', kind: 'warn' });
      return;
    }
    const kind = farm.yardDebrisAt(col, row);
    if (!kind) return;

    const need: ToolId = kind === 'weed' ? 'sickle' : 'hoe';
    if (this.tool !== need) {
      const hint = kind === 'weed' ? '割杂草要用镰刀' : '枯枝要用锄头扒拉到一边';
      bus.emit('ui:message', { text: `${hint}（工具条切换，或按数字键）`, kind: 'warn' });
      return;
    }

    const material = DEBRIS_MATERIAL[kind];
    const added = material ? inventory.add(material.itemId, material.qty) : null;
    if (material && added && !added.ok) {
      bus.emit('ui:message', { text: added.reason, kind: 'warn' });
      return;
    }
    const removed = farm.clearYardDebris(col, row);
    if (!removed) return;

    // 转向目标再挥工具（与农田杂活一致）
    const dc = col - this.tx;
    const dr = row - this.ty;
    if (dc !== 0 || dr !== 0) {
      const dir: 'up' | 'down' | 'left' | 'right' =
        Math.abs(dc) > Math.abs(dr) ? (dc > 0 ? 'right' : 'left') : dr > 0 ? 'down' : 'up';
      this.actionFacing = dir;
      this.face(dir);
    } else {
      this.actionFacing = this.facing;
    }

    const sprites = this.yardScatterSprites.get(key) ?? [];
    for (const sprite of sprites) {
      this.tweens.add({
        targets: sprite,
        y: sprite.y - 10,
        alpha: 0,
        scale: sprite.scale * 0.6,
        duration: 180,
        onComplete: () => sprite.destroy(),
      });
    }
    this.yardScatterSprites.delete(key);
    if (removed === 'weed') {
      const gone = new Set(sprites);
      this.weedSprites = this.weedSprites.filter((w) => !gone.has(w));
    }

    const matName = material ? (ITEM_BY_ID.get(material.itemId)?.name ?? material.itemId) : '';
    this.floatTextAt(spot.x, spot.y - 12, `+${matName} ×${material!.qty}`, '#ffd54f');
    this.showTool(need);
    const what = removed === 'weed' ? '割掉了一丛杂草' : '拾起一根枯枝';
    bus.emit('ui:message', { text: `${what}，得到${matName} —— 可到货郎那儿卖，或留着做东西`, kind: 'info' });
    saveNow();
  }

  /**
   * 画**一格**的杂物（2026-10-09）。
   *
   * 从 `createDebris` 的内层循环里抽出来的 —— 因为它现在有两个调用方：
   * 建场景时画满一遍，以及 `debris:regrown` 时补画刚长回来的那一格。
   * 不抽出来的话，「补画」就得复制一份画法，两份迟早会不一致
   * （复制粘贴的经典后果：改了株型范围，忘了改补画那处）。
   *
   * `rnd` 由调用方传入：初始建造用固定种子（保证同一份存档每次读档
   * 长相一致），补画则用一个按格子算出来的种子 ——
   * 否则同一天同一格补画两次会长出不同的草，玩家会以为出 bug。
   */
  private drawDebrisAt(
    col: number,
    row: number,
    kind: DebrisKind,
    rnd: () => number,
    weedKeys: readonly string[],
    rockKey: string,
    branchKey: string,
  ): void {
    const cx = this.cellX(col);
    const cy = this.cellY(row);

    if (kind === 'rock') {
      // 变体按格子坐标定：同一格反复补画不会变造型，整片地里两种石头交错
      const tex = resolveRockTex(this, rockKey, (col + row) % 2);
      const rock = this.add
        .image(cx, cy, tex.key, tex.frame)
        .setScale(tex.base * 0.7)
        .setDepth(DEPTH_CROP + 1);
      this.debrisSprites.set(`${col},${row}`, [rock]);
      return;
    }
    if (kind === 'branch') {
      const tex = resolveBranchTex(this, branchKey, (col + row) % 2);
      const branch = this.add
        .image(cx, cy, tex.key, tex.frame)
        .setScale(tex.base * 0.66)
        .setDepth(DEPTH_CROP + 1);
      this.debrisSprites.set(`${col},${row}`, [branch]);
      return;
    }

    // 一格 1–3 株草，各带随机株型 / 偏移 / 缩放 / 翻转
    const count = 1 + Math.floor(rnd() * 3);
    const group: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor(rnd() * weedKeys.length);
      const tex = resolveWeedTex(this, weedKeys, idx);
      group.push(
        this.add
          .image(cx + (rnd() - 0.5) * TILE * 0.5, cy + (rnd() - 0.5) * TILE * 0.3, tex.key, tex.frame)
          .setScale(tex.base * (0.55 + rnd() * 0.3))
          .setFlipX(rnd() < 0.5)
          .setDepth(DEPTH_CROP + 1 + i * 0.01),
      );
    }
    this.debrisSprites.set(`${col},${row}`, group);
    this.weedSprites.push(...group);
  }

  /**
   * A 方案屏幕固定远景层：天空带 + 两层台阶远山，setScrollFactor(0,0) 钉在屏幕，
   * 不随世界滚动、无 hitbox、不参与碰撞。只占顶部窄带（农田从 y=96 起）。
   */
  private createBackdrop(): void {
    this.backdrop = this.add.container(0, 0).setScrollFactor(0, 0);
    this.backdrop.setDepth(DEPTH_BACKDROP);
    this.backdropGfx = this.add.graphics();
    this.backdrop.add(this.backdropGfx);
    this.syncBackdropZoom();
  }

  /** 抵消相机缩放并重绘远景：倍率变化、窗口 resize 都会走这里 */
  private syncBackdropZoom(): void {
    if (!this.backdrop) return;
    this.backdrop.setScale(1 / currentZoom());
    const g = this.backdropGfx;
    g.clear();
    const w = viewportWidth();

    // 顶部天空横带（极淡，仅做色带过渡）
    g.fillStyle(0xffffff, 0.04);
    g.fillRect(0, 0, w, 92);

    // 两层台阶远山：远层淡而高、近层深而低，山基统一沉在 y=92
    const ridge = (baseY: number, peakY: number, mountainW: number, color: number, alpha: number): void => {
      g.fillStyle(color, alpha);
      for (let x = 0; x < w + mountainW; x += mountainW) {
        const steps = 6;
        for (let s = 0; s < steps; s += 1) {
          const half = (mountainW / 2) * (1 - s / steps);
          const y = peakY + ((baseY - peakY) / steps) * s;
          g.fillRect(x + mountainW / 2 - half, y, half * 2, (baseY - peakY) / steps + 1);
        }
      }
    };
    ridge(92, 66, 180, ENV.mountainFar, 0.32);
    ridge(92, 80, 220, ENV.stoneDark, 0.38);
  }

  private createCursor(): void {
    // 选中标记：白色虚线点圈扁椭圆（参考图的虚线光圈），用 Graphics 逐点画
    this.cursor = this.add.graphics();
    this.cursor.setDepth(DEPTH_CURSOR);

    // 悬停动作提示：回答「点这一格会发生什么」。原来玩家要先点下去、
    // 被拒了才看到「该用哪件工具」；现在鼠标一上去就能看到动作与门槛。
    this.hoverLabel = addText(this, 0, 0, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: '#fff2c9',
      backgroundColor: 'rgba(47,31,18,0.88)',
      padding: { x: 6, y: 3 },
    })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_CURSOR + 3)
      .setVisible(false);
  }

  private createPlayer(): void {
    /**
     * 组装式人物（2026-10-04）。
     *
     * 容器原点放在**脚底**（与原 Image 的 setOrigin(0.5, 0.9) 等价），
     * 部件按各自枢轴摆位：容器坐标 = 枢轴位置 - 枢轴在贴图内的偏移。
     * 贴图尺寸与原来一致（32×44），所以深度、碰撞、相机跟随都不受影响。
     */
    this.farmerParts = makeFarmerParts(this);
    this.player = this.add.container(this.px, this.py);
    this.player.setDepth(DEPTH_PLAYER);
    // 比例（2026-11-02 反馈「人相对树/屋偏大」）：绕脚底锚点整体等比缩小，
    // 脚底位置、碰撞格、相机跟随都不变，只是视觉上收小一圈
    this.player.setScale(0.85);

    // 脚下柔和投影：贴地半透明椭圆，随容器移动/缩放，落在所有部件之下
    const shadow = this.add.graphics();
    shadow.fillStyle(0x1f3318, 0.3);
    shadow.fillEllipse(0, 3, 24, 6);
    shadow.setDepth(0);
    this.player.add(shadow);

    this.buildParts('down');

    // 手持农具（2026-11-20）：一个常驻 Image，操作时显形并跟着右臂末端走。
    // 原来是「在角色旁闪一个图标再上浮淡出」，读不出「是他拿着锄头在锄」——
    // 工具和手不在一个坐标系里，怎么调都像贴纸。
    this.handTool = this.add.image(0, 0, this.toolKeys.hoe).setVisible(false);
    this.handTool.setDepth(5); // armR 是 4，工具压在手前面
    this.player.add(this.handTool);
  }

  /**
   * 容器原点对应贴图内的哪个像素。
   *
   * 原来是 `image.setOrigin(0.5, 0.9)`：横向中心、纵向 90% 处。
   * 拆成容器后要自己换算 —— 枢轴 (atX, atY) 的容器坐标
   * = (atX − BASE_X, atY − BASE_Y)。写错这里表现为「部件整体错位一截」，
   * 而且因为所有部件一起错，看着像「人浮在半空」而不是「某个关节不对」。
   */
  private static readonly BASE_X = FARMER_W / 2;
  private static readonly BASE_Y = FARMER_H * 0.9;

  /** 按朝向重建部件（左右转向用 flipX，不重建） */
  private buildParts(facing: 'down' | 'up' | 'side'): void {
    for (const img of this.partImgs.values()) img.destroy();
    this.partImgs.clear();

    const set = this.farmerParts[facing];
    for (const [name, part] of Object.entries(set)) {
      const img = this.add.image(0, 0, part.key);
      // setOrigin 让图片的「枢轴像素」落在图片对象的原点上。
      // 分母用部件自己的贴图尺寸：插画躯干是裁切后的实际边长，不是 32×44
      img.setOrigin(part.pivotX / part.w, part.pivotY / part.h);
      // 再把该枢轴挪到它在角色身上的位置
      img.setPosition(part.atX - FarmScene.BASE_X, part.atY - FarmScene.BASE_Y);
      img.setDepth(part.depth);
      this.player.add(img);
      this.partImgs.set(name, img);
    }
    // 容器里的子对象按**添加顺序**渲染，setDepth 对它们不生效 ——
    // 不排这一次，四肢就全压在躯干上面：手臂像两根柱子挂在胸前，
    // 大腿也会盖住背带裤下摆。sort('depth') 才是让 part.depth 真正生效的那一步。
    this.player.sort('depth');
  }

  /**
   * 设置角色朝向（2026-10-04 起是换部件，不是换整图）。
   *
   * 左右仍然只用一套侧面部件 + flipX 翻转 —— 一份部件当两份用，
   * 也避免了左右两套手绘不一致这类问题。
   */
  private face(dir: 'up' | 'down' | 'left' | 'right'): void {
    if (this.facing === dir) return;
    this.facing = dir;
    const facing = dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'side';
    this.buildParts(facing);
    // 部件是按「面朝右」画的，朝左时整组镜像
    const flip = dir === 'left';
    for (const img of this.partImgs.values()) img.setFlipX(flip);
  }

  /**
   * 面向某一格：点哪格、锄哪格，人就转过去（2026-11-20）。
   *
   * 原来操作与朝向是两回事 —— 玩家面朝下点左边那丛草，人不动、草被割了，
   * 「他到底对着哪儿干活」读不出来。这里在动作真正执行前先转身，
   * 顺手把「这次朝哪」记下来给农具用（见 syncHandTool）。
   *
   * ⚠️ 传进来的是**农田本地格**（act / clearDebris / onCellClicked 的口径），
   * 而 this.tx / ty 是**世界格**，两者差着 FARM_TILE_X / Y 这一整个偏移。
   * 第一版漏了这层平移，dc 被常量吃掉，人永远朝左或朝上 ——
   * 这正是试玩时「扭头方向不对」的来源。换算写在这里，只此一处。
   *
   * 斜向操作取主轴（格差绝对值大的那条）：32px 的小人做不出 45° 朝向，
   * 取主轴比强算斜角更像人在「侧身对着那格」。
   */
  private faceToCell(col: number, row: number, isField: boolean = false): void {
    const w = isField ? this.fieldWorldCell(col, row) : { x: col + FARM_TILE_X, y: row + FARM_TILE_Y };
    const dc = w.x - this.tx;
    const dr = w.y - this.ty;
    if (dc === 0 && dr === 0) {
      // 操作脚下这一格（站在田埂上锄面前的地）：保持当前朝向，农具同向
      this.actionFacing = this.facing;
      return;
    }
    const dir: 'up' | 'down' | 'left' | 'right' =
      Math.abs(dc) > Math.abs(dr) ? (dc > 0 ? 'right' : 'left') : dr > 0 ? 'down' : 'up';
    this.actionFacing = dir;
    this.face(dir);
  }

  /**
   * 每帧更新人物动作（2026-10-04）。
   *
   * 两套动作共用一条时间轴：
   *   - **走路**：两条腿绕髋反相摆动，两条臂绕肩反相轻摆（与腿反相，像真的在走）
   *   - **挥工具**：右臂绕肩大幅摆一下，带出「抡」的弧线
   *
   * 站立时相位仍缓慢推进但幅度趋近 0，于是停下来是自然的收势，
   * 而不是「啪」地定格。
   */
  private animatePlayer(delta: number): void {
    const swinging = this.time.now < this.swingUntil;
    // 挥动时暂停走路：两者叠加会变成「一边走一边抡」，读不出在干什么
    const walking = this.movingNow && !swinging;

    this.stepPhase += delta * (walking ? 0.014 : 0.004);
    const phase = this.stepPhase;

    // 腿：髋部为轴，±17° 摆动。原来 ±14° 太收，接插画躯干后几乎看不出来
    const legSwing = walking ? Math.sin(phase) * 0.3 : 0;
    const setLeg = (name: string, sign: number): void => {
      const img = this.partImgs.get(name);
      if (img) img.setRotation(sign * legSwing);
    };
    setLeg('legL', 1);
    setLeg('legR', -1);

    // 手臂：与**对侧**腿同相（左腿前摆时右臂前摆），避免同手同脚顺拐。
    // legL=+sin、legR=-sin；故 armR=+sin 跟左腿、armL=-sin 跟右腿。
    const armSwing = walking ? Math.sin(phase) * 0.24 : 0;
    this.partImgs.get('armL')?.setRotation(-armSwing);
    if (swinging) {
      // 挥砍：0 → −0.9 rad → 回位，用 sin 的一个完整周期表达「抡起-落下」
      const t = 1 - (this.swingUntil - this.time.now) / SWING_MS;
      this.partImgs.get('armR')?.setRotation(Math.sin(t * Math.PI) * -0.95);
    } else {
      this.partImgs.get('armR')?.setRotation(armSwing);
    }

    // 上下起伏：一步一颠（|sin| 让频率翻倍），幅度 1.6px。
    // 只颠上身、脚底钉在地面 —— 只摆四肢不颠躯干是最典型的「木偶走路」，
    // 加这一条立刻从「四肢在转」变成「人在走」。
    const upperPart = this.farmerParts[
      this.facing === 'up' ? 'up' : this.facing === 'down' ? 'down' : 'side'
    ].upper;
    const upper = this.partImgs.get('upper');
    if (upper) {
      const bob = walking ? Math.abs(Math.sin(phase)) * 1.6 : 0;
      upper.setY(upperPart.atY - FarmScene.BASE_Y - bob);
    }

    // 手上的农具：位置与角度都从右臂反算，所以手臂摆到哪、工具就跟到哪，
    // 不会出现「人已经抡到一半，锄头还在旁边飘」的脱节。
    this.syncHandTool();
  }

  /**
   * 把手持农具对齐到右臂末端，并让它朝着这次操作的目标（2026-11-20）。
   *
   * **位置**：右臂是绕肩（枢轴 23）旋转的图，手中心在枢轴正下方 reach 处，
   * 旋转 θ 后手点 = 臂原点 + (−reach·sinθ, reach·cosθ)；朝左时整臂 flipX，x 分量取反。
   *
   * **角度**：不再沿用臂角。手臂只有一根 rotation，表达不了「朝左挥」「朝上浇」；
   * 这里按图标里量出的握持点算出图标自身的指向角，再补到「目标方向角」上。
   * 于是浇水时壶嘴朝幼苗、割草时镰刀朝草丛、撒种时口袋朝空地，
   * 抡的那一下再叠加一个 sin 弧（先抬后落）。
   */
  private syncHandTool(): void {
    const img = this.handTool;
    const arm = this.partImgs.get('armR');
    if (!img || !arm || !img.visible) return;
    if (this.time.now > this.handToolUntil) {
      img.setVisible(false);
      return;
    }

    const reach = 11.4;
    const armRot = arm.rotation;
    const sign = arm.flipX ? -1 : 1;
    img.setPosition(arm.x - Math.sin(armRot) * reach * sign, arm.y + Math.cos(armRot) * reach);

    const grip = TOOL_GRIP[this.handToolKind];
    // 图标内容相对握点的方向：锄头握点在左下 → 图标自身指向右上，角度为负
    const iconAngle = Math.atan2(0.5 - grip.y, 0.5 - grip.x);
    const target = DIR_ANGLE[this.actionFacing];
    // flipX 是 x 轴反射，会把指向角变成 π − θ，所以镜像时要反过来解
    let rot = (sign < 0 ? Math.PI - target : target) - iconAngle;

    if (this.time.now < this.swingUntil) {
      const t = 1 - (this.swingUntil - this.time.now) / SWING_MS;
      // 镜像坐标系里「抬起」的方向也反，符号跟着翻
      rot += (sign < 0 ? 1 : -1) * Math.sin(t * Math.PI) * 0.5;
    }

    img.setRotation(rot);
    img.setFlipX(sign < 0);
  }

  /** 触发一次挥工具动画（锄地 / 砍树 / 割草 / 钓鱼都走它） */
  private swingTool(): void {
    this.swingUntil = this.time.now + SWING_MS;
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
    this.spaceKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    // R：强制复位卡住的过渡（自救入口）。
    // 万一出现「全黑/动不了」，玩家不必刷新页面也能脱身
    kb.on('keydown-R', () => {
      if (!this.inputGateOpen) return;
      this.forceRecoverTransition();
    });

    // X：等待咬钩时主动收竿。抛竿后浮标漂在水面，玩家不想等了可以直接撤回；
    // 不给入口的话只能干等定时器，不知道这一竿还能放弃。
    kb.on('keydown-X', () => {
      if (!this.inputGateOpen) return;
      if (this.fishing === 'waiting') this.cancelFishing(true);
    });

    // Space 操作「脚下的格」；站在田埂/屋里时则操作面前一格。
    // 这是键盘玩家的完整操作路径：移动 + Space + 工具条，全程不用碰鼠标。
    kb.on('keydown-SPACE', () => {
      if (!this.inputGateOpen) return;
      // 设施优先于农活：站在果园/鸡舍/晒场这些地方按空格，
      // 玩家的意图显然是「用这处设施」而不是「锄脚下这块地」。
      // 设施都画在农田网格之外，两者本来也不会重叠，这里只是把意图写明确。
      const near = facility.at(this.tx, this.ty);
      if (near) {
        // 空格同样落到**最近的那个具体产出物**上（砍树就是砍一下，不是砍倒）。
        // 键盘与鼠标必须是同一套结果，否则「键盘少一块功能」的老问题又回来了
        this.deferAction(() => {
          const idx = this.nearestSpotIndex(near);
          if (idx === undefined) {
            // 🔴 这两种情况必须分开说（2026-10-04）
            // 之前一律报「今天已经采集完了」，但绝大多数时候其实是
            // **玩家站的这片没有可采的对象**（林子很大，5 个点散在各处）。
            // 报错了原因，玩家反复按空格、看着牌子不动，
            // 结论是「次数判断错了」—— 而次数其实还剩 4。
            if (facility.remaining(near) <= 0) {
              bus.emit('ui:message', {
                text: `${near.name}今天没有可采的`,
                kind: 'warn',
              });
            }
            return;
          }
          this.hitFacilitySpot(near, idx);
        });
        return;
      }

      const inField = this.regionId === 'field';
      const cell = inField
        ? this.fieldCellUnderPlayer() ?? this.fieldCellFacing()
        : this.farmCellUnderPlayer() ?? this.farmCellFacing();
      if (!cell) {
        // 站在农田框外（院区草地）：空格同样能拾取身边/面前的枯枝杂草，
        // 与鼠标点击是同一条结算路径 —— 键盘玩家不该少一块功能
        const dx = this.facing === 'left' ? -1 : this.facing === 'right' ? 1 : 0;
        const dy = this.facing === 'up' ? -1 : this.facing === 'down' ? 1 : 0;
        const candidates = [
          { x: this.tx, y: this.ty },
          { x: this.tx + dx, y: this.ty + dy },
        ];
        const hit = candidates.find((c) => farm.yardDebrisAt(c.x, c.y));
        if (hit) this.deferAction(() => this.clearYardScatter(`${hit.x},${hit.y}`));
        return;
      }
      // 与鼠标点击走**同一条**路径：杂物优先于农活。
      // 两条路径必须一致 —— 否则键盘玩家割不掉草、搬不走石头，
      // 会以为「键盘少了一块功能」（F 键与右键当初的差异就是这么来的）。
      this.deferAction(() => {
        if (inField) {
          this.act(cell.col, cell.row, true);
          return;
        }
        const kind = farm.debrisAt(cell.col, cell.row);
        if (kind) this.clearDebris(cell.col, cell.row);
        else this.act(cell.col, cell.row);
      });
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
    // 松开鼠标：结束鼠标侧的长按连续浇水（空格长按由 spaceKey.isDown 独立判断）
    this.input.on('pointerup', () => {
      this.holdByPointer = false;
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
      bus.on('debug:warp', (p) => {
        this.setTile(p.x, p.y, 'down');
      }),
    );
  }

  /**
   * 摊位打开时冻结本场景的输入。
   * 否则摊位面板底下的地块仍会响应点击（Phaser 的输入是按场景分发的，
   * 上层场景挡住画面并挡不住下层场景的命中判定）。
   */
  /**
   * 冻结 / 解冻下层输入（面板打开时用）。
   *
   * 🔴 冻结时必须 `resetKeys()`，否则会出「人物一直朝一个方向走」：
   * `input.enabled = false` 只是**停止派发**键盘事件，玩家按着的方向键
   * 因此收不到 keyup —— `keyA.isDown` 一直是 true。面板一关就恢复派发，
   * 第一帧读到的还是那个 true，人物立刻朝那个方向走（而玩家的手指早松了）。
   *
   * 这不是「面板挡住了移动」，是**键的状态被冻结在了按下那一刻**。
   * `resetKeys()` 把所有键复位到未按下。
   */
  /**
   * 面板打开时，下层输入**是否放行**。
   *
   * 🔴 不能只靠 `input.enabled = false`。实测（2026-10-04）：那样设之后
   * 按空格仍然会触发锄地/采摘 —— 因为 `kb.on('keydown-SPACE', …)` 这类回调
   * 在**创建时**就挂在 KeyboardPlugin 的 emitter 上了，
   * `keyboard.enabled` 只影响插件自己的 update，不影响已注册的监听器。
   *
   * 所以真正的闸门是这个布尔：所有键鼠回调第一行都问它。
   * 菜单里点任何一项、面板开关，都不该顺手在田里干一下活。
   */
  inputGateOpen = true;

  private setFarmInputEnabled(enabled: boolean): void {
    this.inputGateOpen = enabled;
    this.input.enabled = enabled;
    if (this.input.keyboard) {
      this.input.keyboard.enabled = enabled;
      // 冻结与解冻**都要**复位：冻结解决「松手收不到 keyup」，
      // 解冻再复位一次兜住「冻结期间按过其它键」（面板开着也能按 H/C/E）
      this.input.keyboard.resetKeys();
    }
  }

  // -------------------------------------------------------------------------
  // 玩法动作 —— 规则全部在系统层，这里只负责转达结果
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // 剧情节点：一次性、幂等（是否已触发由 StoryState 持久化）
  // -------------------------------------------------------------------------

  private advanceStory(nodeId: string): void {
    if (story.hasNode(nodeId)) return;
    const def = storyNodeById(nodeId);
    if (!def) return;
    if (!story.completeNode(nodeId)) return;
    bus.emit('ui:message', { text: def.text, kind: 'info' });
  }

  /** 记下鼠标按住的目标格（仅手持水壶）；供长按连续浇水，播种等工具不进入。 */
  private markHoldPointer(col: number, row: number, isField: boolean): void {
    if (this.tool !== 'can') {
      this.holdByPointer = false;
      return;
    }
    this.holdByPointer = true;
    this.holdCol = col;
    this.holdRow = row;
    this.holdIsField = isField;
    this.holdLastTick = this.time.now;
  }

  /**
   * 长按连续浇水：按住（鼠标按住地块 / 空格按住）期间，按节流间隔对目标格浇水。
   * 只对手持水壶成立；锄地、播种、收获、清除一律不连续。站在设施旁不连续浇地块。
   */
  private tickHoldWater(time: number): void {
    if (!this.inputGateOpen || this.tool !== 'can') {
      this.holdByPointer = false;
      return;
    }
    // 站在设施（树/棚舍/晒场）旁时，空格意图是用设施，不连续浇脚下地。
    if (facility.at(this.tx, this.ty)) {
      return;
    }

    let col = -1;
    let row = -1;
    let isField = false;
    let held = false;
    if (this.holdByPointer && this.holdCol >= 0) {
      col = this.holdCol;
      row = this.holdRow;
      isField = this.holdIsField;
      held = true;
    } else if (this.spaceKey && this.spaceKey.isDown) {
      const inField = this.regionId === 'field';
      const cell = inField
        ? this.fieldCellUnderPlayer() ?? this.fieldCellFacing()
        : this.farmCellUnderPlayer() ?? this.farmCellFacing();
      if (cell) {
        col = cell.col;
        row = cell.row;
        isField = inField;
        held = true;
      }
    }

    if (!held) return;
    if (time - this.holdLastTick < FarmScene.HOLD_WATER_MS) return;
    this.holdLastTick = time;
    // quiet：连续浇水不重复弹消息、不重复泼水（重复浇过的地由系统层挡掉）
    this.act(col, row, isField, true);
  }

  private act(col: number, row: number, isField: boolean = false, quiet: boolean = false): void {
    // 先转身再看工具够不够：点哪块地人就朝哪块，工具不对也别用后脑勺对着它
    this.faceToCell(col, row, isField);
    // 工具升级（需求 13 水壶 + A8 锄头 / 镰刀）：对应工具升级后，一次覆盖周围 3×3。
    // 放在这里而不是作物系统里 —— 「一次覆盖多大范围」是操作层的事，
    // 地块本身仍然只认「被操作了一次」。
    // 选中肥料时不走批量：施肥只作用于当前这一块，且不占用农具范围。
    const fertilizing = hotbar.selectedFertilizerItemId !== null;
    const areaUpgraded =
      !fertilizing &&
      ((this.tool === 'can' && upgrades.watering) ||
        (this.tool === 'hoe' && upgrades.hoe) ||
        (this.tool === 'sickle' && upgrades.sickle));
    if (areaUpgraded) {
      let acted = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const r = isField
            ? farm.actField(col + dc, row + dr, { seedItemId: hotbar.selectedSeedItemId, tool: this.tool })
            : farm.act(col + dc, row + dr, { seedItemId: hotbar.selectedSeedItemId, tool: this.tool });
          if (r.ok) acted += 1;
        }
      }
      if (acted > 0) {
        const verb = this.tool === 'can' ? '浇' : this.tool === 'hoe' ? '翻' : '清';
        // 连续浇水（quiet）下不重复弹消息、飘字与泼水，避免按住时刷屏；结算照常。
        if (!quiet) {
          bus.emit('ui:message', { text: `一次${verb}了 ${acted} 块地`, kind: 'success' });
          this.floatText(col, row, `${verb}了 ${acted} 块`, '#8ecae6', isField);
        }
        if (this.tool === 'can' && !quiet) this.waterSplash(col, row, isField);
        // 3×3 一次改了九格：只有单格路径会 refreshPlot，
        // 这里不补一次整片刷新，翻过的九块地会停在旧画面上
        if (isField) this.refreshAllFieldPlots();
        else this.refreshAllPlots();
      }
      saveNow();
      return;
    }

    // 工具门槛在系统层判定：工具不对会拿到 ok=false 与一句「该用什么」的提示
    const result = isField
      ? farm.actField(col, row, {
          seedItemId: hotbar.selectedSeedItemId,
          fertilizerItemId: hotbar.selectedFertilizerItemId,
          tool: this.tool,
        })
      : farm.act(col, row, {
          seedItemId: hotbar.selectedSeedItemId,
          fertilizerItemId: hotbar.selectedFertilizerItemId,
          tool: this.tool,
        });

    if (isField) this.refreshFieldPlot(col, row);
    else this.refreshPlot(col, row);

    // 收获的即时反馈：一个「+1」飘字向上浮起。
    // 收获是最有成就感的瞬间，光改数值不够，得让眼睛看到「东西到手了」。
    if (result.ok && result.action === 'harvest') {
      this.floatText(col, row, '+1', '#ffd54f', isField);
      this.harvestBurst(col, row, isField);
    }
    // 重复浇过的地 to===from：不泼水；连续浇水（quiet）下也不重复泼水。
    if (result.ok && result.action === 'water' && !quiet && result.to !== result.from) {
      this.waterSplash(col, row, isField);
    }
    if (result.ok && result.action === 'fertilize') {
      this.floatText(col, row, '施肥', '#a5d6a7', isField);
    }

    // 工具闪现：操作时角色旁亮出对应的农具 ——
    // 回应「没有工具」的反馈，但不改一键式操作的低门槛设计
    if (result.ok) {
      // 第一章节点：首次播种（一次性，StoryState 幂等）
      if (result.action === 'sow') this.advanceStory('n3-first-sow');
      const tool: Partial<Record<typeof result.action, ToolKind>> = {
        till: 'hoe',
        sow: 'pouch',
        water: 'can',
        harvest: 'basket',
      };
      const kind = tool[result.action];
      if (kind) this.showTool(kind);
      // 挥一下手臂：浇水、收获这些「手上的动作」也要看得见，
      // 否则角色在原地不动，玩家会以为点击没生效
      this.swingTool();
    }

    // 文案由系统层返回、场景层发送 —— 系统层不决定用什么口吻对玩家说话
    if (!quiet && result.message) bus.emit('ui:message', result.message);
    if (result.ok) saveNow();
  }

  /**
   * 手持农具（2026-11-20 重做）。
   *
   * 旧版是「在角色右侧闪一个图标、上浮 10px 淡出」—— 工具和身体是两套坐标系，
   * 观感上像天上掉下来一件东西，读不出「他正拿着锄头锄地」。
   * 现在工具挂在右臂末端（见 syncHandTool），跟着手臂甩出去、收势后一起收回。
   */
  private showTool(kind: ToolKind): void {
    const img = this.handTool;
    if (!img) return;
    // 先记下是哪件：握点、图标自身的斜度都按它算（见 syncHandTool）
    this.handToolKind = kind;
    const icon = TOOL_ICON[kind];
    const hasArt = this.textures.exists(icon.key);
    img.setTexture(hasArt ? icon.key : this.toolKeys[kind]);
    if (hasArt) {
      // 锚点用图标里量出来的握持点（锄头在左下、斧头在右下），
      // 按底边中点挂会悬空一截；容器类是双手托着，握点本来就在底部中间
      const grip = TOOL_GRIP[kind];
      img.setOrigin(grip.x, grip.y);
      img.setScale(kind === 'pouch' || kind === 'basket' ? 0.12 : 0.14);
    } else {
      img.setOrigin(0.5, 0.5);
      img.setScale(1.1);
    }
    img.setAlpha(1);
    img.setVisible(true);
    this.handToolUntil = this.time.now + SWING_MS + 320;
    this.syncHandTool();
  }

  /**
   * 飘字：在格子上方浮起一段文字并淡出。
   * 收获的「+1」、清杂物的「+N 文」都走这里 —— 不打断操作，可连续触发。
   * 农田格坐标版：换算成世界像素后交给 floatTextAt。
   */
  private floatText(col: number, row: number, text: string, color: string, isField: boolean = false): void {
    const cx = isField ? this.fieldCellX(col) : this.cellX(col);
    const cy = (isField ? this.fieldCellY(row) : this.cellY(row)) - TILE * 0.4;
    this.floatTextAt(cx, cy, text, color);
  }

  /** 飘字的世界像素版：钓鱼等发生在农田网格之外的反馈也用它 */
  private floatTextAt(x: number, y: number, text: string, color: string): void {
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
   * 收获庆祝：在格子处撒一小撮金色碎粒，向四周散开、上扬并淡出。
   * 只作氛围点缀，不打断操作，可与 +1 飘字同时出现。
   */
  private harvestBurst(col: number, row: number, isField: boolean = false): void {
    const cx = isField ? this.fieldCellX(col) : this.cellX(col);
    const cy = (isField ? this.fieldCellY(row) : this.cellY(row)) - TILE * 0.4;
    for (let i = 0; i < 7; i += 1) {
      const dot = this.add
        .rectangle(cx, cy, 4, 4, 0xffd54f)
        .setDepth(DEPTH_CURSOR + 1);
      const dx = (Math.random() - 0.5) * 48;
      const rise = 22 + Math.random() * 22;
      this.tweens.add({
        targets: dot,
        x: cx + dx,
        y: cy - rise,
        alpha: 0,
        scale: 0.4,
        duration: 520 + Math.random() * 180,
        ease: 'Cubic.easeOut',
        onComplete: () => dot.destroy(),
      });
    }
  }

  /**
   * 浇水水花：在格子处溅起几滴水蓝色小珠，向两侧散开并落下淡出。
   * 与收获金色碎粒同构，只作氛围点缀。
   */
  private waterSplash(col: number, row: number, isField: boolean = false): void {
    const cx = isField ? this.fieldCellX(col) : this.cellX(col);
    const cy = (isField ? this.fieldCellY(row) : this.cellY(row)) - TILE * 0.3;
    for (let i = 0; i < 6; i += 1) {
      const drop = this.add
        .rectangle(cx, cy, 3, 5, 0x8ecae6)
        .setDepth(DEPTH_CURSOR + 1);
      const dx = (Math.random() - 0.5) * 40;
      this.tweens.add({
        targets: drop,
        x: cx + dx,
        y: cy + 14 + Math.random() * 10,
        alpha: 0,
        scale: 0.5,
        duration: 420 + Math.random() * 160,
        ease: 'Cubic.easeIn',
        onComplete: () => drop.destroy(),
      });
    }
  }

  /**
   * 一处水面泛起两圈扩散的涟漪（2026-11-20，渡口撒网/收网用）。
   *
   * 与 waterSplash 的区别：那个是浇地的水珠（按格、往上跳），
   * 这个是**水面被扰动**的同心圆，横向铺开、不飞起来 ——
   * 同一套「水」的动作不该在两种场合长得一样。
   */
  private waterRipple(x: number, y: number): void {
    for (let i = 0; i < 2; i += 1) {
      const ring = this.add.circle(x, y, 5, 0xffffff, 0).setStrokeStyle(1, 0xbfe6ff, 0.8);
      ring.setDepth(DEPTH_CROP + 1);
      this.tweens.add({
        targets: ring,
        scale: 3.4,
        alpha: 0,
        duration: 480,
        delay: i * 90,
        onComplete: () => ring.destroy(),
      });
    }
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
      sky: lerpColor(from.sky, to.sky, t),
      soilRaw: lerpColor(from.soilRaw, to.soilRaw, t),
      soilTilled: lerpColor(from.soilTilled, to.soilTilled, t),
      soilWet: lerpColor(from.soilWet, to.soilWet, t),
    };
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
    this.applyWeedTint();
    this.applyGroundTint();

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
        this.cameras.main.setBackgroundColor(GAME_BACKGROUND);
        this.refreshGroundOverlayMix();
        this.refreshAllPlots();
      },
    });
  }

  /**
   * 屏幕中央过场字幕：跨季节弹节气名+农谚（大），跨日弹“第 N 天”（小）。
   * fixedToCamera：跟随相机固定在屏幕中央，不随角色移动；播完自毁。
   */
  private playOverlayBanner(big: string, small: string, isSeason: boolean): void {
    // 连续点「结束今日」会在旧横幅淡出前又跨一天；先停掉并销毁上一条，
    // 否则新旧两组字幕叠在屏幕中央，文字糊在一起。
    this.clearOverlayBanner();
    const cx = this.cameras.main.centerX;
    const cy = this.cameras.main.centerY - 40;
    const title = this.add
      .text(cx, cy, big, {
        fontFamily: 'serif',
        fontSize: isSeason ? '52px' : '30px',
        color: '#fdf6e3',
        fontStyle: 'bold',
        stroke: '#2b2013',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(9000)
      .setAlpha(0);
    const sub = this.add
      .text(cx, cy + (isSeason ? 52 : 34), small, {
        fontFamily: 'serif',
        fontSize: isSeason ? '22px' : '16px',
        color: '#e9dcb8',
        stroke: '#2b2013',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(9000)
      .setAlpha(0);
    this.bannerTitle = title;
    this.bannerSub = sub;
    const hold = isSeason ? 1800 : 900;
    this.tweens.add({
      targets: [title, sub],
      alpha: 1,
      duration: 500,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: [title, sub],
          alpha: 0,
          delay: hold,
          duration: 800,
          ease: 'Sine.easeIn',
          onComplete: () => {
            title.destroy();
            sub.destroy();
            if (this.bannerTitle === title) this.bannerTitle = null;
            if (this.bannerSub === sub) this.bannerSub = null;
          },
        });
      },
    });
  }

  /** 停掉并销毁当前在屏的过场字幕（若有），重播横幅前调用 */
  private clearOverlayBanner(): void {
    if (this.bannerTitle) {
      this.tweens.killTweensOf(this.bannerTitle);
      this.bannerTitle.destroy();
      this.bannerTitle = null;
    }
    if (this.bannerSub) {
      this.tweens.killTweensOf(this.bannerSub);
      this.bannerSub.destroy();
      this.bannerSub = null;
    }
  }

  /**
   * 每日一句小提示：按农场当前状态挑一条最该提醒的事，避免无意义的鸡汤。
   * 优先级：该收获 > 该浇水 > 临近换季 > 中性问候。
   */
  private dailyTip(): string {
    let hasMature = false;
    let hasDryTilled = false;
    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        const plot = farm.plotAt(col, row);
        if (!plot.tilled) continue;
        if (plot.cropId && plot.plantedDay !== null) {
          const crop = CROP_BY_ID.get(plot.cropId);
          if (crop && getStage(crop, plot.plantedDay, plot.wateredDays, time.currentDay) === 'mature') {
            hasMature = true;
          }
        }
        if (!plot.wateredDays.includes(time.currentDay)) hasDryTilled = true;
      }
    }
    if (hasMature) return '有作物成熟了，快去收获吧';
    if (hasDryTilled) return '记得给作物浇水，它们在等你';
    const dayInSeason = ((time.currentDay - 1) % 5) + 1;
    if (dayInSeason >= 5) return '明天就换季了，留意适播节气';
    return '今天也是打理小院的好天气';
  }

  // -------------------------------------------------------------------------
  // 农田屏的大田（2026-11-21）
  // -------------------------------------------------------------------------

  /**
   * 农田屏（世界最北那屏）的大田。
   *
   * 为什么与院子那块地分开画：院子用全局 ORIGIN_X / GRID_ORIGIN_Y 定位，
   * 农田在另一屏、另一套像素原点（FIELD_PIXEL_RECT）。共用一套精灵表，
   * 刷新院子就会把农田格画到院子上去 —— 这是两套坐标最典型的一类错位。
   *
   * 视觉上刻意做得「像大田」而不是「像菜畦」：整片板结地 + 木围栏 + 一块
   * 写清三种谷物的木牌。玩家从北口推门进来，第一眼就该知道这里种什么。
   */
  private createField(): void {
    const soilKey = makeSoilTexture(this);
    const fx = FIELD_PIXEL_RECT.x;
    const fy = FIELD_PIXEL_RECT.y;
    const fw = FIELD_PIXEL_RECT.w;
    const fh = FIELD_PIXEL_RECT.h;

    // 板结地：与院子同一套犁沟节奏（7 + 9k），两块地看起来是同一种土
    const bed = this.add.graphics().setDepth(DEPTH_SOIL - 0.1);
    bed.fillStyle(0x8a6742, 0.62);
    bed.fillRect(fx, fy, fw, fh);
    for (let ly = fy + 7; ly < fy + fh - 2; ly += 9) {
      bed.lineStyle(1, 0x79562f, 0.3);
      bed.lineBetween(fx + 2, ly, fx + fw - 2, ly);
      bed.lineStyle(1, 0xa07c56, 0.22);
      bed.lineBetween(fx + 2, ly + 2, fx + fw - 2, ly + 2);
    }
    bed.fillStyle(0x6b4d2d, 0.16);
    bed.fillRect(fx, fy, fw, 4);
    bed.fillRect(fx, fy + fh - 4, fw, 4);
    bed.fillRect(fx, fy, 4, fh);
    bed.fillRect(fx + fw - 4, fy, 4, fh);

    // 木围栏：四边两道横杆 + 立柱。纯装饰，可走格由 worldMap 的 FIELD_RECT 决定 ——
    // 不把围栏做成碰撞，是因为田块本身要能走上去操作，围栏只负责「这是一片田」
    const fence = this.add.graphics().setDepth(DEPTH_SOIL - 0.6);
    const railY1 = fy - 10;
    const railY2 = fy + fh + 4;
    const railX1 = fx - 10;
    const railX2 = fx + fw + 4;
    fence.fillStyle(0x8a6a44, 1);
    fence.fillRect(railX1, railY1, railX2 - railX1, 5);
    fence.fillRect(railX1, railY2, railX2 - railX1, 5);
    fence.fillRect(railX1, railY1, 5, railY2 - railY1 + 5);
    fence.fillRect(railX2, railY1, 5, railY2 - railY1 + 5);
    fence.fillStyle(0xa9885c, 0.9);
    for (let px = railX1; px <= railX2; px += TILE * 3) {
      fence.fillRect(px, railY1 - 6, 6, railY2 - railY1 + 16);
    }
    fence.fillStyle(0x5f452b, 0.5);
    fence.fillRect(railX1, railY1 + 5, railX2 - railX1, 2);

    // 木牌：进门就看得到「这里种什么」。偏到土路东侧 —— 正中间会被土路和
    // 玩家挡个正着，也会被左侧 UI 面板切掉半边字
    const signX = fx + fw / 2 + 88;
    const signY = fy - 52;
    const sign = this.add.graphics().setDepth(DEPTH_SOIL - 0.4);
    sign.fillStyle(0x5f452b, 1);
    sign.fillRect(signX - 3, signY + 8, 6, 30);
    sign.fillStyle(0x8a6a44, 1);
    sign.fillRect(signX - 82, signY - 12, 164, 26);
    sign.fillStyle(0xd8c49a, 1);
    sign.fillRect(signX - 78, signY - 8, 156, 18);
    addText(this, signX, signY - 2, '农田 · 玉米 小麦 高粱', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#4a3521',
      fontStyle: 'bold',
    })
      .setOrigin(0.5)
      .setDepth(DEPTH_SOIL - 0.3);

    // 已锄地垄沟与外沿（与院子同一套画法，见 rebuildTilledEdges 的注释）
    this.fieldEdges = this.add.graphics().setDepth(DEPTH_SOIL_EDGE);

    // 从北口到田边的土路：门在南下三步就是田，没有路会像「从门口跳进土里」
    const path = this.add.graphics().setDepth(DEPTH_SOIL - 0.7);
    path.fillStyle(0xa78a5f, 0.55);
    path.fillRect(18 * TILE + 3, 140 * TILE, TILE - 6, (FIELD_PLOT_TILE.y - 140) * TILE + 8);
    path.fillStyle(0x8d7146, 0.35);
    path.fillRect(18 * TILE + 6, 140 * TILE, 4, (FIELD_PLOT_TILE.y - 140) * TILE);
    path.fillRect(18 * TILE + 20, 140 * TILE, 4, (FIELD_PLOT_TILE.y - 140) * TILE);

    // 田东侧的稻草人与两捆干草：一眼看出「这是收谷物的田」，也让空着的东侧不荒。
    // 2026-11-22 起换 AI 插画；缺图（单文件版加载失败）回退原程序化色块。
    const decor = this.add.graphics().setDepth(DEPTH_SCENERY);
    const sx = fx + fw + 64;
    const sy = fy + 52;
    const scareBottom = sy + 46;
    if (!this.placeProp(PROP_SCARECROW, sx, scareBottom, 53, 66, 0.5, 1)) {
      decor.fillStyle(0x6b4f31, 1);
      decor.fillRect(sx - 2, sy - 18, 5, 58);
      decor.fillRect(sx - 22, sy + 4, 45, 4);
      decor.fillStyle(0x8e6f45, 1);
      decor.fillRect(sx - 13, sy + 8, 27, 30);
      decor.fillStyle(0xc7a768, 0.95);
      decor.fillRect(sx - 15, sy + 12, 31, 4);
      decor.fillRect(sx - 15, sy + 24, 31, 4);
      decor.fillStyle(0xd9c287, 1);
      decor.fillRect(sx - 16, sy - 18, 33, 6);
      decor.fillRect(sx - 9, sy - 26, 19, 8);
    }
    for (const [hx, hy] of [
      [sx + 34, sy + 34],
      [sx + 42, sy + 12],
    ] as Array<[number, number]>) {
      if (!this.placeProp(PROP_HAYBALE, hx + 13, hy + 20, 30, 23, 0.5, 1)) {
        decor.fillStyle(0xc9a75b, 1);
        decor.fillRect(hx, hy, 26, 20);
        decor.fillStyle(0xb28f45, 0.9);
        decor.fillRect(hx, hy + 6, 26, 2);
        decor.fillRect(hx, hy + 13, 26, 2);
        decor.lineStyle(1, 0x8a6c33, 0.8);
        decor.strokeRect(hx, hy, 26, 20);
      }
    }

    for (let row = 0; row < farm.fieldHeight; row += 1) {
      this.fieldSoilRects[row] = [];
      this.fieldGrains[row] = [];
      this.fieldCrops[row] = [];

      for (let col = 0; col < farm.fieldWidth; col += 1) {
        const x = this.fieldCellX(col);
        const y = this.fieldCellY(row);

        const soil = this.add.rectangle(x, y, TILE, TILE, 0xffffff);
        soil.setDepth(DEPTH_SOIL);
        soil.setVisible(false);

        const hit = this.add.rectangle(x, y, TILE - 2, TILE - 2, 0xffffff, 0.001);
        hit.setDepth(DEPTH_CURSOR - 1);
        hit.setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => this.showFieldCellHint(col, row));
        hit.on('pointerout', () => this.hideCellHint());
        hit.on('pointerdown', () => this.onFieldCellClicked(col, row));

        const grain = this.add.image(x, y, soilKey);
        grain.setDepth(DEPTH_GRAIN);
        grain.setVisible(false);
        grain.setFlipX(((col + row) & 1) === 1);
        grain.setFlipY(((col + 145) & 1) === 1);

        const crop = this.add.image(x, y, this.cropKeys.C01.seed);
        crop.setDepth(DEPTH_CROP);
        crop.setVisible(false);
        this.applyCropDisplay(crop);

        this.fieldSoilRects[row][col] = soil;
        this.fieldGrains[row][col] = grain;
        this.fieldCrops[row][col] = crop;
      }
    }

    this.refreshAllFieldPlots();

    // 两扇通农田的院门各嵌进一段矮树篱（院子北口 / 农田北口），门才像门
    this.drawNorthHedge(18, 0);
    this.drawNorthHedge(18, 140);
  }

  private fieldCellX(col: number): number {
    return FIELD_PIXEL_RECT.x + col * TILE + TILE / 2;
  }

  private fieldCellY(row: number): number {
    return FIELD_PIXEL_RECT.y + row * TILE + TILE / 2;
  }

  /** 农田格的世界格坐标（给距离判定用） */
  private fieldWorldCell(col: number, row: number): { x: number; y: number } {
    return { x: FIELD_PLOT_TILE.x + col, y: FIELD_PLOT_TILE.y + row };
  }

  private refreshFieldPlot(col: number, row: number, rebuild: boolean = true): void {
    const plot = farm.fieldPlotAt(col, row);
    const soil = this.fieldSoilRects[row][col];
    const colors = this.mixedColors();

    if (!plot.tilled) {
      soil.setVisible(false);
      this.fieldGrains[row][col].setVisible(false);
    } else {
      soil.setVisible(true);
      soil.setAlpha(1);
      soil.setFillStyle(plot.wateredDays.includes(time.currentDay) ? colors.soilWet : colors.soilTilled);
      this.fieldGrains[row][col].setVisible(true);
    }

    this.renderFieldCrop(col, row);
    if (rebuild) this.rebuildFieldEdges();
  }

  /** 仅供调试探针：院子菜畦在探针直接改数据后重铺精灵 */
  debugRefreshPlots(): void {
    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        this.refreshPlot(col, row, false);
      }
    }
  }

  /**
   * 植株精灵的显示规格（2026-11-21 换成 96px 插画后统一）。
   *
   * 96px 素材如果按原生大小画，会占掉 3 个格子；按 48px 显示既保住线条清晰度，
   * 又只越出格子半格。底部对齐格子下边：originY 由显示高度反推，
   * 幼苗矮、玉米高都站在同一块土上，不靠美工在画布里预留空白。
   * 纹理缺失时回退到 32px 程序化图，按原尺寸显示，不做放大。
   */
  private applyCropDisplay(sprite: Phaser.GameObjects.Image): void {
    const isArt = sprite.width >= CROP_ART_PX;
    const size = isArt ? CROP_DISPLAY : TILE;
    if (sprite.height !== size || sprite.width !== size) sprite.setDisplaySize(size, size);
    sprite.setOrigin(0.5, 1 - (TILE / 2) / sprite.displayHeight);
    sprite.setData('baseScaleX', sprite.scaleX);
    sprite.setData('baseScaleY', sprite.scaleY);
  }

  private refreshAllFieldPlots(): void {
    for (let row = 0; row < farm.fieldHeight; row += 1) {
      for (let col = 0; col < farm.fieldWidth; col += 1) {
        this.refreshFieldPlot(col, row, false);
      }
    }
    this.rebuildFieldEdges();
  }

  /** 仅供调试探针：外部直接改农田数据（e2e 播种/推进）后，把农田精灵重铺一遍 */
  debugRefreshFieldPlots(): void {
    this.refreshAllFieldPlots();
  }

  /**
   * 北侧矮树篱（2026-11-21）：中间给院门留一个缺口，两侧各一段。
   * 纯装饰，不参与碰撞 —— 可走格仍由 worldMap 的矩形决定。
   * 孤零零立在草地上的一扇门读不出「这是院墙上的门」，两侧一段灌木就够了。
   */
  private drawNorthHedge(gateTileX: number, row: number): void {
    const g = this.add.graphics().setDepth(DEPTH_SCENERY);
    const y = row * TILE;
    const gapL = (gateTileX - 0.9) * TILE;
    const gapR = (gateTileX + 1.9) * TILE;
    for (const [x1, x2] of [
      [(gateTileX - 9) * TILE, gapL],
      [gapR, (gateTileX + 9) * TILE],
    ] as Array<[number, number]>) {
      g.fillStyle(0x36502c, 1);
      g.fillRect(x1, y + 8, x2 - x1, 22);
      g.fillStyle(0x4a6a39, 1);
      g.fillRect(x1, y + 4, x2 - x1, 9);
      for (let x = x1 + 3; x < x2 - 6; x += 13) {
        g.fillStyle(0x587a42, 0.85);
        g.fillRect(x, y + 4 + ((x / 13) % 2) * 2, 8, 4);
        g.fillStyle(0x2b4022, 0.6);
        g.fillRect(x + 2, y + 24, 8, 3);
      }
      g.fillStyle(0x22331b, 0.55);
      g.fillRect(x1, y + 27, x2 - x1, 4);
    }
  }

  private renderFieldCrop(col: number, row: number): void {
    const plot = farm.fieldPlotAt(col, row);
    const sprite = this.fieldCrops[row][col];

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
    sprite.setVisible(true);
    sprite.setTexture(this.cropKeys[plot.cropId][stage]);
    this.applyCropDisplay(sprite);
    sprite.setPosition(this.fieldCellX(col), this.fieldCellY(row));
    sprite.setAlpha(stage === 'wilted' ? 0.8 : 1);

    if (stage === 'mature') {
      if (!sprite.getData('breatheOn')) {
        sprite.setData('breatheOn', true);
        const bx = sprite.scaleX;
        const by = sprite.scaleY;
        this.tweens.add({
          targets: sprite,
          scaleX: bx * 1.07,
          scaleY: by * 1.1,
          yoyo: true,
          repeat: -1,
          duration: 850,
          ease: 'Sine.easeInOut',
        });
      }
    } else if (sprite.getData('breatheOn')) {
      sprite.setData('breatheOn', false);
      this.tweens.killTweensOf(sprite);
      sprite.setScale(sprite.getData('baseScaleX') ?? 1, sprite.getData('baseScaleY') ?? 1);
    }
  }

  /** 农田的垄沟与外沿：与院子同一套几何，只是原点换成 FIELD_PIXEL_RECT */
  private rebuildFieldEdges(): void {
    const g = this.fieldEdges;
    if (!g) return;
    g.clear();

    const cols = farm.fieldWidth;
    const rows = farm.fieldHeight;
    const tilled = (c: number, r: number): boolean =>
      c >= 0 && r >= 0 && c < cols && r < rows && farm.fieldPlotAt(c, r).tilled;

    for (let r = 0; r < rows; r += 1) {
      let c = 0;
      while (c < cols) {
        if (!tilled(c, r)) {
          c += 1;
          continue;
        }
        let end = c;
        while (end + 1 < cols && tilled(end + 1, r)) end += 1;

        const x0 = FIELD_PIXEL_RECT.x + c * TILE + 1;
        const x1 = FIELD_PIXEL_RECT.x + (end + 1) * TILE - 1;
        const rowTop = FIELD_PIXEL_RECT.y + r * TILE;
        const rowBottom = rowTop + TILE;
        let ly = FIELD_PIXEL_RECT.y + 7;
        while (ly < rowTop) ly += 9;
        for (; ly < rowBottom; ly += 9) {
          g.lineStyle(3, 0x64462a, 0.34);
          g.lineBetween(x0, ly, x1, ly);
          g.lineStyle(1, 0xc2a172, 0.22);
          g.lineBetween(x0, ly + 2, x1, ly + 2);
        }
        c = end + 1;
      }
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!tilled(c, r)) continue;
        let seed = ((c * 73856093) ^ (r * 19349663) ^ 20261121) >>> 0;
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) % 4294967296;
          return seed / 4294967296;
        };
        const x0 = FIELD_PIXEL_RECT.x + c * TILE;
        const y0 = FIELD_PIXEL_RECT.y + r * TILE;
        for (let i = 0; i < 4; i += 1) {
          const w = 3 + Math.floor(rnd() * 3);
          const h = 2 + Math.floor(rnd() * 2);
          const dx = 1 + Math.floor(rnd() * (TILE - w - 2));
          const dy = 1 + Math.floor(rnd() * (TILE - h - 2));
          g.fillStyle(rnd() > 0.5 ? 0xb08a5f : 0x77583a, 0.3);
          g.fillRect(x0 + dx, y0 + dy, w, h);
        }
      }
    }

    g.fillStyle(0x5a4326, 0.18);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!tilled(c, r)) continue;
        const x0 = FIELD_PIXEL_RECT.x + c * TILE;
        const y0 = FIELD_PIXEL_RECT.y + r * TILE;
        if (!tilled(c - 1, r)) g.fillRect(x0, y0, 3, TILE);
        if (!tilled(c + 1, r)) g.fillRect(x0 + TILE - 3, y0, 3, TILE);
        if (!tilled(c, r - 1)) g.fillRect(x0, y0, TILE, 3);
        if (!tilled(c, r + 1)) g.fillRect(x0, y0 + TILE - 3, TILE, 3);
      }
    }
  }

  /** 农田格的悬停提示（无杂物，纯农活） */
  private showFieldCellHint(col: number, row: number): void {
    if (!this.inputGateOpen || !this.isWithinReachField(col, row)) {
      this.hideCellHint();
      return;
    }
    // 按住拖动时把连续浇水目标格跟到当前悬停格（大田）
    if (this.holdByPointer) {
      this.holdCol = col;
      this.holdRow = row;
      this.holdIsField = true;
    }
    const text = this.describeFieldCell(col, row);
    if (!text) {
      this.hideCellHint();
      return;
    }
    this.hoverLabel.setText(text);
    this.hoverLabel.setPosition(this.fieldCellX(col), this.fieldCellY(row) - TILE / 2 - 6);
    this.hoverLabel.setVisible(true);
  }

  private describeFieldCell(col: number, row: number): string | null {
    const lifecycle = farm.fieldLifecycleAt(col, row);
    const plot = farm.fieldPlotAt(col, row);

    if (lifecycle === 'wild') return this.tool === 'hoe' ? '开垦这块田' : '需要锄头';
    if (lifecycle === 'tilled') {
      const seedId = hotbar.selectedSeedItemId;
      if (!seedId) return '先在背包选谷物种子';
      const crop = CROP_BY_ID.get(ITEM_BY_ID.get(seedId)?.cropId ?? '');
      if (crop && !crop.fieldCrop) return `${crop.name}是蔬菜，院子菜畦里种`;
      return `播种 ${ITEM_BY_ID.get(seedId)?.name ?? '种子'}`;
    }
    if (lifecycle === 'growing') {
      const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
      const name = crop?.name ?? '作物';
      if (hotbar.selectedFertilizerItemId) {
        return plot.fertilized ? `${name} 已施过肥` : `给 ${name} 施肥`;
      }
      if (plot.wateredDays.includes(time.currentDay)) return `${name} 今天已浇过`;
      return this.tool === 'can' ? `给 ${name} 浇水` : '需要水壶';
    }
    if (lifecycle === 'harvestable') return this.tool === 'basket' ? '收获' : '需要篮子';
    if (lifecycle === 'wilted') return this.tool === 'sickle' ? '割除枯株' : '需要镰刀';
    return null;
  }

  private isWithinReachField(col: number, row: number): boolean {
    const w = this.fieldWorldCell(col, row);
    return Math.abs(w.x - this.tx) <= 1 && Math.abs(w.y - this.ty) <= 1;
  }

  private onFieldCellClicked(col: number, row: number): void {
    this.hideCellHint();
    if (!this.isWithinReachField(col, row)) {
      bus.emit('ui:message', { text: '太远了，走到田边再操作', kind: 'warn' });
      return;
    }
    this.markHoldPointer(col, row, true);
    this.deferAction(() => this.act(col, row, true));
  }

  private fieldCellUnderPlayer(): { col: number; row: number } | null {    const col = this.tx - FIELD_PLOT_TILE.x;
    const row = this.ty - FIELD_PLOT_TILE.y;
    return farm.isInsideField(col, row) ? { col, row } : null;
  }

  private fieldCellFacing(): { col: number; row: number } | null {
    const dx = this.facing === 'left' ? -1 : this.facing === 'right' ? 1 : 0;
    const dy = this.facing === 'up' ? -1 : this.facing === 'down' ? 1 : 0;
    const col = this.tx + dx - FIELD_PLOT_TILE.x;
    const row = this.ty + dy - FIELD_PLOT_TILE.y;
    return farm.isInsideField(col, row) ? { col, row } : null;
  }

  private refreshPlot(col: number, row: number, rebuild: boolean = true): void {
    const plot = farm.plotAt(col, row);
    const soil = this.soilRects[row][col];
    const colors = this.mixedColors();

    if (!plot.tilled) {
      // 未锄：格子隐藏，露出 createGrid 铺的那一整片淡土色板结地
      soil.setVisible(false);
      this.soilGrains[row][col].setVisible(false);
    } else {
      soil.setVisible(true);
      soil.setAlpha(1);
      if (plot.wateredDays.includes(time.currentDay)) {
        soil.setFillStyle(colors.soilWet);
      } else {
        soil.setFillStyle(colors.soilTilled);
      }
      // 颗粒只在已锄地显示 —— 翻过的土才该有颗粒感
      this.soilGrains[row][col].setVisible(true);
    }

    this.renderCrop(col, row);
    // 单格变化也会改变「哪些格是连着的」：整片的垄沟与外沿要跟着重画。
    // 批量刷新走 refreshAllPlots 的 false，避免 260 格各重建一次。
    if (rebuild) this.rebuildTilledEdges();
  }

  /**
   * 第 18 项：地块操作被状态机拒绝时，除统一 denied 合成音（SfxScene 订阅）外，
   * 给被点那一格的土块 / 作物一个小幅左右轻震，作为视觉反馈。
   *
   * 未锄的野地没有可见视图，直接跳过 —— 拒绝音已给出反馈，不凭空画一个抖动框。
   * 这里只做画面表现，不动埋点计数，避免放大误操作率指标。
   */
  private shakeRejectedPlot(p: { x: number; y: number; field?: boolean }): void {
    const col = p.x;
    const row = p.y;
    const soil = p.field ? this.fieldSoilRects[row]?.[col] : this.soilRects[row]?.[col];
    const crop = p.field ? this.fieldCrops[row]?.[col] : this.cropSprites[row]?.[col];
    const targets = [soil, crop].filter(
      (o): o is Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image => Boolean(o) && o.visible,
    );
    if (targets.length === 0) return;
    const baseX = p.field ? this.fieldCellX(col) : this.cellX(col);
    for (const obj of targets) {
      this.tweens.killTweensOf(obj);
      obj.setX(baseX);
      this.tweens.add({
        targets: obj,
        x: baseX - 3,
        duration: 55,
        yoyo: true,
        repeat: 1,
        ease: 'Sine.easeInOut',
        onComplete: () => obj.setX(baseX),
      });
    }
  }

  private refreshAllPlots(): void {
    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        this.refreshPlot(col, row, false);
      }
    }
    this.rebuildTilledEdges();
    // 农田屏那块田也在同一批刷新里 —— 推进一天后作物长大，两处都要重画
    this.refreshAllFieldPlots();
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
    this.applyCropDisplay(sprite);
    sprite.setPosition(this.cellX(col), this.cellY(row));
    sprite.setAlpha(stage === 'wilted' ? 0.8 : 1);

    // 成熟呼吸：成熟作物轻微上下缩放脉动，提示「可以收了」；
    // 离开成熟阶段立即停掉并复位，避免作物被永久放大。
    // 2026-11-21：植株插画换成 96px 素材、按 48px 显示（scale≠1），
    // 脉动必须按当前基准缩放乘算，不能写死 1.07 —— 否则第一帧会突然放大一倍。
    if (stage === 'mature') {
      if (!sprite.getData('breatheOn')) {
        sprite.setData('breatheOn', true);
        const bx = sprite.scaleX;
        const by = sprite.scaleY;
        this.tweens.add({
          targets: sprite,
          scaleX: bx * 1.07,
          scaleY: by * 1.1,
          yoyo: true,
          repeat: -1,
          duration: 850,
          ease: 'Sine.easeInOut',
        });
      }
    } else if (sprite.getData('breatheOn')) {
      sprite.setData('breatheOn', false);
      this.tweens.killTweensOf(sprite);
      sprite.setScale(sprite.getData('baseScaleX') ?? 1, sprite.getData('baseScaleY') ?? 1);
    }
  }

  // -------------------------------------------------------------------------
  // 门户：门与区域出口（2026-11-20）
  //
  // 这一节只负责「长什么样」与「动起来」。几何（门洞在哪一格、门槛线在哪、
  // 出口横跨多宽）全部来自 data/portals.ts —— 一处定义，画与判定共用，
  // 免得再出现「门垫和门差半格」这种只能靠眼睛发现的问题。
  // -------------------------------------------------------------------------

  /** 建所有门与出口的门框门扇。必须在各区地面/墙体都画完之后调用 */
  private createPortalArt(): void {
    for (const spec of DOOR_PORTALS) this.createDoorArt(spec);
    for (const spec of EXIT_PORTALS) this.createExitGate(spec);
  }

  /**
   * 一扇门：门洞 + 门框 + 门槛石 + 两扇门（或两幅门帘）。
   *
   * 坐标原点放在 (门洞中心, 门槛线)，于是门洞就是 x ∈ [-w/2, w/2]、
   * y ∈ [-h, 0]，往上为负 —— 所有门共用一个坐标系，改尺寸只改数据。
   */
  private createDoorArt(spec: DoorPortalSpec): void {
    const halfW = spec.w / 2;
    const root = this.add.container(spec.cx, spec.sill).setDepth(DEPTH_DOOR);

    // ① 门洞里透出来的那一层：屋里看是暗的，从屋里往外看是天光
    const back = this.add.graphics();
    if (spec.tone === 'daylight') {
      back.fillStyle(0xe2d2ae, 1);
      back.fillRect(-halfW, -spec.h, spec.w, spec.h);
      back.fillStyle(0xf3e8ce, 0.9);
      back.fillRect(-halfW, -spec.h, spec.w, Math.max(4, spec.h * 0.28));
      back.fillStyle(0xb8a37e, 0.45);
      back.fillRect(-halfW, -spec.h * 0.32, spec.w, spec.h * 0.32);
    } else {
      back.fillStyle(0x2a2019, 1);
      back.fillRect(-halfW, -spec.h, spec.w, spec.h);
      // 上半段更暗（屋里的纵深），下半段留一点暖光：门里地上那点光
      // 是「里面是个能进去的屋子」的唯一线索 —— 纯黑会读成墙上开了个洞
      back.fillStyle(0x140e0a, 0.8);
      back.fillRect(-halfW + 1, -spec.h + 1, spec.w - 2, spec.h * 0.52);
      back.fillStyle(0x3a2a1d, 0.55);
      back.fillRect(-halfW, -spec.h * 0.34, spec.w, spec.h * 0.34);
      back.fillStyle(0x6b4f37, 0.4);
      back.fillRect(-halfW, -6, spec.w, 6);
    }
    root.add(back);

    // ② 门框：两根立柱 + 一道楣（比门洞宽出一圈，门才有「框」）。
    // 矿洞是岩壁缺口：立柱与楣用灰岩而不是木头，也没有门扇。
    const cave = spec.art === 'cave';
    const postW = 6;
    const lintelW = spec.w + (postW + 5) * 2;
    const frameArt = cave ? PROP_FRAME_CAVE : PROP_FRAME_WOOD;
    if (this.textures.exists(frameArt.key)) {
      // 位图门框：柱+楣整图，中间镂空透出背后纵深/天光层；底边对齐门槛线
      root.add(this.add.image(0, 0, frameArt.key).setOrigin(0.5, 1).setDisplaySize(lintelW, spec.h + 13));
    } else {
      const frame = this.add.graphics();
      frame.fillStyle(cave ? 0x5a6058 : 0x4a3527, 1);
      frame.fillRect(-halfW - postW, -spec.h - 6, postW, spec.h + 6);
      frame.fillRect(halfW, -spec.h - 6, postW, spec.h + 6);
      frame.fillStyle(cave ? 0x454a44 : 0x3d2b1f, 0.9);
      frame.fillRect(-halfW - postW, -spec.h - 6, postW, 3);
      frame.fillRect(halfW, -spec.h - 6, postW, 3);
      // 立柱受光面（左柱右缘、右柱左缘）
      frame.fillStyle(cave ? 0x78817a : 0x6a4e35, 0.9);
      frame.fillRect(-halfW - postW + postW - 2, -spec.h - 4, 2, spec.h + 2);
      frame.fillRect(halfW, -spec.h - 4, 2, spec.h + 2);
      // 楣
      frame.fillStyle(cave ? 0x50564e : 0x503926, 1);
      frame.fillRect(-lintelW / 2, -spec.h - 13, lintelW, 9);
      frame.fillStyle(cave ? 0x6e7681 : 0x71543a, 1);
      frame.fillRect(-lintelW / 2, -spec.h - 13, lintelW, 3);
      frame.fillStyle(cave ? 0x33372f : 0x2b1d14, 0.5);
      frame.fillRect(-lintelW / 2, -spec.h - 4, lintelW, 2);
      root.add(frame);
    }

    // ③ 门槛石：门里门外的分界，也是玩家「踏进来」的那条线
    const step = this.add.graphics();
    step.fillStyle(0x8d8377, 1);
    step.fillRect(-halfW - 7, 0, spec.w + 14, 7);
    step.fillStyle(0xb5aa98, 0.95);
    step.fillRect(-halfW - 7, 0, spec.w + 14, 2);
    step.fillStyle(0x1d160f, 0.2);
    step.fillRect(-halfW - 7, 7, spec.w + 14, 3);
    root.add(step);

    // ④ 门前天光（只有往外看才亮）：门开时从门槛铺出去一小片
    const light = this.add.graphics();
    if (spec.tone === 'daylight') {
      light.fillStyle(0xffe8b4, 0.45);
      light.fillPoints(
        [
          new Phaser.Geom.Point(-halfW + 2, 8),
          new Phaser.Geom.Point(halfW - 2, 8),
          new Phaser.Geom.Point(halfW + 9, 26),
          new Phaser.Geom.Point(-halfW - 9, 26),
        ],
        true,
      );
    }
    light.setAlpha(0);
    root.add(light);

    // ⑤ 两扇门 / 两幅门帘：各绕自己的门轴（外侧立柱）收合
    const leaves: Phaser.GameObjects.Container[] = [];
    const leafW = halfW;
    const leafH = spec.h;
    const makeLeaf = (hingeX: number, dir: 1 | -1): void => {
      const c = this.add.container(hingeX, 0).setScale(dir, 1);
      const leafArt = spec.art === 'leaf' ? PROP_DOOR_LEAF : PROP_DOOR_CURTAIN;
      if (this.textures.exists(leafArt.key)) {
        // 位图门扇：门轴在左、底边对齐门槛线，开门绕轴的 scaleX tween 对 image 照常生效
        c.add(this.add.image(0, 0, leafArt.key).setOrigin(0, 1).setDisplaySize(leafW, leafH));
      } else {
        const g = this.add.graphics();
        if (spec.art === 'leaf') {
          g.fillStyle(0x5d3f28, 1);
          g.fillRect(0, -leafH, leafW, leafH);
          g.fillStyle(0x7c5839, 1);
          g.fillRect(1, -leafH + 1, leafW - 2, leafH - 2);
          g.fillStyle(0x8d6743, 1);
          g.fillRect(1, -leafH + 1, leafW - 2, 2);
          // 竖木纹
          g.fillStyle(0x6a4a30, 0.85);
          for (let i = 1; i <= 3; i += 1) g.fillRect((leafW / 4) * i, -leafH + 4, 1, leafH - 8);
          // 两道横枋
          g.fillStyle(0x4d3423, 0.85);
          g.fillRect(1, -leafH * 0.66, leafW - 2, 3);
          g.fillRect(1, -leafH * 0.28, leafW - 2, 3);
          // 门缝阴影
          g.fillStyle(0x2e1f14, 0.5);
          g.fillRect(0, -leafH + 1, 2, leafH - 2);
          // 铜门环（贴着中缝）
          g.fillStyle(0xc9a45c, 1);
          g.fillCircle(leafW - 4, -leafH * 0.46, 2);
          g.fillStyle(0x8c6f36, 1);
          g.fillCircle(leafW - 4, -leafH * 0.46, 1);
        } else {
          // 布帘：靛蓝土布，上端一道木杆，下摆两块垂布 —— 读到「挂在门上的帘子」，
          // 而不是一块蓝牌子。村屋门洞里站着邻居，帘子不能太抢眼，所以整体压暗、
          // 只在褶线和受光边提两笔（2026-11-20 第一版太亮太大，像贴了块广告牌）。
          const cloth = 0x3e4650;
          g.fillStyle(cloth, 1);
          g.fillRect(0, -leafH, leafW, leafH - 4);
          // 受光侧（外侧）亮一点，靠门轴那侧压暗 —— 布有厚度
          g.fillStyle(0x59636f, 0.9);
          g.fillRect(leafW - 2, -leafH + 2, 1, leafH - 8);
          g.fillStyle(0x2a3138, 0.75);
          g.fillRect(0, -leafH + 2, 2, leafH - 8);
          // 两道垂直的褶
          g.fillStyle(0x333a43, 0.7);
          g.fillRect(leafW / 2, -leafH + 3, 1, leafH - 9);
          // 顶部木杆（帘子挂在杆上）
          g.fillStyle(0x6a4e35, 1);
          g.fillRect(-1, -leafH, leafW + 1, 3);
          g.fillStyle(0x8a6a49, 0.8);
          g.fillRect(-1, -leafH, leafW + 1, 1);
          // 暖光落在布面上沿（整个画面的光都是暖的，布不该是纯冷色）
          g.fillStyle(0x8a7256, 0.28);
          g.fillRect(0, -leafH + 3, leafW, 5);
          // 扎染点：只留两粒，小到远看是布的纹理
          g.fillStyle(0xe9e2d0, 0.5);
          g.fillCircle(leafW / 2, -leafH * 0.62, 1);
          g.fillCircle(leafW / 2, -leafH * 0.36, 1);
          // 下摆：两块长短错开的垂布，帘子才有垂感
          g.fillStyle(cloth, 1);
          g.fillRect(0, -6, leafW * 0.55, 4);
          g.fillRect(leafW * 0.5, -8, leafW * 0.5, 6);
          g.fillStyle(0x2a3138, 0.6);
          g.fillRect(0, -2, leafW, 2);
        }
        c.add(g);
      }
      leaves.push(c);
      root.add(c);
    };
    // 矿洞是岩壁缺口，没有门扇：leaves 留空，开门只亮纵深/天光（openDoor 循环空数组即可）
    if (!cave) {
      makeLeaf(-halfW, 1);
      makeLeaf(halfW, -1);
    }

    // ⑥ 门楣匾额（仅露天、路外人认不出的门挂）：复用出口匾额的量宽 + 匾框画法，
    // 挂在门楣上方，让「这扇门通向哪」一眼可见；屋内/帘门/洞口不挂，避免界面噪声。
    if (spec.label) {
      this.signLabels.push(spec.label);
      const label = addText(this, spec.cx, spec.sill, spec.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#f4e6c8',
        stroke: '#1a120b',
        strokeThickness: 2,
      })
        .setOrigin(0.5, 0.5)
        .setDepth(DEPTH_DOOR + 1);

      const plaqueW = Math.round(label.width) + 16;
      const plaqueH = Math.round(label.height) + 8;
      // 楣顶在 -h-13，匾退到楣上方两像素，不相叠
      const plaqueTop = -spec.h - 13 - plaqueH - 2;
      const plaque = this.add.graphics();
      plaque.fillStyle(0x6b4a2c, 1);
      plaque.fillRect(-plaqueW / 2 - 1, plaqueTop - 1, plaqueW + 2, plaqueH + 2); // 匾框
      plaque.fillStyle(0x2a1d13, 1);
      plaque.fillRect(-plaqueW / 2, plaqueTop, plaqueW, plaqueH);
      plaque.fillStyle(0x8a6a49, 0.9);
      plaque.fillRect(-plaqueW / 2, plaqueTop, plaqueW, 1);
      plaque.fillStyle(0x8a6a49, 0.45);
      plaque.fillRect(-plaqueW / 2, plaqueTop + plaqueH - 1, plaqueW, 1);
      root.add(plaque);
      label.setY(spec.sill + plaqueTop + plaqueH / 2);
    }

    this.doorViews.push({ spec, leaves, light, open: false, openedAt: 0 });
  }

  /**
   * 一个区域出口：土路 + 门框 + 匾额文字 + 一道朝外的箭头。
   *
   * 出口不是「门」（这里没有门扇可推），所以用**门框**把它从「路边」区分出来：
   * 两根柱子夹着一条路，柱顶一道枋，人从框里走出去 —— 走到框外那一步才切图。
   * 这是「从院子走到村子」「从村子走到河边」该有的样子，也是把原来那个
   * 「地上一圈呼吸光」的踩点提示换掉的原因：光圈说的是「点这里」，
   * 门框说的是「从这里走」。
   */
  private createExitGate(spec: ExitPortalSpec): void {
    this.signLabels.push(spec.label);
    const cx = (spec.x1 + spec.x2) / 2;
    // 门框往区内长：从上边界出去 → 往 +y（下）长；从下边界出去 → 往 -y（上）长
    const inward = spec.dir === 'down' ? -1 : 1;
    const root = this.add.container(cx, spec.edgeY).setDepth(DEPTH_GATE);

    // ① 土路：从触发格一路铺到边界，先让「这条路通向哪里」被看见
    const atY = (spec.door.at.y + 0.5) * TILE - spec.edgeY;
    const path = this.add.graphics();
    const y0 = Math.min(0, atY);
    const hgt = Math.abs(atY);
    path.fillStyle(0xb89c6c, 0.42);
    path.fillRect(-TILE * 1.15, y0, TILE * 2.3, hgt);
    path.fillStyle(0xc9ad7e, 0.36);
    path.fillRect(-TILE * 0.55, y0, TILE * 1.1, hgt);
    // 路缘碎石：位置按出口 id 定种子，保证每次重开都一样
    let seed = 0;
    for (let i = 0; i < spec.id.length; i += 1) seed = (seed * 31 + spec.id.charCodeAt(i)) % 9973;
    for (let i = 0; i < 7; i += 1) {
      const t = ((seed * (i + 3)) % 100) / 100;
      const side = i % 2 === 0 ? -1 : 1;
      path.fillStyle(0x9a8262, 0.5);
      path.fillRect(side * TILE * 1.2 + (i % 3) * 2, y0 + t * hgt, 4, 3);
    }
    // 边界那道「门口的踏石」：把「走到头了」做成看得见的一格
    path.fillStyle(0x9a8262, 0.85);
    path.fillRect(-TILE * 0.9, inward > 0 ? 0 : -8, 13, 8);
    path.fillRect(TILE * 0.3, inward > 0 ? 0 : -8, 13, 8);
    root.add(path);

    /**
     * ② 门框：两根柱子 + 一道枋，整座框**全部扎在区内**，不越界。
     *
     * 枋贴着边界（up 出口在边界下方 0..9，down 出口在边界上方 -9..0），
     * 两根柱子从枋往区里长 34px。早先把枋放在区内 34px 处、柱子一直顶到边界，
     * 结果站在区内朝出口看时，柱子上半截正好被画框切掉，像两根断掉的木棍。
     */
    const postH = 34;
    const postW = 7;
    const postX = TILE * 0.95; // 两柱相距约两格（64px），路正好从中间过
    // 屏幕坐标里「柱子往下长、枋在柱顶」是固定的读法，所以两种朝向只改**枋离界多远**：
    // up 出口的区顶被相机压在画框顶边，枋贴界会被切片 → 枋在区内 22px；
    // down 出口贴着画框底，边界那条暗带会吞掉贴界的枋 → 枋再往里退到 52px，柱脚正好落在界内 9px。
    const beamTop = inward > 0 ? 22 : -52;
    const postTop = beamTop + 9; // 柱子上端顶着枋

    // 柱+枋：程序化绘制（AI 牌坊位图柱距与门宽不匹配、柱身被匾额压住，观感不如色块，暂回退）。
    // 匾框另起在同一 graphics 上，挂在枋下。
    const gate = this.add.graphics();
    gate.fillStyle(0x4e3826, 1);
    gate.fillRect(-postX - postW / 2, postTop, postW, postH);
    gate.fillRect(postX - postW / 2, postTop, postW, postH);
    gate.fillStyle(0x6a4e35, 1);
    gate.fillRect(-postX - postW / 2, postTop, 2, postH);
    gate.fillRect(postX - postW / 2, postTop, 2, postH);
    // 柱脚的暗影，柱子才像扎在地上（两种朝向的柱脚都在下端）
    gate.fillStyle(0x2a1c12, 0.35);
    gate.fillRect(-postX - postW, postTop + postH - 1, postW * 2, 2);
    gate.fillRect(postX - postW, postTop + postH - 1, postW * 2, 2);
    // 枋
    gate.fillStyle(0x3f2c1e, 1);
    gate.fillRect(-postX - 12, beamTop, postX * 2 + 24, 9);
    gate.fillStyle(0x6b4f37, 1);
    gate.fillRect(-postX - 12, beamTop, postX * 2 + 24, 3);
    root.add(gate);

    // ③ 朝外的箭头：两道短线拼成「V」，呼吸 —— 只说方向，不喊「请点击」。
    // 放在门框之外那一截土路上（up 出口的框占 22~65，箭头就退到 ~2.6 格处）。
    const chevron = this.add.graphics();
    const tipY = inward > 0 ? 84 : -70;
    const armY = inward > 0 ? 96 : -82;
    chevron.lineStyle(2, 0xffd766, 0.5);
    chevron.lineBetween(-7, armY, 0, tipY);
    chevron.lineBetween(0, tipY, 7, armY);
    root.add(chevron);
    this.tweens.add({
      targets: chevron,
      alpha: { from: 0.8, to: 0.3 },
      duration: 1400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    /**
     * ④ 匾 + 地名：挂在枋的内侧、两根柱子之间。
     *
     * 2026-11-20 改：原先地名是用 Text 摆在门框「内侧的地面」上，站位稍一靠前
     * 就压到角色脚底下，贴着屏幕边时还会被画框切掉。地名现在是**门的一部分**
     * —— 一块挂在枋上的匾，不看站位、也不会被裁。
     *
     * 匾按字量宽：项目里的字号是被整体放大过的（10px 实际画出来约 15px），
     * 写死宽度会漏字，所以先建 Text 量宽高，再把匾画在它背后（同在 gate 这个
     * Graphics 上，命令是追加的，后画的盖先画的）。
     */
    const label = addText(this, cx, spec.edgeY, spec.label, {
      fontFamily: FONT_FAMILY,
      fontSize: '10px',
      color: '#f4e6c8',
      stroke: '#1a120b',
      strokeThickness: 2,
    })
      .setOrigin(0.5, 0.5)
      .setDepth(DEPTH_GATE + 1);

    const plaqueW = Math.round(label.width) + 16;
    // 字是整体放大过的，报出来的 height 比实际字形矮 1~2px —— 留 8px 才不会切字顶
    const plaqueH = Math.round(label.height) + 8;
    // 匾一律挂在枋下面（屏幕坐标里往下就是 +y），两种朝向造型才一致
    const plaqueTop = beamTop + 11;
    gate.fillStyle(0x6b4a2c, 1);
    gate.fillRect(-plaqueW / 2 - 1, plaqueTop - 1, plaqueW + 2, plaqueH + 2); // 匾框
    gate.fillStyle(0x2a1d13, 1);
    gate.fillRect(-plaqueW / 2, plaqueTop, plaqueW, plaqueH);
    gate.fillStyle(0x8a6a49, 0.9);
    gate.fillRect(-plaqueW / 2, plaqueTop, plaqueW, 1);
    gate.fillStyle(0x8a6a49, 0.45);
    gate.fillRect(-plaqueW / 2, plaqueTop + plaqueH - 1, plaqueW, 1);
    // 字落在匾正中
    label.setY(spec.edgeY + plaqueTop + plaqueH / 2);
  }

  /** 开门：两扇各往自己的门轴收 + 门前天光亮起 + 一声推门/带门 */
  private openDoor(v: DoorView): void {
    if (v.open) return;
    v.open = true;
    v.openedAt = this.time.now;
    const ms = v.spec.art === 'leaf' ? 300 : 340;
    for (const leaf of v.leaves) {
      this.tweens.killTweensOf(leaf);
      // 收到 20% 而不是 0：留一道贴在门框上的板边，才读得出「门开了，门扇在边上」
      // （收到 0.08 时只剩 2px，开门结束像门自己消失了）
      this.tweens.add({
        targets: leaf,
        scaleX: leaf.scaleX > 0 ? 0.2 : -0.2,
        duration: ms,
        ease: 'Cubic.Out',
      });
    }
    this.tweens.add({ targets: v.light, alpha: 1, duration: ms });
    bus.emit('door:used', {
      kind: isInteriorCell(v.spec.door.to.x, v.spec.door.to.y) ? 'enter' : 'leave',
    });
  }

  /** 关门：门扇回位、天光收掉 */
  private closeDoor(v: DoorView): void {
    if (!v.open) return;
    v.open = false;
    for (const leaf of v.leaves) {
      this.tweens.killTweensOf(leaf);
      this.tweens.add({
        targets: leaf,
        scaleX: leaf.scaleX > 0 ? 1 : -1,
        duration: 220,
        ease: 'Sine.In',
      });
    }
    this.tweens.add({ targets: v.light, alpha: 0, duration: 180 });
  }

  /** 换区落地时把所有门关回去：到了那边，门应该是关着的 */
  private closeAllDoors(): void {
    for (const v of this.doorViews) this.closeDoor(v);
  }

  /** 开着的门没人用就自己关上（玩家杵在门口时不关，否则门会从他身上切过去） */
  private tickDoors(): void {
    const now = this.time.now;
    for (const v of this.doorViews) {
      if (!v.open) continue;
      if (now - v.openedAt < DOOR_AUTO_CLOSE_MS) continue;
      if (doorGrip(v.spec, this.tx, this.ty, this.px)) continue;
      this.closeDoor(v);
    }
  }

  /**
   * 门户的意图判定：这一帧玩家是不是「想过去」。
   *
   * 返回 true 表示这一帧已经被门户接管（切图已经发起），调用方应 return。
   * 门只做「开」，不吞帧 —— 门开了就该让他继续往前走进门洞。
   */
  private stepPortal(up: boolean, down: boolean): boolean {
    if (!this.inputSettled) return false;

    // ① 门：站在门前格（或门洞格）朝门里推
    for (const v of this.doorViews) {
      const grip = doorGrip(v.spec, this.tx, this.ty, this.px);
      if (!grip) continue;
      if (!up) continue;
      if (!v.open) {
        this.openDoor(v);
        return false;
      }
      // 门开了还要留一小段：开门动作和换区糊在同一帧，玩家就只看得到「闪一下」
      if (this.time.now - v.openedAt < DOOR_PRESS_SETTLE_MS) continue;
      // 声音在开门那一下已经响过，这里不再补一声
      this.useDoor(v.spec.door, true);
      return true;
    }

    // ② 区域出口：顶到边界、还朝外推（且必须站在这个出口所属的区里）
    for (const e of EXIT_PORTALS) {
      if (e.dir === 'up' ? !up : !down) continue;
      if (!exitPressure(e, this.regionId, this.px, this.py)) continue;
      // 出口没有门扇，不带开门/关门声
      this.useDoor(e.door, true);
      return true;
    }
    return false;
  }

  /** 关着的门挡不挡这一格（门洞是屋身/墙上的洞，不挡就是穿墙） */
  private doorBlocksCell(gx: number, gy: number): boolean {
    for (const v of this.doorViews) {
      if (!v.spec.solid || v.open) continue;
      if (v.spec.cell.x !== gx || v.spec.cell.y !== gy) continue;
      // 已经站在门洞里的（读档落点、夜归）不能因为门关着就被卡死
      if (this.tx === gx && this.ty === gy) continue;
      return true;
    }
    return false;
  }

  /**
   * 切换地图：**纸页擦过**（2026-11-20 重做，替换原来的黑场淡入 → 落位 → 淡出）。
   *
   * 三步：
   *   1) 一张宣纸色的纸从右侧擦进来，把旧画面整块盖住（WIPE_COVER_MS）；
   *   2) 屏幕被盖满的那一帧落位、存档、报地名 —— 玩家看不到任何跳变；
   *   3) 纸继续往左走，从右往左把新画面露出来（WIPE_REVEAL_MS）。
   *
   * 为什么不再「淡到纯黑」：黑的那一段玩家没有任何参照，只能等；
   * 纸一直在动，视线有东西可跟 —— 同样是遮住跳变，却不读作卡顿。
   *
   * **为什么不用相机 fadeOut**（历史教训）：它把落位与淡入挂在 fadeOut 的完成事件上，
   * 那个事件一旦因掉帧或异常漏掉，画面就停在「淡出完成的全黑」，
   * transitioning 还会卡在 true，玩家一步都动不了（试玩反馈的「进村黑屏」）。
   * 现在的链路全在自己手里，并且**只认显式期限**兜底（见 update 与 finishTransition）。
   */
  private useDoor(door: (typeof DOORS)[number], silent = false): void {
    if (this.transitioning) {
      // 不静默 —— 「点了没反应」是最难自查的一类反馈，这里直接说清现状与出路
      bus.emit('ui:message', {
        text: '正在切过去……若长时间没动静，按 R 强制复位',
        kind: 'warn',
      });
      return;
    }
    this.transitioning = true;
    // 落地前先把门户重新锁上：玩家往往还按着方向键，不禁一次会在落地那一帧
    // 立刻又被同一扇门 / 同一个出口吞走
    this.inputSettled = false;
    // 期限比动画多留 500ms：动画正常跑完会先复位，这里只是「万一没人收场」的兜底
    this.transitionDeadline = this.time.now + TRANSITION_MS + 500;

    // 切地图时先收起钓具：鱼线、浮标、以及**尚未触发的咬钩定时器**都不能跟着走
    // ——否则它会在新地图上（甚至下一局里）响一声，看起来像灵异事件
    this.cancelFishing();

    // 门的听感分两种：落点在屋里 = 推开门的吱呀；否则 = 把门带上。
    // 两个音不同，玩家不用看画面就知道自己进还是出（分派在 SfxScene）。
    // 从门户进来时（silent）这一声已经在**开门那一下**响过了 —— 门都推开了，
    // 落地不该再响一次关门声。
    if (!silent) {
      bus.emit('door:used', {
        kind: isInteriorCell(door.to.x, door.to.y) ? 'enter' : 'leave',
      });
    }

    this.startWipe();
    this.tweens.add({
      targets: this.wipeState,
      p: WIPE_SWAP_P,
      duration: WIPE_COVER_MS,
      ease: 'Sine.In',
      onComplete: () => {
        // 纸已经盖满屏幕：现在落位，玩家看到的是纸，不是跳变
        this.setTile(door.to.x, door.to.y, door.face);
        // 到了那边，所有门都是关着的（刚才推开的那扇也一样，反正被纸盖住了）
        this.closeAllDoors();
        // 落位提示是「到哪了」这类看完即忘的信息，只停留 1.4 秒，
        // 不像操作反馈要留够读的时间（界面精简诉求）
        bus.emit('ui:message', { text: door.msg, kind: 'info', ttlMs: 1400 });
        saveNow();
        // 落位的同一帧把纸重新钉到新相机中心，否则会在新区域里露出错位的一帧
        this.followWipe();
        this.spawnArrivalGlow();
        // 纸继续左行，把新画面从右往左露出来
        this.tweens.add({
          targets: this.wipeState,
          p: 2,
          duration: WIPE_REVEAL_MS,
          ease: 'Sine.Out',
          onComplete: () => this.finishTransition(),
        });
      },
    });
  }

  /** 收尾：状态、纸、tween 一次性归位（正常完成与兜底复位共用） */
  private finishTransition(): void {
    this.transitioning = false;
    this.tweens.killTweensOf(this.wipeState);
    this.wipeState.p = 0;
    this.wipe.setVisible(false);
  }

  /**
   * 强制复位过渡（按 R 触发，也可以在别处调用）。
   *
   * 存在的意义：任何防御都可能被绕开，而玩家卡在过场里既看不见线索、
   * 也不该被迫刷新页面 —— 给一个「按一下就好」的出口，比追求零故障更实在。
   */
  forceRecoverTransition(): void {
    const wasStuck = this.transitioning;
    this.finishTransition();
    bus.emit('ui:message', {
      text: wasStuck ? '已强制复位过渡（若画面仍异常，按 F5 刷新）' : '当前没有卡住的过渡',
      kind: wasStuck ? 'warn' : 'info',
    });
  }

  /**
   * **仅测试用**：把农田里所有已播种的地块推进到成熟，并刷新外观。
   *
   * 为什么必须有它：可用性测试的**任务二（把作物收下来换成钱）**需要一块
   * 成熟的田，而正常生长要 6–12 个游戏日、且**每个游戏日都得浇水**
   * （见 cropSystem 的 effectiveGrowthDays —— 只有浇过水的日子才累计生长）。
   * 现场测试等不起，必须由主持人预先布置前置状态。这是可用性测试的标准做法：
   * 隔离变量，只测目标交互本身（"收获 → 卖出"），而不是顺带测"等待"。
   *
   * 实现上刻意**补齐浇水记录**，而不是直接把阶段写成成熟 ——
   * 于是作物仍然走正常的阶段判定函数，测试状态与真实状态不会分叉
   * （否则测试里能收获的地，在真实规则下可能其实还没熟）。
   *
   * 返回被推进的地块数。
   */
  /**
   * 测试专用：站在指定格上触发传送（走真实的 useDoor 路径）。
   *
   * headless 里合成按键（F / 右键）不可靠，而「切区域」是「一屏一区」的核心路径。
   * 返回是否真的找到了该格上的门/路牌 —— 找不到时测试会立刻暴露坐标算错。
   */
  debugUseDoorAt(x: number, y: number): boolean {
    const door = DOORS.find((d) => d.at.x === x && d.at.y === y);
    if (!door) return false;
    this.setTile(x, y, door.face);
    this.useDoor(door);
    return true;
  }

  /**
   * 测试专用：某设施的产出物有多少颗**还看得见**。
   *
   * 摘掉的果子要真的从画面上消失（曾经是变暗留在树上，玩家的读法是
   * 「我摘了它怎么还在」）。可见数变少才说明「消失」这条生效了。
   */
  debugFacilityVisible(id: string): { total: number; visible: number } {
    const list = this.facilityPickups.get(id) ?? [];
    return { total: list.length, visible: list.filter((img) => img.visible).length };
  }

  /** 测试专用：场景里立过的所有牌子/标语文字 */
  debugSignTexts(): string[] {
    return [...this.signLabels];
  }

  /**
   * 测试专用：人物各部件当前的旋转（2026-10-04）。
   *
   * 「有能走路的腿和挥动工具的手臂」是看不见的动作 —— 唯一的自动化验法
   * 就是读旋转角：走路时两条腿角度相反且非零，挥动时右臂明显大于左臂。
   * 只截一帧看不出「在动」，必须读数值。
   */
  debugParts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [name, img] of this.partImgs) {
      out[name] = Number(img.rotation.toFixed(3));
    }
    return out;
  }

  debugRipen(): number {
    const today = time.currentDay;
    let target = today;
    let n = 0;

    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        const plot = farm.plotAt(col, row);
        if (plot.cropId === null || plot.plantedDay === null) continue;
        const crop = CROP_BY_ID.get(plot.cropId);
        if (!crop) continue;
        target = Math.max(target, plot.plantedDay + Math.ceil(crop.growDays) + 1);
        n += 1;
      }
    }
    if (n === 0) return 0;

    // 先把「播种日 → 目标日」的每一天都标为已浇水。
    // **顺序是关键**：effectiveGrowthDays 只统计浇过水的日子，
    // 而它从 plantedDay 循环到 today —— 所以「只补浇水、不推日期」是不够的
    // （今天不变的话，循环仍只跑到今天，果实永远不会熟）。
    // 反过来先推日期又会因为连续 3 天没浇水而枯萎，所以必须先把水补上。
    for (let row = 0; row < farm.height; row += 1) {
      for (let col = 0; col < farm.width; col += 1) {
        const plot = farm.plotAt(col, row);
        if (plot.cropId === null || plot.plantedDay === null) continue;
        for (let d = plot.plantedDay; d <= target; d += 1) {
          if (!plot.wateredDays.includes(d)) plot.wateredDays.push(d);
        }
      }
    }

    // 再用正式的「过一天」接口把日期推到目标日 —— 于是季节、光照、水车
    // 等状态都跟着真实推进，而不是走后门直接改日期（测试状态不会与真实分叉）
    while (time.currentDay < target) advanceOneDay();

    this.refreshAllPlots();
    return n;
  }

  /**
   * 仅测试用：走一次真实过渡，然后立刻打断 tween（模拟回调丢失），
   * 用来验证兜底真的能救回来 —— 防御机制本身也要被验证过。
   *
   * 注意：纸幕版的兜底是「显式期限」（transitionDeadline），
   * 所以 killAll 之后画面会停在半张纸上，约 900ms 后由 update 自愈收场。
   */
  debugBreakTransition(): void {
    this.useDoor(DOORS[0]);
    this.tweens.killAll();
  }

  /**
   * 星露谷式树冠遮挡：玩家绕到树背后（脚底落在树冠竖直带内、水平贴近树干）时，
   * 把树叶降到 0.45 透明度让人从叶隙露出；走回树前恢复全实。
   * 只在「遮挡状态变化」时起一次短 tween，避免每帧重复补间。
   */
  private updateTreeOcclusion(): void {
    const px = this.player.x;
    const py = this.player.y;
    for (const o of this.occluders) {
      const img = o.img;
      const h = img.displayHeight;
      const w = img.displayWidth;
      const behind =
        py <= img.y - h * 0.3 &&
        py >= img.y - h * 0.82 &&
        Math.abs(px - img.x) <= w * 0.5;
      if (behind === o.hidden) continue;
      o.hidden = behind;
      this.tweens.add({
        targets: img,
        alpha: behind ? 0.45 : 1,
        duration: 220,
        ease: 'Sine.Out',
      });
    }
  }

  /**
   * 换区过场的「纸」容器。
   *
   * 里面每一块矩形都在**每次开演时**按当时的相机视野重建（见 startWipe），
   * 所以这里只建一个空 container：尺寸随窗口/缩放变化，写死尺寸迟早会在宽屏上露边
   * （旧黑幕用 4096 的定值就是这个思路，但它同时把「整块盖满」当成了唯一手段）。
   */
  private createWipe(): void {
    this.wipe = this.add.container(0, 0).setDepth(9999).setVisible(false);
    this.wipeGfx = this.add.graphics();
    this.wipe.add(this.wipeGfx);
  }

  /**
   * 开演：按**可见画框**造一张纸，把进度归零。
   *
   * 为什么用画框而不是整个相机视野：画布是铺满窗口的，但左右两侧的分栏
   * 本身就压在画布上（canvas 比能看到的地方宽得多）。纸若按相机视野做，
   * 有近一半行程走在DOM 面板底下 —— 玩家看到的就是「纸擦进来、停一会儿、再走」，
   * 中间那段停着的时间正是因为纸在看不见的地方走。按画框做之后，
   * 每一段位移都发生在玩家真正能看见的那块窗口里。
   *
   * 纸的几何（世界单位，w = 画框宽）：
   *   左缘 `L(p) = 0.7w − 1.4w·p`
   *     p=0 → 左缘在 +0.7w（整块在画框右侧外面）
   *     p=1 → 左缘在 −0.7w（主块恰好盖满画框）
   *     p=2 → 左缘在 −2.1w（整块走出左侧）
   */
  private startWipe(): void {
    const frame = this.wipeFrame();
    const view = this.cameras.main.worldView;
    const fw = frame ? frame.w : view.width || viewportWidth();
    const fh = frame ? frame.h : view.height || viewportHeight();
    this.wipeW = Math.max(240, Math.round(fw));
    this.wipeH = Math.max(200, Math.round(fh * 1.25));
    this.wipeState.p = 0;
    this.wipe.setVisible(true);
    this.followWipe();
  }

  /**
   * 可见画框（DOM 的 `.hs-center-frame`）在世界坐标里的中心与尺寸。
   *
   * 换算靠相机当前 worldView：一个 CSS 像素等于 `worldView.width / 窗口宽` 个世界单位，
   * 所以只读一次 getBoundingClientRect 就能落到世界坐标，不必再推 zoom 的偏移。
   */
  private wipeFrame(): { x: number; y: number; w: number; h: number } | null {
    if (typeof document === 'undefined' || window.innerWidth <= 0 || window.innerHeight <= 0) return null;
    const el = document.querySelector<HTMLElement>('.hs-center-frame');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const view = this.cameras.main.worldView;
    const kx = view.width / window.innerWidth;
    const ky = view.height / window.innerHeight;
    return {
      x: view.x + (rect.left + rect.width / 2) * kx,
      y: view.y + (rect.top + rect.height / 2) * ky,
      w: rect.width * kx,
      h: rect.height * ky,
    };
  }

  /**
   * 画纸：主块 + 右缘羽化 + 左缘墨线，全部在一张 Graphics 里逐帧重画。
   *
   * 坐标都是**相对 container 中心**的局部坐标，容器每帧钉在相机中心（见 followWipe）。
   * 两条边都带斜度（顶边比底边偏右 `slant`）：整块色板一旦是直边，
   * 就退回「UI 面板滑过」的观感；有一点倾斜才像一张被推着走的纸。
   */
  private layoutWipe(): void {
    const g = this.wipeGfx;
    g.clear();
    const w = this.wipeW;
    const h = this.wipeH;
    const p = this.wipeState.p;
    // 左缘（推进侧）：p=0 在画框右外，p=1 恰好盖满，p=2 完全出左
    const left = (0.7 - 1.4 * p) * w;
    const right = left + w * 1.4;
    const top = -h / 2;
    const bottom = h / 2;
    // 整张纸都在画框外时不必画（这一段是纯开销）
    if (right < -w / 2 - 40 || left > w / 2 + 40) return;

    const slant = w * 0.1;
    const amp = w * 0.014;
    const paper = 0xe9dfc7; // 与 UI 的 --hs-paper 同一支纸色
    const ink = 0xbfa87a;

    // 手撕的纸边：上端偏右、下端偏左的斜度之上，再叠一道确定性抖动。
    // 直边不管涂什么颜色都像 UI 面板；边缘有一点不规则，才读作「一张纸」。
    const wob = [0, 1.2, -0.6, 0.9, -1.1, 0.4, -0.8, 0.7, -0.3, 0];
    const edge = (baseX: number): { x: number; y: number }[] =>
      wob.map((k, i) => {
        const t = i / (wob.length - 1);
        return { x: baseX + slant * (1 - t) + k * amp, y: top + (bottom - top) * t };
      });

    const head = edge(left);
    const tail = edge(right).reverse();

    // 主块：推进侧沿用撕边，拖尾侧对称
    g.fillStyle(paper, 1);
    g.fillPoints([...head, ...tail], true);

    // 拖尾侧不加羽化带：纸的边本来就是利的，双面羽化反而读作「雾」。
    // 叠色带会留下一条条抗锯齿竖缝（实测），所以这里只用一条很淡的投影线，
    // 让纸边在画面上有「离地一点点」的分量。
    const tailLine = edge(right);
    g.lineStyle(4, 0x3a2e1c, 0.14);
    for (let i = 1; i < tailLine.length; i += 1) {
      g.lineBetween(tailLine[i - 1].x, tailLine[i - 1].y, tailLine[i].x, tailLine[i].y);
    }

    // 裁口：沿撕边走一条实墨线 + 一条淡线，像纸叠起来的边
    g.lineStyle(3, ink, 0.5);
    for (let i = 1; i < head.length; i += 1) {
      g.lineBetween(head[i - 1].x, head[i - 1].y, head[i].x, head[i].y);
    }
    g.lineStyle(1, ink, 0.22);
    const head2 = edge(left + 7);
    for (let i = 1; i < head2.length; i += 1) {
      g.lineBetween(head2[i - 1].x, head2[i - 1].y, head2[i].x, head2[i].y);
    }
  }

  /**
   * 把纸钉到相机中心。
   *
   * 每帧都要做：落位会让相机整体跳到新区域（setTile → syncCameraRegion），
   * 纸若只算一次世界坐标，下一帧就会被甩到屏幕外。
   */
  private followWipe(): void {
    const cam = this.cameras.main;
    const frame = this.wipeFrame();
    if (frame) this.wipe.setPosition(frame.x, frame.y);
    else this.wipe.setPosition(cam.midPoint.x, cam.midPoint.y);
    this.layoutWipe();
  }

  /**
   * 落地的光：一圈极淡的米白从脚下散开（260ms 内消失）。
   *
   * 存在的意义是把注意力从「纸扫过」接到「人站在新地方」：
   * 只有纸幕的话，玩家看完纸会有一瞬间找不到自己；这圈光等于指路。
   */
  private spawnArrivalGlow(): void {
    const glow = this.add
      .circle(this.player.x, this.player.y, 12, 0xfff6df, 0.55)
      .setDepth(DEPTH_PLAYER - 1);
    this.tweens.add({
      targets: glow,
      scale: 3.4,
      alpha: 0,
      duration: 260,
      ease: 'Sine.Out',
      onComplete: () => glow.destroy(),
    });
  }

  /**
   * 黑夜遮罩（2026-10-09）：随当天进度从黄昏渐入到入夜，
   * 到夜里自动把角色送回屋内，强制休息，让伐木与再生达成平衡。
   * 盖在场景之上、UI 之下（depth 5000 < 过场纸幕 9999），跟随相机。
   */
  private createNightOverlay(): void {
    this.nightOverlay = this.add
      .rectangle(0, 0, 4096, 4096, 0x0a1430, 0)
      .setDepth(5000);
  }

  /** 天气氛围遮罩（B1）：与黑夜遮罩同构的大矩形，跟随玩家位置 */
  private createWeatherOverlay(): void {
    this.weatherOverlay = this.add
      .rectangle(0, 0, 4096, 4096, 0xffffff, 0)
      .setDepth(4900);
    this.createRainDrops();
    this.applyWeatherShade(weather.currentWeather);
  }

  /** 确定性伪随机（0..1）：雨丝初始位置 / 速度不依赖 Math.random，读档一致 */
  private rainRand(seed: number): number {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  /** 构建雨天雨丝组：细斜线钉在相机空间，非雨天整体隐藏 */
  private createRainDrops(): void {
    const COUNT = 34;
    const hw = VIEW_WIDTH / 2;
    const hh = viewportHeight() / 2;
    this.rainGroup = this.add.container(0, 0).setDepth(4950).setVisible(false);
    this.rainDrops = [];
    this.rainSpeeds = [];
    for (let i = 0; i < COUNT; i += 1) {
      const x = (this.rainRand(i * 2) - 0.5) * 2 * hw;
      const y = (this.rainRand(i * 2 + 1) - 0.5) * 2 * hh;
      const drop = this.add
        .rectangle(x, y, 2, 13, 0xc3d6e6, 0.55)
        .setAngle(10);
      this.rainGroup.add(drop);
      this.rainDrops.push(drop);
      this.rainSpeeds.push(5.5 + this.rainRand(i + 100) * 3.5);
    }
  }

  /** 按当日天气切换遮罩浓度与雨丝显隐；晴透、阴灰、雨冷蓝 + 落雨 */
  private applyWeatherShade(w: WeatherType): void {
    const overlay = this.weatherOverlay;
    if (!overlay) return;
    if (w === 'rain') {
      overlay.setFillStyle(0x2c3e57, 0.2);
    } else if (w === 'cloudy') {
      overlay.setFillStyle(0x6b7280, 0.12);
    } else {
      overlay.setFillStyle(0xffffff, 0);
    }
    overlay.setPosition(this.player.x, this.player.y);
    this.rainGroup?.setVisible(w === 'rain');
  }

  /** 雨丝每帧推进：对齐相机中心，落出视野底部后回顶部重排 */
  private updateRain(delta: number): void {
    if (!this.rainGroup?.visible) return;
    const view = this.cameras.main.worldView;
    this.rainGroup.setPosition(view.x + view.width / 2, view.y + view.height / 2);
    const hh = view.height / 2;
    const step = delta / 16.67;
    for (let i = 0; i < this.rainDrops.length; i += 1) {
      const drop = this.rainDrops[i];
      drop.y += this.rainSpeeds[i] * step;
      if (drop.y > hh) {
        drop.y = -hh - 6;
        drop.x = (this.rainRand(i * 2 + this.time.now) - 0.5) * view.width;
      }
    }
  }

  /** 每帧按当天进度刷新黑夜遮罩浓度，并在入夜时强制回家休息 */
  private applyNightShade(): void {
    const p = time.dayProgress;
    // 0~0.7 白天透亮；0.7~0.9 黄昏渐入；0.9 之后入夜（最深 alpha 0.5）
    const target = p <= 0.7 ? 0 : p >= 0.9 ? 0.5 : ((p - 0.7) / 0.2) * 0.5;
    this.nightOverlay.setAlpha(target);
    this.nightOverlay.setPosition(this.player.x, this.player.y);

    // 入夜（进度 ≥0.85）：自动传送回出生点（屋内），每游戏日只触发一次
    if (p >= 0.85 && !this.nightRestSent) {
      this.nightRestSent = true;
      const home = this.findStandableNear(PLAYER_SPAWN.x, PLAYER_SPAWN.y) ?? { x: PLAYER_SPAWN.x, y: PLAYER_SPAWN.y };
      this.px = (home.x + 0.5) * TILE;
      this.py = (home.y + 0.5) * TILE;
      this.player.setPosition(this.px, this.py);
      bus.emit('ui:message', { text: '天黑了，回家休息吧 —— 明日再进山', kind: 'info' });
    }
  }

  // -------------------------------------------------------------------------
  // 大地图：可走判定、传送与坐标换算
  // -------------------------------------------------------------------------

  /**
   * 某一格能不能站。规则本体在 data/worldMap.ts（纯数据 + 纯函数）——
   * 场景只做调用，测试则直接对规则本体做断言。
   */
  private walkable(x: number, y: number): boolean {
    return isWalkableTile(x, y);
  }

  /** 直接把角色放到某个世界格（传送 / 重开 / 读档后落位），并对准相机 */
  private setTile(x: number, y: number, dir: 'up' | 'down' | 'left' | 'right'): void {
    this.px = (x + 0.5) * TILE;
    this.py = (y + 0.5) * TILE;
    this.facing = dir;
    this.face(dir);
    this.player.setPosition(this.px, this.py);
    playerPos.x = x;
    playerPos.y = y;
    this.syncCameraRegion();
    this.updateCursor();
  }

  /** 当前所在区域 —— 由角色位置推出，不额外维护一份状态去同步 */
  private get regionId(): RegionId {
    return regionAtPlayer(this.py);
  }

  /**
   * 把相机的可滚动范围限定在**角色所在的那个区域**。
   *
   * 这是「一屏一区」的落点：区域高度恰好等于一屏（REGION_HEIGHT === viewportHeight），
   * 于是纵向无滚可滚 —— 玩家走到区域边界就是走到屏幕的上/下边缘；
   * 横向世界比视口宽，保留滚动，两端同样被夹在屏幕边上。
   *
   * 传送之后必须重调：否则相机还卡在上一区的边界里，
   * 表现为「人已经到村里了，画面却还停在院子」。
   */
  /**
   * 把相机锁在当前区域内；上下沿各留一段随缩放档位换算的外探（2026-12-08 #322 / #323）。
   *
   * 可见画框上沿被顶栏遮挡带盖住、下沿被底部工具栏盖住，真正可见的世界区间是
   * [worldView.y + inset.top / camZoom, worldView.bottom - inset.bottom / camZoom]，
   * camZoom 为相机真实缩放 currentZoom（基础缩放 × userZoom）。
   *
   * 上沿外探按 userZoom 换算（#321/#322 既定平衡，刚够露出探顶村屋屋顶与贴顶门框）；
   * 下沿外探按 currentZoom 换算（#323），使可见底沿对齐本区边界，不再漏除基础缩放
   * 而越界钻进下方相邻区顶部。玩家走到区顶/区底边缘时，相机仍有余量把人物让进可见区。
   *
   * 左右没有相邻纵向区，横向仍保留侧栏安全内边距，让贴边角色不钻进侧栏后面。
   */
  private syncCameraRegion(): void {
    this.updateCameraSafeInsets();
    const { left, right, top, bottom } = this.cameraSafeInsets;
    const regionTopY = regionTop(this.regionId);
    const userZoom = Math.max(0.01, getZoom());
    // 上沿保留 #321/#322 的既定平衡：外探量按 userZoom 换算，刚够把探过区顶的
    // 村屋屋顶与贴顶门框抬进可见画框（不再随基础缩放收窄，避免屋顶回潮被裁）。
    const topOverscan = top / userZoom;
    // 下沿按相机真实缩放 currentZoom（= 基础缩放 × userZoom）换算：可见底沿对齐
    // 本区边界，不再因漏除基础缩放而越界钻进下方相邻区顶部（#323 底部渗漏回潮）。
    const bottomOverscan = bottom / currentZoom();
    this.cameras.main.setBounds(
      -left,
      regionTopY - topOverscan,
      WORLD_WIDTH + left + right,
      REGION_HEIGHT + topOverscan + bottomOverscan,
    );
    this.snapCamera();
  }

  /**
   * 把 DOM 经营台中央可见框换算成设计坐标内边距。
   *
   * 画布仍铺满窗口；多出来的相机滚动余量让角色在最左、最右、最上、最下
   * 时停在中央画框内，而不是钻到侧栏、顶栏或底栏后面。
   * 这里只扩大相机 bounds，不修改世界格、碰撞或传送坐标。
   */
  private updateCameraSafeInsets(): void {
    if (typeof document === 'undefined' || window.innerHeight <= 0) return;
    const frame = document.querySelector<HTMLElement>('.hs-center-frame');
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const designPerCss = viewportHeight() / window.innerHeight;
    this.cameraSafeInsets = {
      left: Math.max(0, rect.left * designPerCss),
      right: Math.max(0, (window.innerWidth - rect.right) * designPerCss),
      top: Math.max(0, (rect.top + 40) * designPerCss),
      bottom: Math.max(
        0,
        (window.innerHeight - rect.bottom) * designPerCss + HUD_BOTTOM_H,
      ),
    };
  }

  /** 相机立即对准角色（跟随的 lerp 平时负责平滑，这里用于传送后的确定性落位） */
  private snapCamera(): void {
    this.followPlayer();
  }

  /**
   * 相机跟随角色：每帧把镜头中心对准玩家，越界由 Phaser 按 bounds 钳制。
   *
   * 为什么用 centerOn 而不是手写 scroll：zoom（RENDER_SCALE）下 scroll 的
   * 合法域被 Phaser 平移了「(画布尺寸 - 显示尺寸) / 2」（x 方向 480、y 方向 320），
   * 手写「scroll = 玩家 - 视野/2」会把渲染视口整体推离目标位置 ——
   * 表现为「画面看着正常（玩家总在中心附近），但点击整体偏移、农田顶部看不见」。
   * centerOn 的内部实现（centerOnX/Y + clampX/Y）已正确处理这层换算。
   */
  /**
   * 相机跟随。
   *
   * 纵向上**把角色往下顶 HUD 高度的一半**：视口中心是 320，而底部 HUD 从
   * 574 开始 —— 角色在 320 时，它下方 320px 里有 66px 是被挡的。
   * 把相机中心下移 `HUD_BOTTOM_H / 2`，角色落在 320+24 = 344，
   * 下方就只剩 42px 被挡，而且那一挡正好落在**角色已经走过的地方**。
   *
   * 为什么不是顶到底全让开：全让开会让角色常驻屏幕上半部，
   * 玩家看不到自己「将要走到」的地方 —— 星露谷也是折中（中心偏下一点）。
   */
  private followPlayer(): void {
    this.cameras.main.centerOn(this.player.x, this.player.y + HUD_BOTTOM_H / 2);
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

  /** 悬停在某格上时，用当前工具与种子选择推一句「点它会干什么 / 还差什么」。 */
  private describeCell(col: number, row: number): string | null {
    const debris = farm.debrisAt(col, row);
    if (debris) {
      const need: ToolId = debris === 'weed' ? 'sickle' : 'hoe';
      const needName = TOOLS_BY_ID.get(need)?.name ?? need;
      const thing = debris === 'weed' ? '杂草' : debris === 'rock' ? '石块' : '枯枝';
      const verb = debris === 'weed' ? '割掉' : debris === 'rock' ? '搬走' : '拾起';
      return this.tool === need ? `${verb}${thing}` : `需要${needName}`;
    }

    const lifecycle = farm.lifecycleAt(col, row);
    if (lifecycle === 'wild') return this.tool === 'hoe' ? '锄地' : '需要锄头';
    if (lifecycle === 'tilled') {
      const seedId = hotbar.selectedSeedItemId;
      const seedName = seedId ? (ITEM_BY_ID.get(seedId)?.name ?? null) : null;
      return seedName ? `播种 ${seedName}` : '先在背包选种子';
    }
    if (lifecycle === 'growing') {
      const plot = farm.plotAt(col, row);
      const crop = plot.cropId ? CROP_BY_ID.get(plot.cropId) : undefined;
      const name = crop?.name ?? '作物';
      // 选中肥料时点地是施肥，优先于浇水提示
      if (hotbar.selectedFertilizerItemId) {
        return plot.fertilized ? `${name} 已施过肥` : `给 ${name} 施肥`;
      }
      if (plot.wateredDays.includes(time.currentDay)) return `${name} 今天已浇过`;
      return this.tool === 'can' ? `给 ${name} 浇水` : '需要水壶';
    }
    if (lifecycle === 'harvestable') return this.tool === 'basket' ? '收获' : '需要篮子';
    if (lifecycle === 'wilted') return this.tool === 'sickle' ? '割除枯株' : '需要镰刀';
    return null;
  }

  /** 显示某格的悬停动作提示；够不着时不显示，避免满屏都是气泡 */
  private showCellHint(col: number, row: number): void {
    if (!this.inputGateOpen || !this.isWithinReach(col, row)) {
      this.hideCellHint();
      return;
    }
    // 按住拖动时把连续浇水目标格跟到当前悬停格（院子地块）
    if (this.holdByPointer) {
      this.holdCol = col;
      this.holdRow = row;
      this.holdIsField = false;
    }
    const text = this.describeCell(col, row);
    if (!text) {
      this.hideCellHint();
      return;
    }
    this.hoverLabel.setText(text);
    this.hoverLabel.setPosition(this.cellX(col), this.cellY(row) - TILE / 2 - 6);
    this.hoverLabel.setVisible(true);
  }

  private hideCellHint(): void {
    this.hoverLabel?.setVisible(false);
  }

  private updateCursor(): void {
    // 光标只在「玩家站在农田格上」时显示该格 —— 此前「田埂上显示面前格」的
    // 设计让人和框看起来各在一处（试玩反馈）。非农田区域光标直接隐藏。
    // 农田屏有自己的一套格：按当前区选对应的一套，否则站在田里光标会停在院子里。
    const inField = this.regionId === 'field';
    const cell = inField ? this.fieldCellUnderPlayer() : this.farmCellUnderPlayer();
    this.cursor.clear();
    if (!cell) {
      this.cursor.setVisible(false);
      return;
    }
    this.cursor.setVisible(true);
    this.cursor.setPosition(
      inField ? this.fieldCellX(cell.col) : this.cellX(cell.col),
      inField ? this.fieldCellY(cell.row) : this.cellY(cell.row),
    );
    // 未选到种子时点圈变淡，提示「没有种子」
    const noSeed = hotbar.selectedSeedItemId === null;
    const alpha = noSeed ? 0.3 : 0.78;
    // 白色虚线扁椭圆：沿椭圆参数方程隔点布 2×2 方块，形成像素风虚线光圈
    const a = (TILE - 8) / 2;
    const b = (TILE - 16) / 2;
    const dots = 20;
    this.cursor.fillStyle(0xffffff, alpha);
    for (let i = 0; i < dots; i += 1) {
      if (i % 2 === 1) continue;
      const t = (i / dots) * Math.PI * 2;
      this.cursor.fillRect(Math.cos(t) * a - 1, Math.sin(t) * b - 1, 2, 2);
    }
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
    if (
      x >= FIELD_PIXEL_RECT.x &&
      x <= FIELD_PIXEL_RECT.x + FIELD_PIXEL_RECT.w &&
      y >= FIELD_PIXEL_RECT.y &&
      y <= FIELD_PIXEL_RECT.y + FIELD_PIXEL_RECT.h
    ) {
      return true;
    }
    return (
      x >= ORIGIN_X &&
      x <= ORIGIN_X + GRID_W &&
      y >= GRID_ORIGIN_Y &&
      y <= GRID_ORIGIN_Y + farm.height * TILE
    );
  }
}
