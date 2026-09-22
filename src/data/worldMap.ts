import { FARM_COLS, FARM_ROWS } from '../systems/farmSystem';
import { GRID_ORIGIN_Y, TILE, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT } from '../config';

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

/** 农田格 → 世界格的偏移（农田网格居中放置） */
export const GRID_W = FARM_COLS * TILE;
export const ORIGIN_X = (VIEW_WIDTH - GRID_W) / 2;
export const FARM_TILE_X = ORIGIN_X / TILE;
export const FARM_TILE_Y = GRID_ORIGIN_Y / TILE;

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

/** 三位邻居在村里的站位（各自家门口） */
export const NPC_SPOTS: ReadonlyArray<{ npcId: string; x: number; y: number }> = [
  { npcId: 'N01', x: 7, y: 47 },
  { npcId: 'N02', x: 16, y: 47 },
  { npcId: 'N03', x: 23, y: 47 },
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
export const YARD_RECT: Rect = { x1: 2, y1: 3, x2: 28, y2: 19 };
export const ROOM_RECT: Rect = { x1: 8, y1: 27, x2: 22, y2: 38 };
export const VILLAGE_RECT: Rect = { x1: 3, y1: 44, x2: 27, y2: 61 };
export const RIVERBANK_RECT: Rect = { x1: 3, y1: 65, x2: 27, y2: 74 };
/** 屋门前走廊（门垫所在那行） */
export const PORCH_RECT: Rect = { x1: 14, y1: 2, x2: 17, y2: 2 };
/** 河面：不可走，但可点击钓鱼 */
export const WATER_RECT: Rect = { x1: 5, y1: 75, x2: 25, y2: 80 };

const WALKABLE_RECTS: readonly Rect[] = [
  YARD_RECT,
  ROOM_RECT,
  VILLAGE_RECT,
  RIVERBANK_RECT,
  PORCH_RECT,
];

const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;

/** 某一格能不能站（门格单列放行；水面与区域之外都不行） */
export function isWalkableTile(x: number, y: number): boolean {
  if (DOORS.some((d) => d.at.x === x && d.at.y === y)) return true;
  return WALKABLE_RECTS.some((r) => inRect(r, x, y));
}

/** 世界格范围（供测试断言「区域不越界」） */
export const WORLD_TILES = {
  cols: VIEW_WIDTH / TILE,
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

/** 世界视口（相机可视范围的高度，供参考） */
export const VIEW = { w: VIEW_WIDTH, h: VIEW_HEIGHT };
