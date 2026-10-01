import { FARM_COLS, FARM_ROWS } from '../systems/farmSystem';
import { GRID_ORIGIN_Y, TILE, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from '../config';

/**
 * 世界地图的**唯一**定义处（区域矩形、门户、邻居站位、农田偏移）。
 *
 * 为什么从 FarmScene 里抽出来：这些数字是「地图的骨架」，而骨架必须能被
 * **单测**校验 —— 此前它们散在场景文件里，于是踩过一次真实的坑：
 * TILE 从 48 改到 32 时把一个一个坐标换算过去，唯独漏了 session 里的出生点，
 * 结果人物出生在墙里、一步都动不了。
 *
 * 抽成纯数据之后，tests/worldMap.test.ts 可以断言：
 *   - 出生点必须落在可走区内；
 *   - 每个门户的**触发格与落点格**都必须可走（落点不可走 = 传送过去就卡住）；
 *   - 所有区域都必须落在世界范围内。
 * 这些约束一旦被破坏，测试立刻失败，而不是等玩家发现「动不了了」。
 *
 * 本模块不依赖 Phaser。
 */

/**
 * 农田格 → 世界格的偏移。
 *
 * ⚠️ 这里用的仍是 `VIEW_WIDTH`（960）而不是 `WORLD_WIDTH`：
 * 它是**农田在原始 960 宽版面上的居中位置**，是一个已经冻结的世界坐标。
 * 世界加宽是在东侧追加，农田原地不动 —— 一旦改成按 WORLD_WIDTH 居中，
 * 农田、农舍、门垫、村口路牌全都会平移，而它们的坐标散落在三个文件里，
 * 改一处漏一处就是「门垫和门对不上」这类极难排查的问题。
 */
export const GRID_W = FARM_COLS * TILE;
export const ORIGIN_X = (VIEW_WIDTH - GRID_W) / 2;
export const FARM_TILE_X = ORIGIN_X / TILE;
export const FARM_TILE_Y = GRID_ORIGIN_Y / TILE;

/** 世界的横向格数。区域边界与「走到屏幕边缘」都以它为准 */
export const WORLD_TILES_COLS = WORLD_WIDTH / TILE;

/** 自家屋门前的门垫（院子顶部中央、农舍正下方），右键点它进屋 */
export const DOOR_YARD = { x: 16, y: 2 };
/** 屋内北墙的门（格 (16,26)），走到这里出门 */
export const DOOR_ROOM = { x: 16, y: 26 };

export interface DoorSpec {
  /** 触发格：右键点击这里切地图（出屋则是走到这里） */
  at: { x: number; y: number };
  /** 到达格 */
  to: { x: number; y: number };
  face: 'up' | 'down' | 'left' | 'right';
  /** 到达时给玩家的一句话 */
  msg: string;
}

/**
 * 门户表。进屋必须右键点门垫；**出屋方式不变**（走到屋内门口即回院子）；
 * 村庄与河边的路牌统一右键切换（需求 10 与 17）。
 */
export const DOORS: readonly DoorSpec[] = [
  {
    at: DOOR_YARD,
    to: { x: DOOR_ROOM.x, y: DOOR_ROOM.y + 2 },
    face: 'down',
    msg: '回到屋里。再走上门槛就出去',
  },
  {
    at: DOOR_ROOM,
    to: { x: DOOR_YARD.x, y: DOOR_YARD.y + 2 },
    face: 'down',
    msg: '来到院子里。地块就在眼前',
  },
  { at: { x: 4, y: 17 }, to: { x: 14, y: 47 }, face: 'down', msg: '走到村里了。邻居们都在各自门口' },
  { at: { x: 14, y: 46 }, to: { x: 4, y: 18 }, face: 'down', msg: '回到自家院子' },
  { at: { x: 26, y: 59 }, to: { x: 14, y: 69 }, face: 'down', msg: '来到河边。带上鱼竿和鱼饵' },
  { at: { x: 4, y: 68 }, to: { x: 25, y: 59 }, face: 'left', msg: '回到村里' },
];

/** 村屋底面在世界像素里的 y。屋与 NPC 都按它定位，避免两处各写一个数 */
export const VILLAGE_HOUSE_BASE_Y = 1452;

/** 村屋的半宽（像素）。三座屋同尺寸，只为摆放服务 */
export const VILLAGE_HOUSE_HALF_W = 56;

export interface NpcSpot {
  npcId: string;
  /** 交互格：玩家走到这里或紧邻一格即可交谈 */
  x: number;
  y: number;
  /** 自家屋子的格 —— 角色本体画在它的门洞里 */
  houseX: number;
}

/**
 * 三位邻居。
 *
 * **人在屋里（门洞里），不在村中草地上。** 之前的站位是三个人并排杵在路中间，
 * 既挡住村子的视线，也不像「有人住的地方」。现在角色画在自家屋门口的门洞中，
 * 玩家走到门前那一格交谈 —— 从「路边偶遇三个人」变成「挨家挨户串门」，
 * 与《游戏设定》里「专程走访让社交有来往成本」是同一个取向。
 *
 * y = 45：门洞所在的格。注意它**本身不可走**（村村可走区从 46 行起），
 * 玩家站在第 46 行与它相邻 —— 走不进屋，也就不存在穿模。
 */
export const NPC_SPOTS: ReadonlyArray<NpcSpot> = [
  { npcId: 'N01', x: 7, y: 45, houseX: 7 },
  { npcId: 'N02', x: 16, y: 45, houseX: 16 },
  { npcId: 'N03', x: 23, y: 45, houseX: 23 },
];

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * 可走区域。边界都按**绘制出来的地面**标定（需求 14「可视即可达」）：
 * 草地画到哪里，玩家就该能走到哪里。
 */
/*
 * 区域边界**只往东扩**（2026-10-01 世界加宽）。
 * 西部旧边界一格没动，因此所有既有坐标、门户、站位、单测断言全部继续成立。
 */

/*
 * 户外三区**横向铺满整个世界**（x1=0 .. x2=WORLD_TILES.cols-1），
 * 纵向到各自台地为止。这是「人物走不到屏幕的边缘」的修法：
 *
 * 相机在贴住世界边界时会被夹住，此后角色还能继续往外走多远，
 * 就取决于**可走区离世界边界还有多少格**。之前户外从第 2/3 格起、
 * 到第 27 格止，于是走到头时角色停在离屏幕边几十像素的地方，
 * 看起来像「被一堵看不见的墙挡住」。世界加宽之后这个偏差更明显。
 *
 * 院子还额外把上边界放到第 0 行 —— 顶边同理，否则往上走也会提前停住。
 * 屋内的 ROOM_RECT 保持原样：那是房子内部，四面有墙，
 * 走不到屏幕边是设计而不是缺陷。
 */
export const YARD_RECT: Rect = { x1: 0, y1: 0, x2: WORLD_TILES_COLS - 1, y2: 19 };
/** 屋内 —— 农舍内部，不随世界加宽而变化 */
export const ROOM_RECT: Rect = { x1: 8, y1: 27, x2: 22, y2: 38 };
/**
 * 邻居村（含东侧的林间与集市）。
 * 上边界从 44 收到 46：44–45 两行被三座村屋占据，
 * 之前玩家可以走进屋子里面（角色直接从屋顶穿过去），这是一处既有的穿帮。
 */
export const VILLAGE_RECT: Rect = { x1: 0, y1: 46, x2: WORLD_TILES_COLS - 1, y2: 61 };
/** 河岸（含东侧码头） */
export const RIVERBANK_RECT: Rect = { x1: 0, y1: 65, x2: WORLD_TILES_COLS - 1, y2: 74 };
/** 屋门前走廊（门垫所在那行） */
export const PORCH_RECT: Rect = { x1: 14, y1: 2, x2: 17, y2: 2 };
/** 河面：不可走，但可点击钓鱼 */
export const WATER_RECT: Rect = { x1: 5, y1: 75, x2: WORLD_TILES_COLS - 1, y2: 80 };

/**
 * 世界东部新开的几块地（2026-10-01）。
 *
 * 它们不是新的可走区域 —— 都落在上面几个矩形之内，只是**在绘制与玩法上
 * 有了名字**。取名字的用处是让「这块地是干什么的」在代码里可查，
 * 而不是靠一堆 px 数字去猜。区域语义见《游戏设定》第六章。
 */
export const ORCHARD_RECT: Rect = { x1: 31, y1: 4, x2: 40, y2: 12 }; // 果园（院子东）
export const COOP_RECT: Rect = { x1: 31, y1: 14, x2: 38, y2: 19 }; // 鸡舍外的空地
export const WORKSHOP_RECT: Rect = { x1: 41, y1: 14, x2: 47, y2: 19 }; // 晒场 / 作坊
export const WOODS_RECT: Rect = { x1: 30, y1: 45, x2: 44, y2: 58 }; // 林间采集地（村东）
export const MARKET_RECT: Rect = { x1: 30, y1: 59, x2: 44, y2: 61 }; // 集市
export const DOCK_RECT: Rect = { x1: 30, y1: 66, x2: 40, y2: 73 }; // 渡口（河岸东）

const WALKABLE_RECTS: readonly Rect[] = [
  YARD_RECT,
  ROOM_RECT,
  VILLAGE_RECT,
  RIVERBANK_RECT,
  PORCH_RECT,
];

/**
 * 可走区里要**挖掉的洞**：房子本体。
 *
 * 为什么现在需要它：户外三区为了「走到屏幕边缘」已经铺到世界边界，
 * 而自家农舍正好压在北侧那几行上。不加这层阻挡，角色会从屋顶直接穿过去
 * ——这在视觉上比「走不到边缘」更糟。村屋那边靠把可走区上边界收到第 46 行解决，
 * 不需要重复列（见 VILLAGE_RECT 的注释）。
 */
const BLOCKED_RECTS: readonly Rect[] = [
  // 自家农舍：屋宽 112、高 100，底面在 y=118 → 格 13..16、0..3
  { x1: 13, y1: 0, x2: 16, y2: 3 },
];

const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;

/**
 * 某一格能不能站。
 * 判定顺序：门格单列放行 → 房子挡住的不行 → 落在任一可走区内才行。
 */
export function isWalkableTile(x: number, y: number): boolean {
  if (DOORS.some((d) => d.at.x === x && d.at.y === y)) return true;
  if (BLOCKED_RECTS.some((r) => inRect(r, x, y))) return false;
  return WALKABLE_RECTS.some((r) => inRect(r, x, y));
}

/** 世界格范围（供测试断言「区域不越界」） */
export const WORLD_TILES = {
  cols: WORLD_WIDTH / TILE,
  rows: WORLD_HEIGHT / TILE,
};

/** 四个区域的高度分界（世界像素），供小地图与绘制使用 */
export const REGION_BANDS = [
  { from: 0, to: 672, name: '院子' },
  { from: 672, to: 1344, name: '屋内' },
  { from: 1344, to: 2016, name: '邻居村' },
  { from: 2016, to: WORLD_HEIGHT, name: '河边' },
] as const;

/** 世界像素 → 格（与 FarmScene 的 gridOf 同一套换算） */
export function gridOfPixel(p: number): number {
  return Math.round((p - TILE / 2) / TILE);
}

/** 格中心的世界像素 */
export function tileCenter(g: number): number {
  return (g + 0.5) * TILE;
}

/** 供测试与绘制使用：农田网格占的世界像素范围 */
export const FARM_PIXEL_RECT = {
  x: ORIGIN_X,
  y: GRID_ORIGIN_Y,
  w: GRID_W,
  h: FARM_ROWS * TILE,
};

/** 世界尺寸（像素）。注意不是视口尺寸 —— 视口随窗口走，见 layout.ts */
export const WORLD = { w: WORLD_WIDTH, h: WORLD_HEIGHT };

/** @deprecated 用 WORLD 或 layout.ts 的 viewportWidth()/viewportHeight() */
export const VIEW = { w: VIEW_WIDTH, h: VIEW_HEIGHT };
