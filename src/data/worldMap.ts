import { FARM_COLS, FARM_ROWS, FIELD_COLS, FIELD_ROWS } from '../systems/farmSystem';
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

export const REGION_IDS = ['yard', 'room', 'village', 'river', 'n1', 'n2', 'n3', 'field', 'cave'] as const;
export type RegionId = (typeof REGION_IDS)[number];

/** 室内区域：自家屋内、三间邻居室内与矿洞。室内隐藏户外工具条、脚步声/门音效按室内处理。 */
export const INTERIOR_REGION_IDS: readonly RegionId[] = ['room', 'n1', 'n2', 'n3', 'cave'];

export interface RegionSpec {
  id: RegionId;
  name: string;
  /** 该区第一行的世界行号 */
  row: number;
  /** 该区顶部在世界里的像素 y */
  top: number;
}

/**
 * 九个区域 —— 上下相接，每个正好一屏。
 *
 * 为什么是「一屏一区」而不是「一张大地图」：见 config.ts 里 WORLD_HEIGHT 的注释。
 * 一句话：拼接会让每一区都留下一段走不到的边，看起来像被隐形的墙挡住。
 *
 * n1/n2/n3 是三座村屋各自的室内，从邻居村对应门口的门格进入；与自家屋内
 * （room）同属室内模型：四周留一圈墙，可走区比本区小一圈。
 *
 * field（2026-11-21 追加）：专门的农田屏，只种玉米/小麦/高粱这类大田作物。
 * cave（2026-11-21 追加）：村西洞口走进去的小矿洞，与室内同模型，四周岩壁围合。
 * 追加在世界末尾而不是插在中间，是为了**一格都不动**既有区域的行号 ——
 * 院子/屋内/村/河边/三座村屋/农田的坐标与门户早已验证过，整体下移会大面积失效。
 */
