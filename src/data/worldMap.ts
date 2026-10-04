import { FARM_COLS, FARM_ROWS } from '../systems/farmSystem';
import { GRID_ORIGIN_Y, REGION_ROWS, TILE, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from '../config';

/**
 * 世界地图的**唯一**定义处（区域划分、区域矩形、门户、邻居站位、农田偏移）。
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

// ---------------------------------------------------------------------------
// 区域
// ---------------------------------------------------------------------------

/** 每个区域的高度（像素）= 一屏。见 config.ts 的 REGION_ROWS */
export const REGION_HEIGHT = REGION_ROWS * TILE;

export const REGION_IDS = ['yard', 'room', 'village', 'river'] as const;
export type RegionId = (typeof REGION_IDS)[number];

export interface RegionSpec {
  id: RegionId;
  name: string;
  /** 该区第一行的世界行号 */
  row: number;
  /** 该区顶部在世界里的像素 y */
  top: number;
}

/**
 * 四个区域 —— 上下相接，每个正好一屏。
 *
 * 为什么是四个而不是「一张大地图」：见 config.ts 里 WORLD_HEIGHT 的注释。
 * 一句话：拼接会让每一区都留下一段走不到的边，看起来像被隐形的墙挡住。
 */
export const REGIONS: Record<RegionId, RegionSpec> = {
  yard: { id: 'yard', name: '院子', row: 0, top: 0 },
  room: { id: 'room', name: '屋内', row: 20, top: 640 },
  village: { id: 'village', name: '邻居村', row: 40, top: 1280 },
  river: { id: 'river', name: '河边', row: 60, top: 1920 },
};

/** 遍历顺序（小地图与测试用它） */
export const REGION_ORDER: readonly RegionId[] = REGION_IDS;

/** 某一行属于哪个区域。每区恰好 20 行，因此一次整除即可 */
export function regionOfRow(row: number): RegionId {
  const clamped = Math.max(0, Math.min(REGION_IDS.length - 1, Math.floor(row / REGION_ROWS)));
  return REGION_IDS[clamped];
}

/** 某个世界像素 y 属于哪个区域 */
export function regionOfPixel(y: number): RegionId {
  return regionOfRow(Math.floor(y / TILE));
}

/** 区域顶部在世界里的像素 y */
export function regionTop(id: RegionId): number {
  return REGIONS[id].top;
}

/** 区域第一行的世界行号 */
export function regionFirstRow(id: RegionId): number {
  return REGIONS[id].row;
}

/**
 * 角色所在的世界像素 y 落在哪个区域。
 *
 * 只按纵向判定：四个区域是上下相接的条带，横向没有分区
 * （每一区都横跨整个世界宽度）。
 */
export function regionAtPlayer(py: number): RegionId {
  return regionOfPixel(py);
}

// ---------------------------------------------------------------------------
// 农田
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 区域矩形（全部用世界格坐标）
//
// 约定：**每个区域的可走区纵向铺满该区的 20 行** —— 这样玩家走到区域边界
// 就是走到屏幕的上/下边缘。横向铺满 50 列同理，相机会在两端被夹住。
// 唯一的例外是屋内的四面墙（房间本来就该有墙），以及被屋舍占据的格子。
// ---------------------------------------------------------------------------

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const COLS = WORLD_TILES_COLS - 1;

/** 院子：可走区**铺满整区**，横向铺满世界 */
export const YARD_RECT: Rect = { x1: 0, y1: 0, x2: COLS, y2: 19 };
/**
 * 屋内：四周留一圈墙（第 0/19 行、第 0/49 列）。
 *
 * 这是四个区域里唯一**不铺满**的一个，而且是有意的：室内本来就该有边界，
 * 四面墙就是「这个房间有多大」的答案。铺满反而会让玩家觉得在露天。
 */
export const ROOM_RECT: Rect = { x1: 1, y1: 21, x2: COLS - 1, y2: 38 };
/** 邻居村：铺满整区，被三座村屋占掉的格子另由 BLOCKED_RECTS 挖掉 */
export const VILLAGE_RECT: Rect = { x1: 0, y1: 40, x2: COLS, y2: 59 };
/** 河岸（含东侧码头）：铺满整区 */
export const RIVERBANK_RECT: Rect = { x1: 0, y1: 60, x2: COLS, y2: 69 };
/** 屋门前走廊（门垫所在那行） */
export const PORCH_RECT: Rect = { x1: 14, y1: 2, x2: 17, y2: 2 };
/** 河面：不可走，但可点击钓鱼。占据河边区域的下半屏 */
export const WATER_RECT: Rect = { x1: 0, y1: 70, x2: COLS, y2: 79 };

/**
 * 各区块——「这块地是干什么的」在代码里可查，而不是靠一堆 px 数字去猜。
 * 它们不是独立的可走区，都落在上面几个矩形之内。区域语义见《游戏设定》第六、八章。
 */
export const ORCHARD_RECT: Rect = { x1: 31, y1: 4, x2: 40, y2: 12 }; // 果园（院子东）
export const COOP_RECT: Rect = { x1: 31, y1: 14, x2: 38, y2: 19 }; // 鸡舍外的空地
export const WORKSHOP_RECT: Rect = { x1: 41, y1: 14, x2: 47, y2: 19 }; // 晒场 / 作坊
export const WOODS_RECT: Rect = { x1: 30, y1: 41, x2: 44, y2: 54 }; // 林间采集地（村东）
export const MARKET_RECT: Rect = { x1: 30, y1: 55, x2: 44, y2: 58 }; // 集市（风景）
export const DOCK_RECT: Rect = { x1: 30, y1: 63, x2: 40, y2: 69 }; // 渡口（河岸东）
/**
 * 树林（2026-10-04）：村子东侧，紧挨林间。
 *
 * 为什么单独开一块而不是让玩家去清院子里的枯枝：
 * 枯枝在农田里只占 10%，一格一根、清完就没了，玩家往往根本遇不到
 * （连着两轮反馈「看不见枯木 / 没有获取木材的方式」）。而「砍树得木头」
 * 是所有人都会联想到的获取方式 —— 把意图明确的资源放在一个明确的地方，
 * 比指望玩家在满地杂物里认出哪一种能用更可靠。
 *
 * 位置选在村子东侧而不是新开第五个区域：村子区域（40–59 行）东边
 * 只有林间占了 30–44 列，45–49 列一直空着，且与林间连成一片林子，
 * 语义上也说得通（林间捡菌、树林伐木）。
 */
export const GROVE_RECT: Rect = { x1: 45, y1: 42, x2: 49, y2: 57 };

const WALKABLE_RECTS: readonly Rect[] = [
  YARD_RECT,
  ROOM_RECT,
  VILLAGE_RECT,
  RIVERBANK_RECT,
  PORCH_RECT,
];

/** 自家农舍的占地：屋宽 112、高 100，底面在 y=118 → 格 13..16、0..3 */
const HOME_BLOCK: Rect = { x1: 13, y1: 0, x2: 16, y2: 3 };

/**
 * 村屋的横向位置（地格）。
 *
 * 屋与 NPC 都按它定位，避免两处各写一个数 —— 一旦对不上，
 * 表现是「人站在自家墙外」，而这种偏差在画面上很难一眼看出来。
 * 定义在这里（而不是门户那一节）是因为下面的阻挡矩形要在模块初始化时就用到它，
 * 放到后面会踩 const 的暂时性死区。
 */
export const NPC_HOUSE_COLUMNS: readonly number[] = [7, 16, 23];

/** 村屋占用的行：房子高 100、底面在 y=1396 → 格 40..43 */
const VILLAGE_HOUSE_ROWS = { y1: 40, y2: 43 };

/**
 * 可走区里要**挖掉的洞**：屋舍本体。
 *
 * 户外各区的可走范围已经铺到区域边界（这是「走到屏幕边缘」的前提），
 * 而自家农舍与三座村屋正好压在这些格子上面。不加这层阻挡，
 * 角色会从屋顶直接穿过去 —— 那在视觉上比「走不到边缘」更糟。
 *
 * 村屋的宽度按「格中心落在屋身之内」来定：房子宽 112 px（3.5 格），
 * 这里取 houseX±2（5 格宽）略宽于实际 —— 宁可多挡一格，也不要穿模。
 * 两屋之间因此仍有 4 格空隙，玩家可以从旁边绕到区域最北那行。
 */
const BLOCKED_RECTS: readonly Rect[] = [
  HOME_BLOCK,
  ...NPC_HOUSE_COLUMNS.map((hx) => ({ x1: hx - 2, y1: VILLAGE_HOUSE_ROWS.y1, x2: hx + 2, y2: VILLAGE_HOUSE_ROWS.y2 })),
];

const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;

/**
 * 某一格能不能站。
 * 判定顺序：门格单列放行 → 屋舍挡住的不行 → 落在任一可走区内才行。
 */
export function isWalkableTile(x: number, y: number): boolean {
  if (DOORS.some((d) => d.at.x === x && d.at.y === y)) return true;
  if (BLOCKED_RECTS.some((r) => inRect(r, x, y))) return false;
  return WALKABLE_RECTS.some((r) => inRect(r, x, y));
}

// ---------------------------------------------------------------------------
// 门户与邻居
// ---------------------------------------------------------------------------

/** 自家屋门前的门垫（院子顶部中央、农舍正下方），右键点它进屋 */
export const DOOR_YARD = { x: 16, y: 2 };
/** 屋内北墙的门（屋内区域的第 0 行），走到这里出门 */
export const DOOR_ROOM = { x: 16, y: REGIONS.room.row };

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
 *
 * 重排到「一屏一区」之后，落点全部改成**新区划里的对应格**。
 * 落点必须可走，否则传送过去就卡住 —— worldMap.test.ts 有断言守着。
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
  // 院子 ↔ 村子：村口路牌在院子西南，另一头落在三座村屋前方的村道上。
  // ⚠️ 落点特意避开 (14,44) —— 那是「回院子」路牌的触发格，
  // 落点若与它重合，玩家一落地就会被立刻再传送一次（测试里有一条守着）
  { at: { x: 4, y: 17 }, to: { x: 14, y: 46 }, face: 'down', msg: '走到村里了。邻居们都在各自门口' },
  { at: { x: 14, y: 44 }, to: { x: 4, y: 18 }, face: 'down', msg: '回到自家院子' },
  // 村子 ↔ 河边
  { at: { x: 26, y: 56 }, to: { x: 14, y: 64 }, face: 'down', msg: '来到河边。带上鱼竿和鱼饵' },
  { at: { x: 4, y: 64 }, to: { x: 25, y: 56 }, face: 'left', msg: '回到村里' },
];

/** 村屋底面在世界像素里的 y。屋与 NPC 都按它定位 */
export const VILLAGE_HOUSE_BASE_Y = 1396;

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
 * y = 43：门洞所在的格。注意它**本身被村屋的阻挡覆盖**，
 * 玩家站在第 44 行与它相邻 —— 走不进屋，也就不存在穿模。
 */
export const NPC_SPOTS: ReadonlyArray<NpcSpot> = [
  { npcId: 'N01', x: 7, y: 43, houseX: 7 },
  { npcId: 'N02', x: 16, y: 43, houseX: 16 },
  { npcId: 'N03', x: 23, y: 43, houseX: 23 },
];

// ---------------------------------------------------------------------------
// 杂项
// ---------------------------------------------------------------------------

/** 世界格范围（供测试断言「区域不越界」） */
export const WORLD_TILES = {
  cols: WORLD_WIDTH / TILE,
  rows: WORLD_HEIGHT / TILE,
};

/** 四个区域在世界里的纵向分界，供小地图与绘制使用 */
export const REGION_BANDS = REGION_ORDER.map((id) => ({
  id,
  name: REGIONS[id].name,
  from: REGIONS[id].top,
  to: REGIONS[id].top + REGION_HEIGHT,
}));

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