export const REGIONS: Record<RegionId, RegionSpec> = {
  yard: { id: 'yard', name: '院子', row: 0, top: 0 },
  room: { id: 'room', name: '屋内', row: 20, top: 640 },
  village: { id: 'village', name: '邻居村', row: 40, top: 1280 },
  river: { id: 'river', name: '河边', row: 60, top: 1920 },
  n1: { id: 'n1', name: '陈伯家', row: 80, top: 2560 },
  n2: { id: 'n2', name: '阿云家', row: 100, top: 3200 },
  n3: { id: 'n3', name: '小满家', row: 120, top: 3840 },
  field: { id: 'field', name: '农田', row: 140, top: 4480 },
  cave: { id: 'cave', name: '矿洞', row: 160, top: 5120 },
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
 * 它是**农田在原始 960 宽版面上的基准位置**。2026-11-24 院子西侧畜棚区改造时，
 * 农田从 x5 整体向东让出 4 格（`YARD_WEST_BARN_SHIFT`），为三座棚和投喂走道腾出 x0..8。
 * 农舍、门垫与村口路牌都保持原坐标，因此只动这一处，不让门与门垫错位。
 */
export const GRID_W = FARM_COLS * TILE;
/** 农田向东让出的列数；让出的 x0..8 作为院子西侧畜棚区 */
export const YARD_WEST_BARN_SHIFT = 4;
export const YARD_WEST_BARN_COLS = 9;
export const ORIGIN_X = (VIEW_WIDTH - GRID_W) / 2 + YARD_WEST_BARN_SHIFT * TILE;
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
 * 屋内：四周留一圈墙（第 0/19 行、第 0 列与东侧收口列）。
 *
 * 2026-11-25 收窄（方案①）：旧可走区横向铺满 100 列，2 倍放大下约 6.7 屏宽，
 * 20 余件家具平均每屏 1.7 件，走到哪都是「一两件 + 大片地板」。现把可走区
 * 横向收进 1..37 列（37 格 ≈1184px，约 2.5 屏），现有家具铺满 2–3 屏；
 * 房间右侧超出列数在绘制层压成墙色背景（与矿洞小室同一模型），不可走。
 * 纵向墙圈不变：可走区仍是 [row+1, row+18]。
 */
export const ROOM_RECT: Rect = { x1: 1, y1: 21, x2: 37, y2: 38 };
/** 邻居村：铺满整区，被三座村屋占掉的格子另由 BLOCKED_RECTS 挖掉 */
export const VILLAGE_RECT: Rect = { x1: 0, y1: 40, x2: COLS, y2: 59 };
/** 河岸（含东侧码头）：铺满整区 */
export const RIVERBANK_RECT: Rect = { x1: 0, y1: 60, x2: COLS, y2: 69 };
/**
 * 三间邻居室内：与自家屋内同模型 —— 四周留一圈墙，可走区比本区小一圈。
 * 2026-11-25 随自家屋一并收窄到 1..37 列（见 ROOM_RECT 注释）。
 * 分别对应 N01 陈伯 / N02 阿云 / N03 小满，门户见 DOORS。
 */
export const NEIGHBOR_ROOM_RECTS: readonly Rect[] = [
  { x1: 1, y1: 81, x2: 37, y2: 98 }, // n1 陈伯家
  { x1: 1, y1: 101, x2: 37, y2: 118 }, // n2 阿云家
  { x1: 1, y1: 121, x2: 37, y2: 138 }, // n3 小满家
];
/** 屋门前走廊（门垫所在那行） */
export const PORCH_RECT: Rect = { x1: 14, y1: 2, x2: 17, y2: 2 };
/** 河面：不可走，但可点击钓鱼。占据河边区域的下半屏 */
export const WATER_RECT: Rect = { x1: 0, y1: 70, x2: COLS, y2: 79 };

/**
 * 各区块——「这块地是干什么的」在代码里可查，而不是靠一堆 px 数字去猜。
 * 它们不是独立的可走区，都落在上面几个矩形之内。区域语义见《游戏设定》第六、八章。
 */
export const ORCHARD_RECT: Rect = { x1: 31, y1: 4, x2: 40, y2: 12 }; // 果园（院子东）
export const WORKSHOP_RECT: Rect = { x1: 41, y1: 14, x2: 47, y2: 19 }; // 晒场 / 作坊

/**
 * 院子西侧畜棚区（2026-11-24 从村东迁回）。
 *
 * 农田整体向东让出 4 格后，院子西侧 x0..8 成为独立的畜棚场：
 * 三座棚沿世界西缘上下排开（屋身 x1..4），东侧 x5..8 留投喂/收蛋走道；
 * 鸡 / 猪 / 牛的立绘、蛋窝（封顶 10）和公共食槽都在这一片里。
 * 这里只定义「区域语义」，可走判定仍沿用 YARD_RECT，棚体本身见 LIVESTOCK_BARN_RECTS。
 */
export const LIVESTOCK_RECT: Rect = { x1: 0, y1: 1, x2: 8, y2: 19 };

/**
 * 三座棚的屋身阻挡（x1..4，分别占第 4..6 / 8..11 / 12..15 行）。
 *
 * 128×112 的 AI 棚体图按 1:1 落地、底边对齐 `(baseRow+1)*TILE`；
 * 这里取 4 格宽，与屋身外沿对齐，与村屋同一口径「宁可多挡一格，也不要穿模」。
 * 西侧 x0 留一条贴世界边缘的窄道，东侧 x5..8 留主走道，玩家可以从棚前依次走到鸡窝、食槽和猪牛跟前。
 * 村口不在这片场内（2026-11-29 挪到院子南口池塘西侧 (12,17)），畜棚场不再圈住去村里的门。
 */
export const LIVESTOCK_BARN_RECTS: readonly Rect[] = [
  { x1: 1, y1: 4, x2: 4, y2: 6 },
  { x1: 1, y1: 8, x2: 4, y2: 11 },
  { x1: 1, y1: 12, x2: 4, y2: 15 },
];

/**
 * 畜棚场围栏的小门（阶段 3）：东缘 x8 列是一道碰撞围栏，玩家只能从这格进出；
 * 位置在公共食槽 (7,9) 南侧，进门即到槽边，方便投喂与收蛋。
 */
export const LIVESTOCK_PEN_GATE = { x: 8, y: 10 } as const;

/**
 * 东缘围栏上必须放行的格子：小门 + 两个压在 x8 列的鸡窝（(8,5)/(8,6)）。
 * 窝位来自 facilities.coop 的 visual.spots，这里单列出来避免围栏把收蛋位拦死。
 */
const LIVESTOCK_PEN_OPEN_CELLS: readonly Readonly<{ x: number; y: number }>[] = [
  LIVESTOCK_PEN_GATE,
  { x: 8, y: 5 },
  { x: 8, y: 6 },
];
/**
 * 树林（2026-10-04 合并）：村东唯一的一片林子。
 *
 * 原来是两块 ——「林间」（30–44 列，捡菌）与「树林」（45–49 列，伐木），
 * 中间只隔一列、地面色还刻意压深以示「这片要砍、那片进去捡」。
 * 试玩反馈是**分不清**：玩家在「林间」捡了蘑菇、又以为「树林」是另一个地方，
 * 而两者的操作方式（走过去、点、拿走）完全一样。
 *
 * 合成一片之后：
 *  - 走路不再有「我到底换没换地方」这个疑问
 *  - 「林子里能捡菌、也能伐木」这件事在同一处就成立
 *  - 牌子只需要一块，写清楚两种产出与各自的工具
 *
 * 范围取两块的外包（30–49 列 / 41–57 行），中间那道分界的深色地面一并去掉。
 */
export const WOODS_RECT: Rect = { x1: 30, y1: 41, x2: 49, y2: 57 };
/** 村东预留空地：泥地底色块 */
export const VILLAGE_STALL_RECT: Rect = { x1: 30, y1: 55, x2: 44, y2: 58 };
export const DOCK_RECT: Rect = { x1: 30, y1: 63, x2: 40, y2: 69 }; // 渡口（河岸东）
// 矿洞（2026-11-21）：村西碎石场。
export const MINE_RECT: Rect = { x1: 3, y1: 50, x2: 12, y2: 58 };

/**
 * 农田屏（2026-11-21）：独立一屏，只种玉米/小麦/高粱。
 *
 * 可走区从第 141 行起 —— 农田北口的院门开在第 141 行（门格单列放行），
 * 第 140 行留作树篱，门扇上半截才不会被相机顶边裁掉。
 */
export const FIELD_RECT: Rect = { x1: 0, y1: 141, x2: COLS, y2: 159 };

/** 农田田块在世界格里的原点（左上角）。16×8 格，门正下方，横向居中 */
export const FIELD_PLOT_TILE = { x: 10, y: 144 };

/** 农田田块的世界像素范围（FarmScene 的绘制与点选都按它换算） */
export const FIELD_PIXEL_RECT = {
  x: FIELD_PLOT_TILE.x * TILE,
  y: FIELD_PLOT_TILE.y * TILE,
  w: FIELD_COLS * TILE,
  h: FIELD_ROWS * TILE,
};

/**
 * 矿洞室内（2026-11-21 追加第 9 区；2026-11-22 收窄为封闭小室）：
 * 不再铺满整区宽，而是一间四周岩壁围合的小室，可走区只占本区居中偏左一段。
 * 洞口门格开在北墙首行（160 行），由门格特判放行。
 */
export const CAVE_RECT: Rect = { x1: 3, y1: 161, x2: 18, y2: 178 };

/**
 * 院子北口通往农田的那扇门（门洞格 / 门前格）。
 *
 * 2026-11-21 第二轮：从第 0 行挪到第 1 行 —— 门扇是「门槛之上 40px」，
 * 开在第 0 行时上半扇会被相机顶边裁掉；退一格整扇门才完整可见。
 */
export const YARD_FIELD_GATE = { x: 18, y: 1 };
/** 农田屏北口回院子的那扇门（同理退到第 141 行，整扇可见） */
export const FIELD_GATE = { x: 18, y: 141 };


const WALKABLE_RECTS: readonly Rect[] = [
  YARD_RECT,
  ROOM_RECT,
  VILLAGE_RECT,
  RIVERBANK_RECT,
  PORCH_RECT,
  ...NEIGHBOR_ROOM_RECTS,
  FIELD_RECT,
  CAVE_RECT,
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
  ...LIVESTOCK_BARN_RECTS,
];

const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;

/**
 * 某一格能不能站。
 * 判定顺序：门格单列放行 → 屋舍/畜棚挡住的不行 → 落在任一可走区内才行。
 */
export function isWalkableTile(x: number, y: number): boolean {
  if (DOORS.some((d) => d.at.x === x && d.at.y === y)) return true;
  if (BLOCKED_RECTS.some((r) => inRect(r, x, y))) return false;
  // 畜棚场东缘围栏（阶段 3）：x8 列除小门与两个鸡窝格外一律拦下，玩家只从小门进出。
  // 棚前走道 x5..7 仍在栏内，进门后可依次走到鸡窝、食槽与猪牛跟前。
  if (
    x === LIVESTOCK_RECT.x2 &&
    y >= LIVESTOCK_RECT.y1 &&
    y <= LIVESTOCK_RECT.y2 &&
    !LIVESTOCK_PEN_OPEN_CELLS.some((c) => c.x === x && c.y === y)
  ) {
    return false;
  }
  return WALKABLE_RECTS.some((r) => inRect(r, x, y));
}

// ---------------------------------------------------------------------------
// 门户与邻居
// ---------------------------------------------------------------------------

/**
 * 自家屋的门洞格 —— 屋身最下面那一格，门就开在这里（2026-11-20 重排）。
 *
 * 旧值是 (16,2)：那一格整块压在屋身贴图里，门垫画上去会被房子盖住，
 * 玩家其实**看不见自己要跨过什么**，走上去就被传走（试玩里的「踩地毯」）。
 * 改到 (15,3) 之后：格子在屋身下沿，正好落在门洞底下，人走到门前那一格
 * 朝门里推，门开了才进得去。横向也顺手对齐了 —— (15,3) 的中心 x=496
 * 与屋身贴图（已右移 16px）的门洞中心重合。
 */
export const DOOR_YARD = { x: 15, y: 3 };
/** 屋内北墙的门（屋内区域的第 0 行），走到这里出门 */
export const DOOR_ROOM = { x: 16, y: REGIONS.room.row };

export interface DoorSpec {
  /** 门洞格：跨进这一格就换图（怎么才算「跨进」由 data/portals.ts 定义） */
  at: { x: number; y: number };
  /** 到达格 */
  to: { x: number; y: number };
  face: 'up' | 'down' | 'left' | 'right';
  /** 到达时给玩家的一句话 */
  msg: string;
}

/**
 * 门户表 —— **拓扑表**：从哪一格穿到哪一格、落地朝哪边、说一句话。
 *
 * 「什么时候算穿过去」不在本表（2026-11-20 改）：
 * 旧规则是「站上 at 格立刻切图」，路过就会被弹走；现在由 `data/portals.ts`
 * 定义 —— 门要「朝门里推、门开了才进」，区域出口要「顶住边界朝外推」。
 * 本表只保留 at 格的另一层含义：它是**门洞格**，`isWalkableTile` 靠它
 * 把门洞从屋身/墙的阻挡里挖出来。
 *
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
  // 院子 ↔ 村子：村口在院子的南口，另一头落在三座村屋前方的村道上。
  // 「回院子」在**两座村屋之间的空档**（10..13 列）而不是原先的 14 列：
  // 14 列正好被阿云家的屋身（14..18 列、40..43 行）堵住，玩家顶到第 44 行
  // 就撞墙，永远够不到区域边界 —— 改成「顶边界才出去」之后那里就再也出不去。
  // 2026-11-29：村口从西侧 (4,17) 挪到池塘西侧草地 (12,17) —— 旧格落在
  // 西侧畜棚场 x0..8 之内，玩家看起来像「去村里的门被圈在牲畜圈里」。
  { at: { x: 12, y: 17 }, to: { x: 14, y: 46 }, face: 'down', msg: '走到村里了。邻居们都在各自门口' },
  { at: { x: 11, y: 44 }, to: { x: 12, y: 18 }, face: 'down', msg: '回到自家院子' },
  // 村子 ↔ 河边
  { at: { x: 26, y: 56 }, to: { x: 14, y: 64 }, face: 'down', msg: '来到河边。带上鱼竿和鱼饵' },
  { at: { x: 4, y: 64 }, to: { x: 25, y: 56 }, face: 'left', msg: '回到村里' },
  // 村屋 ↔ 各自室内（双向）。进门触发格在屋前走道第 44 行；室内门格开在北墙首行。
  // 落点特意落在第 46 行，避开各家门口的门户格（玩家一落地就站在门槛上
  // 会被第二次判定接管，是这个项目踩过的老坑）。
  { at: { x: 7, y: 44 }, to: { x: 7, y: REGIONS.n1.row + 2 }, face: 'down', msg: '走进陈伯家' },
  { at: { x: 7, y: REGIONS.n1.row }, to: { x: 7, y: 46 }, face: 'down', msg: '从陈伯家出来' },
  { at: { x: 16, y: 44 }, to: { x: 16, y: REGIONS.n2.row + 2 }, face: 'down', msg: '走进阿云家' },
  { at: { x: 16, y: REGIONS.n2.row }, to: { x: 16, y: 46 }, face: 'down', msg: '从阿云家出来' },
  { at: { x: 23, y: 44 }, to: { x: 23, y: REGIONS.n3.row + 2 }, face: 'down', msg: '走进小满家' },
  { at: { x: 23, y: REGIONS.n3.row }, to: { x: 23, y: 46 }, face: 'down', msg: '从小满家出来' },
  // 院子 ↔ 农田（2026-11-21）：两扇都开在各自屏的北口，与全地图「门在北、朝上推」一致。
  // 落点取 +2 行，避开门口那格，避免落地即被第二次判定接管（老坑，见上）。
  {
    at: YARD_FIELD_GATE,
    to: { x: FIELD_GATE.x, y: FIELD_GATE.y + 2 },
    face: 'down',
    msg: '来到农田。玉米、小麦、高粱都种在这片大田里',
  },
  {
    at: FIELD_GATE,
    to: { x: YARD_FIELD_GATE.x, y: YARD_FIELD_GATE.y + 2 },
    face: 'down',
    msg: '回到院子。菜畦就在南边',
  },
  // 村西洞口 ↔ 矿洞室内（2026-11-21）。洞口开在村西山坡，门格在洞口那一格；
  // 洞内门格开在北墙首行，落点 +2 行避开门槛格（落地即被二次判定的老坑）。
  {
    at: { x: 8, y: 51 },
    to: { x: 8, y: REGIONS.cave.row + 2 },
    face: 'down',
    msg: '钻进矿洞。洞里的矿石可以反复敲，今天还有开采次数',
  },
  {
    at: { x: 8, y: REGIONS.cave.row },
    to: { x: 8, y: 53 },
    face: 'down',
    msg: '从矿洞出来，回到村西山坡',
  },
];

/** 村屋底面在世界像素里的 y。屋与 NPC 都按它定位 */
export const VILLAGE_HOUSE_BASE_Y = 1396;

/**
 * 村道告示板：纵向土路西侧一格，进村后沿村道向南两步即到。
 * 板子不阻挡走位；点击时要求玩家站在本格或相邻格。
 */
export const QUEST_BOARD = { x: 12, y: 47 } as const;

/**
 * 自家门口出货箱：农舍东墙外侧一格，出门右转即到。
 * 只占装饰层、不阻挡走位；点击时要求玩家站在本格或相邻格。
 */
export const DELIVERY_BOX = { x: 17, y: 2 } as const;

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

/**
 * 日程把 NPC 排到「非自家」地点时的站位格（村道 / 院门口）。
 *
 * 键是 npcId，值是 locationId → 格坐标；没登记的 locationId 回落到自家门洞
 * （即 NPC_SPOTS 的原地），因此排班表可以先只写少数几个外出地点。
 * 格坐标用格子中心落点，与玩家走位同一套网格。
 */
export const NPC_SCHEDULE_SPOTS: Readonly<Record<string, Readonly<Record<string, { x: number; y: number }>>>> = {
  // 陈伯中午在村口晒太阳（自家门左侧两格）；在家时落自家屋内南侧空地
  N01: { village: { x: 11, y: 45 }, n1: { x: 11, y: 95 } },
  // 阿云晴天的货摊摆在自家门右侧两格；雨天收摊回屋
  N02: { village: { x: 18, y: 45 }, n2: { x: 13, y: 115 } },
  // 小满傍晚跑到你家院门口；其余时间在自家屋内
  N03: { yard: { x: 17, y: 4 }, n3: { x: 19, y: 135 } },
};

/**
 * 三间邻居室内的绘制配置：与 NPC_SPOTS 顺序一一对应（N01→n1 …）。
 * 场景绘制按它逐间画墙、地板、家具与门格；门的双向传送见 DOORS。
 */
export const NEIGHBOR_ROOMS: ReadonlyArray<{
  regionId: RegionId;
  npcId: string;
  houseX: number;
  rect: Rect;
}> = NPC_SPOTS.map((spot, i) => ({
  regionId: ['n1', 'n2', 'n3'][i] as RegionId,
  npcId: spot.npcId,
  houseX: spot.houseX,
  rect: NEIGHBOR_ROOM_RECTS[i],
}));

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

/**
 * 某格是否落在任一屋内（自家屋 / 邻居屋 / 矿洞）。
 * 供脚步声材质与门进/出方向判定；纯几何，不依赖场景状态。
 */
export function isInteriorCell(x: number, y: number): boolean {
  if (inRect(ROOM_RECT, x, y)) return true;
  if (NEIGHBOR_ROOMS.some((n) => inRect(n.rect, x, y))) return true;
  if (inRect(CAVE_RECT, x, y)) return true;
  return false;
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
