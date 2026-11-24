import { describe, expect, it } from 'vitest';

import { PLAYER_SPAWN } from '../src/session';
import { FARM_COLS, FARM_ROWS } from '../src/systems/farmSystem';
import { GRID_ORIGIN_Y, REGION_ROWS, TILE, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from '../src/config';
import { FACILITIES } from '../src/data/facilities';
import {
  COOP_RECT,
  COOP_GATE,
  CAVE_RECT,
  DOCK_RECT,
  DOORS,
  DOOR_ROOM,
  DOOR_YARD,
  FARM_PIXEL_RECT,
  FARM_TILE_X,
  FARM_TILE_Y,
  FIELD_GATE,
  FIELD_PIXEL_RECT,
  YARD_FIELD_GATE,
  MARKET_RECT,
  MARKET_STALL_RECT,
  VILLAGE_STALL_RECT,
  NEIGHBOR_ROOM_RECTS,
  NPC_SPOTS,
  ORCHARD_RECT,
  ORIGIN_X,
  REGION_BANDS,
  REGION_HEIGHT,
  REGION_ORDER,
  REGIONS,
  RIVERBANK_RECT,
  ROOM_RECT,
  STAGE_RECT,
  VILLAGE_RECT,
  WATER_RECT,
  WOODS_RECT,
  WORKSHOP_RECT,
  WORLD_TILES,
  YARD_RECT,
  gridOfPixel,
  isWalkableTile,
  regionAtPlayer,
  regionOfRow,
  tileCenter,
} from '../src/data/worldMap';

/**
 * 世界地图的骨架约束。
 *
 * 这个文件的存在理由是一次**真实事故**：TILE 从 48 改到 32 时，地图里几乎所有
 * 坐标都换算过去了，唯独漏掉 session 里的出生点 —— 结果人物出生在墙里，
 * 一步都动不了，而当时所有测试都是绿的（没有任何断言把「出生点」和
 * 「可走区」绑在一起）。
 *
 * 所以这里测的不是「某个数字等于多少」，而是**几条必须永远成立的关系**：
 *   - 出生点可走；
 *   - 每个门户的触发格与落点格都可走（落点不可走 = 传送过去就卡死）；
 *   - 区域不越界、农田落在世界内、区域分界与世界高度自洽。
 * 以后谁再改坐标体系，这些约束会立刻把问题指出来。
 */

const rects: Record<string, { x1: number; y1: number; x2: number; y2: number }> = {
  院子: YARD_RECT,
  屋内: ROOM_RECT,
  邻居村: VILLAGE_RECT,
  河岸: RIVERBANK_RECT,
};
const neighborRectNames = ['陈伯家', '阿云家', '小满家'] as const;
NEIGHBOR_ROOM_RECTS.forEach((r, i) => {
  rects[neighborRectNames[i]] = r;
});

describe('世界骨架 —— 关键位置必须可走', () => {
  it('出生点可走（改坐标体系时最容易漏的一条）', () => {
    expect(
      isWalkableTile(PLAYER_SPAWN.x, PLAYER_SPAWN.y),
      `出生点 (${PLAYER_SPAWN.x}, ${PLAYER_SPAWN.y}) 落在可走区之外 —— 人物会一步都动不了`,
    ).toBe(true);
  });

  it('每个门户的触发格可走（走不到就点不着）', () => {
    for (const d of DOORS) {
      expect(
        isWalkableTile(d.at.x, d.at.y),
        `门户触发格 (${d.at.x}, ${d.at.y}) 不可走`,
      ).toBe(true);
    }
  });

  it('每个门户的落点格可走（落点不可走 = 传送过去就卡死）', () => {
    for (const d of DOORS) {
      expect(
        isWalkableTile(d.to.x, d.to.y),
        `门户落点 (${d.to.x}, ${d.to.y}) 不可走`,
      ).toBe(true);
    }
  });

  it('落点不落在任何门户的触发格上（否则落地就被再次传送）', () => {
    for (const d of DOORS) {
      const ontoAnotherDoor = DOORS.some((o) => o.at.x === d.to.x && o.at.y === d.to.y);
      expect(ontoAnotherDoor, `落点 (${d.to.x}, ${d.to.y}) 正好是另一个门户的触发格`).toBe(false);
    }
  });

  it('每位邻居的家门口都有可走的格（否则玩家走不到他跟前说话）', () => {
    // 邻居本人站在**门洞里**（那一格不可走，人也走不进屋），
    // 因此守的不是「站位可走」而是「站位的邻格可走」——
    // 交互判定允许一格距离，玩家站在门前那一行就能交谈。
    for (const spot of NPC_SPOTS) {
      const neighbours: Array<[number, number]> = [
        [spot.x, spot.y + 1],
        [spot.x, spot.y - 1],
        [spot.x - 1, spot.y],
        [spot.x + 1, spot.y],
      ];
      const reachable = neighbours.filter(([x, y]) => isWalkableTile(x, y));
      expect(reachable.length, `邻居 ${spot.npcId} 家门口没有可站的格`).toBeGreaterThan(0);
    }
  });

  it('房子本体不可走（不然角色会从屋顶穿过去）', () => {
    // 自家农舍压在院子的北侧几行上，而院子现在铺到了世界第 0 行 ——
    // 不加这层阻挡，角色会直接穿屋而过
    expect(isWalkableTile(14, 1), '自家农舍的格子不该可走').toBe(false);
    // 但门口那一格是门户触发点，必须放行（否则进不去屋）
    expect(isWalkableTile(DOOR_YARD.x, DOOR_YARD.y)).toBe(true);
    // 村屋所在的那几行（第 40–43 行）也已从可走区内移除
    expect(isWalkableTile(7, 43), '村屋所在格不该可走').toBe(false);
    expect(isWalkableTile(7, 44), '村屋门前那一行应当可走').toBe(true);
    // 村屋之间留有空隙 —— 玩家可以从旁边绕到这一屏的最北那一行
    expect(isWalkableTile(11, 40), '村屋之间应当能走到区域最北行').toBe(true);
  });

  it('户外三区横向铺满整个世界 —— 这样才走得到屏幕边缘', () => {
    // 「人物走不到屏幕的边缘」的修法：相机贴住世界边界后被夹住，
    // 角色还能往外走多远，取决于可走区离世界边界还有多少格。
    const lastCol = WORLD_TILES.cols - 1;
    for (const [name, r] of [
      ['院子', YARD_RECT],
      ['邻居村', VILLAGE_RECT],
      ['河岸', RIVERBANK_RECT],
    ] as const) {
      expect(r.x1, `${name} 没铺到世界左边界`).toBe(0);
      expect(r.x2, `${name} 没铺到世界右边界`).toBe(lastCol);
    }
    // 院子还要向上铺到第 0 行（世界最北），否则往上走也会提前停住
    expect(YARD_RECT.y1).toBe(0);
    // 端点确实可走（房子挡住的那几列除外）
    expect(isWalkableTile(0, 10)).toBe(true);
    expect(isWalkableTile(lastCol, 10)).toBe(true);
  });
});

describe('世界骨架 —— 范围与自洽', () => {
  it('所有可走区域都落在世界范围内', () => {
    for (const [name, r] of Object.entries(rects)) {
      expect(r.x1, `${name} 左边界越界`).toBeGreaterThanOrEqual(0);
      expect(r.y1, `${name} 上边界越界`).toBeGreaterThanOrEqual(0);
      expect(r.x2, `${name} 右边界越界`).toBeLessThan(WORLD_TILES.cols);
      expect(r.y2, `${name} 下边界越界`).toBeLessThan(WORLD_TILES.rows);
      expect(r.x1).toBeLessThanOrEqual(r.x2);
      expect(r.y1).toBeLessThanOrEqual(r.y2);
    }
  });

  it('农田网格落在世界内，且起点是整格（否则地块与格线会错开半格）', () => {
    expect(Number.isInteger(FARM_TILE_X)).toBe(true);
    expect(Number.isInteger(FARM_TILE_Y)).toBe(true);
    expect(FARM_TILE_X).toBeGreaterThanOrEqual(0);
    // 农田最右一格仍在世界内
    expect(FARM_TILE_X + FARM_COLS).toBeLessThanOrEqual(WORLD_TILES.cols);
    expect(FARM_TILE_Y + FARM_ROWS).toBeLessThanOrEqual(WORLD_TILES.rows);
    expect(FARM_PIXEL_RECT.x).toBe(ORIGIN_X);
    expect(FARM_PIXEL_RECT.y).toBe(GRID_ORIGIN_Y);
  });

  it('世界尺寸与 TILE 整除（区域边界不会被格子切开）', () => {
    expect(WORLD_HEIGHT % TILE).toBe(0);
    expect(WORLD_WIDTH % TILE).toBe(0);
    expect(VIEW_WIDTH % TILE).toBe(0);
    expect(WORLD_TILES.cols).toBe(WORLD_WIDTH / TILE);
    expect(WORLD_TILES.rows).toBe(WORLD_HEIGHT / TILE);
  });

  it('世界比视口宽 —— 横向才滚得动', () => {
    // 这条守的是「多方向滚动」这件事本身。
    // 视口高度恒定 640 设计像素，宽度 = 640 × 窗口宽高比：
    // 16:9 约 1138、21:9 约 1493、32:9 约 2276。
    // 世界一旦窄回 960，横向滚动就又没了 —— 而画面上看不出任何异常，
    // 只是「怎么走都在原地」。
    expect(WORLD_WIDTH).toBeGreaterThan(1493);
  });

  it('东侧新地块落在可走区内（看得见就走得到）', () => {
    // 需求 14「可视即可达」：新画出来的地必须是能走过去的，
    // 否则玩家会看到一片「画出来了、却跨不过去」的草地，
    // 而且分不清那是 bug 还是设计 —— 这类困惑最消耗信任。
    const east = {
      果园: ORCHARD_RECT,
      鸡舍外空地: COOP_RECT,
      晒场: WORKSHOP_RECT,
      林间: WOODS_RECT,
      村东空地: VILLAGE_STALL_RECT,
      渡口: DOCK_RECT,
    };
    for (const [name, r] of Object.entries(east)) {
      const cx = Math.floor((r.x1 + r.x2) / 2);
      const cy = Math.floor((r.y1 + r.y2) / 2);
      expect(isWalkableTile(cx, cy), `${name}中央 (${cx},${cy}) 不可走`).toBe(true);
    }
  });

  it('区域分界与世界高度自洽（小地图的色带才画得对）', () => {
    expect(REGION_BANDS[0].from).toBe(0);
    expect(REGION_BANDS[REGION_BANDS.length - 1].to).toBe(WORLD_HEIGHT);
    for (let i = 1; i < REGION_BANDS.length; i += 1) {
      expect(REGION_BANDS[i].from).toBe(REGION_BANDS[i - 1].to);
    }
  });

  it('河面不可走、区域之外不可走、门格例外可走', () => {
    // 取河面正中
    const wx = Math.floor((WATER_RECT.x1 + WATER_RECT.x2) / 2);
    const wy = Math.floor((WATER_RECT.y1 + WATER_RECT.y2) / 2);
    expect(isWalkableTile(wx, wy)).toBe(false);
    expect(isWalkableTile(-1, 0)).toBe(false);
    expect(isWalkableTile(WORLD_TILES.cols, 0)).toBe(false);
    // 门格虽然可能落在区域之外（如村口回程牌），也必须可走
    for (const d of DOORS) {
      expect(isWalkableTile(d.at.x, d.at.y)).toBe(true);
    }
  });

  it('像素 ↔ 格 换算自洽（移动与碰撞都依赖它）', () => {
    for (const g of [0, 1, 5, 16, 31, 83]) {
      expect(gridOfPixel(tileCenter(g))).toBe(g);
    }
    // 半步位置落在两格之间时，取更近的一格
    expect(gridOfPixel(tileCenter(10) + TILE / 2)).toBe(11);
    expect(gridOfPixel(tileCenter(10) - TILE / 2)).toBe(10);
  });
});

describe('世界骨架 —— 区域连通性', () => {
  it('四个区域各有一段可走区间，且区间之间靠门户衔接', () => {
    // 院子 ↔ 屋内：两个方向都必须存在。
    // 注意屋内的门格开在北墙上，本身就落在 ROOM_RECT 之外（由门格特判放行），
    // 所以这里按「落在屋内区间内的落点」判断，而不是拿门格去套矩形
    const intoRoom = DOORS.find((d) => d.to.y >= ROOM_RECT.y1 && d.to.y <= ROOM_RECT.y2);
    expect(intoRoom, '没有任何门户通向屋内').toBeDefined();
    const outRoom = DOORS.find((d) => d.at.y === DOOR_ROOM.y && d.to.y <= YARD_RECT.y2);
    expect(outRoom, '没有任何门户从屋内通回院子').toBeDefined();

    // 院子 ↔ 村（两个方向）
    expect(DOORS.some((d) => d.at.y <= YARD_RECT.y2 && d.to.y >= VILLAGE_RECT.y1)).toBe(true);
    expect(DOORS.some((d) => d.at.y >= VILLAGE_RECT.y1 && d.to.y <= YARD_RECT.y2)).toBe(true);

    // 村 ↔ 河（两个方向）
    expect(DOORS.some((d) => d.at.y >= VILLAGE_RECT.y1 && d.to.y >= RIVERBANK_RECT.y1)).toBe(true);
    expect(DOORS.some((d) => d.at.y >= RIVERBANK_RECT.y1 && d.to.y <= VILLAGE_RECT.y2)).toBe(true);

    // 村 ↔ 三间邻居室内（两个方向都必须存在，不然会走进死路）。
    // 室内门格开在北墙首行、落在可走矩形之外（由门格特判放行），
    // 因此按区域行号判定「是否在室内」，而不是套可走矩形。
    const neighborRegionIds = ['n1', 'n2', 'n3'];
    const inNeighbor = (y: number): boolean => neighborRegionIds.includes(regionOfRow(y));
    expect(DOORS.some((d) => d.at.y >= VILLAGE_RECT.y1 && d.at.y <= VILLAGE_RECT.y2 && inNeighbor(d.to.y))).toBe(true);
    expect(DOORS.some((d) => inNeighbor(d.at.y) && d.to.y >= VILLAGE_RECT.y1 && d.to.y <= VILLAGE_RECT.y2)).toBe(true);
  });

  it('门户成对出现：每一对的两个方向都有（不然会走进死路）', () => {
    // 按落点是否落在某个区域来分组，粗略校验「去」与「回」都存在
    const forward = DOORS.filter((d) => d.to.y > d.at.y);
    const backward = DOORS.filter((d) => d.to.y < d.at.y);
    expect(forward.length).toBeGreaterThan(0);
    expect(backward.length).toBeGreaterThan(0);
  });
});

/**
 * 「一屏一区」的结构约束。
 *
 * 背景：用户反馈「院子、村子都走不到屏幕顶端」。根因是四个区域拼成一张
 * 2688 高的大地图时，每一区里都留着一段**可走区之外的边**（屋舍、区域间隙），
 * 相机贴住世界边界被夹住之后，角色还能往外走多远，就只取决于可走区离区域边界
 * 还有几格 —— 于是每一区都走不到屏幕的上/下边缘，看起来像被隐形的墙挡住。
 *
 * 修法是把每个区域做成**恰好一屏**，可走区铺满本区。下面这几条把那个前提
 * 钉死：谁以后把区域高度改得不是一屏、或者把可走区缩回去，测试立刻失败。
 */
describe('一屏一区 —— 每个区域都要走得到屏幕的四条边', () => {
  it('区域高度恰好等于一屏（不等就必然留下走不到的边）', () => {
    expect(
      REGION_HEIGHT,
      '区域高度必须等于视口高度 —— 否则相机在该区内仍能纵向滚动，上下边就有死区',
    ).toBe(VIEW_HEIGHT);
  });

  it('世界由七个区域首尾相接而成，没有重叠也没有缝', () => {
    expect(WORLD_HEIGHT).toBe(REGION_HEIGHT * REGION_ORDER.length);
    REGION_ORDER.forEach((id, i) => {
      expect(REGIONS[id].top, `${REGIONS[id].name} 的起点不对`).toBe(i * REGION_HEIGHT);
      expect(REGIONS[id].row, `${REGIONS[id].name} 的首行不对`).toBe(i * REGION_ROWS);
    });
  });

  it('户外各区的可走区顶行等于本区首行（否则走不到屏幕顶边）', () => {
    expect(YARD_RECT.y1, '院子没铺到本区第 0 行').toBe(REGIONS.yard.row);
    expect(VILLAGE_RECT.y1, '邻居村没铺到本区首行 —— 北边那条街会走不到').toBe(REGIONS.village.row);
    expect(RIVERBANK_RECT.y1, '河岸没铺到本区首行').toBe(REGIONS.river.row);
  });

  it('院子与邻居村的可走区铺满本区全部 20 行', () => {
    expect(YARD_RECT.y2 - YARD_RECT.y1 + 1).toBe(REGION_ROWS);
    expect(VILLAGE_RECT.y2 - VILLAGE_RECT.y1 + 1).toBe(REGION_ROWS);
  });

  it('户外各区的可走区横向铺满整个世界（否则走不到屏幕左右边）', () => {
    const cases: Array<[string, { x1: number; x2: number }]> = [
      ['院子', YARD_RECT],
      ['邻居村', VILLAGE_RECT],
      ['河岸', RIVERBANK_RECT],
    ];
    for (const [name, r] of cases) {
      expect(r.x1, `${name}没铺到世界西边缘`).toBe(0);
      expect(r.x2, `${name}没铺到世界东边缘`).toBe(WORLD_TILES.cols - 1);
    }
  });

  it('屋内的可走区只比本区小一圈墙（房间本来就该有边界）', () => {
    // 本区占 row .. row+19，四面墙各占最外一圈，可走区因此是 [row+1, row+18]
    expect(ROOM_RECT.y1).toBe(REGIONS.room.row + 1);
    expect(ROOM_RECT.y2).toBe(REGIONS.room.row + REGION_ROWS - 2);
    expect(ROOM_RECT.x1).toBe(1);
    expect(ROOM_RECT.x2).toBe(WORLD_TILES.cols - 2);
  });

  it('三间邻居室内与自家屋内同模型：只比本区小一圈墙', () => {
    const neighborRegions = ['n1', 'n2', 'n3'] as const;
    NEIGHBOR_ROOM_RECTS.forEach((r, i) => {
      const row = REGIONS[neighborRegions[i]].row;
      expect(r.y1, `${REGIONS[neighborRegions[i]].name} 上墙不对`).toBe(row + 1);
      expect(r.y2, `${REGIONS[neighborRegions[i]].name} 下墙不对`).toBe(row + REGION_ROWS - 2);
      expect(r.x1).toBe(1);
      expect(r.x2).toBe(WORLD_TILES.cols - 2);
    });
  });

  it('由角色纵坐标能推出所在区域', () => {
    expect(regionAtPlayer(tileCenter(PLAYER_SPAWN.y))).toBe('room');
    expect(regionAtPlayer(tileCenter(2))).toBe('yard');
    expect(regionAtPlayer(tileCenter(43))).toBe('village');
    expect(regionAtPlayer(tileCenter(78))).toBe('river');
  });

  it('设施都落在自己声明的那类地块里（不是悬在草上的假牌子）', () => {
    // 每处设施都有一个「所在区块」矩形。设施点必须落在其中 ——
    // 否则就是「牌子立在这儿，可这块地根本不是它的」，玩家会以为采集点没生效
    const home: Record<string, { x1: number; x2: number; y1: number; y2: number }> = {
      orchard: ORCHARD_RECT,
      coop: COOP_RECT,
      workshop: WORKSHOP_RECT,
      woods: WOODS_RECT,
      dock: DOCK_RECT,
      mine: CAVE_RECT,
      stage: STAGE_RECT,
    };
    for (const f of FACILITIES) {
      const r = home[f.id];
      expect(r, `设施 ${f.id} 没有对应的区块`).toBeDefined();
      expect(
        f.x >= r.x1 && f.x <= r.x2 && f.y >= r.y1 && f.y <= r.y2,
        `设施「${f.name}」的牌子 (${f.x},${f.y}) 不在自己的区块内`,
      ).toBe(true);
    }
  });
});

describe('牲畜围栏：四面封合 + 小门出入（2026-11-21）', () => {
  it('围栏周边一圈格子全部拦下，只有小门格放行', () => {
    for (let x = COOP_RECT.x1; x <= COOP_RECT.x2; x += 1) {
      for (let y = COOP_RECT.y1; y <= COOP_RECT.y2; y += 1) {
        const onEdge =
          x === COOP_RECT.x1 || x === COOP_RECT.x2 || y === COOP_RECT.y1 || y === COOP_RECT.y2;
        if (!onEdge) continue;
        const isGate = x === COOP_GATE.x && y === COOP_GATE.y;
        expect(isWalkableTile(x, y), `栏线格 (${x},${y}) ${isGate ? '应放行' : '应拦下'}`).toBe(isGate);
      }
    }
  });

  it('小门在左沿，门外一格与门内一格都可走（人进得去也出得来）', () => {
    expect(COOP_GATE.x).toBe(COOP_RECT.x1);
    expect(isWalkableTile(COOP_GATE.x - 1, COOP_GATE.y), '门外（农田侧）应可走').toBe(true);
    expect(isWalkableTile(COOP_GATE.x, COOP_GATE.y), '小门格应可走').toBe(true);
    expect(isWalkableTile(COOP_GATE.x + 1, COOP_GATE.y), '门内第一格应可走').toBe(true);
  });

  it('栏内空地整片可走，鸡窝点位全部落在栏内（蛋下在圈里）', () => {
    for (let x = COOP_RECT.x1 + 1; x <= COOP_RECT.x2 - 1; x += 1) {
      for (let y = COOP_RECT.y1 + 1; y <= COOP_RECT.y2 - 1; y += 1) {
        expect(isWalkableTile(x, y), `栏内 (${x},${y}) 应可走`).toBe(true);
      }
    }
    const coop = FACILITIES.find((f) => f.id === 'coop');
    expect(coop?.visual?.spots.length).toBe(5);
    for (const s of coop!.visual!.spots) {
      const col = Math.floor(s.x / TILE);
      const row = Math.floor(s.y / TILE);
      expect(
        col > COOP_RECT.x1 && col < COOP_RECT.x2 && row > COOP_RECT.y1 && row < COOP_RECT.y2,
        `鸡窝 (${col},${row}) 应严格落在栏内，不压栏线`,
      ).toBe(true);
    }
  });
});

describe('农田屏（2026-11-21 追加第 8 区）', () => {
  it('第 140 行起属于「农田」，起点落在第 7 屏', () => {
    expect(regionOfRow(140)).toBe('field');
    expect(REGIONS.field.top).toBe(REGION_HEIGHT * 7);
  });

  it('农田田块与北口门格都在世界范围内、可走', () => {
    expect(isWalkableTile(FIELD_GATE.x, FIELD_GATE.y)).toBe(true);
    expect(isWalkableTile(FIELD_GATE.x, FIELD_GATE.y + 1)).toBe(true);
    expect(isWalkableTile(YARD_FIELD_GATE.x, YARD_FIELD_GATE.y)).toBe(true);
    expect(isWalkableTile(YARD_FIELD_GATE.x, YARD_FIELD_GATE.y + 1)).toBe(true);
    expect(FIELD_PIXEL_RECT.x + FIELD_PIXEL_RECT.w).toBeLessThan(WORLD_WIDTH);
    expect(FIELD_PIXEL_RECT.y + FIELD_PIXEL_RECT.h).toBeLessThan(WORLD_HEIGHT);
  });

  it('院子与农田的两扇门互为终点，落点不压在门槛格上', () => {
    const out = DOORS.find((d) => d.at.x === YARD_FIELD_GATE.x && d.at.y === YARD_FIELD_GATE.y)!;
    const back = DOORS.find((d) => d.at.x === FIELD_GATE.x && d.at.y === FIELD_GATE.y)!;
    expect(out.to).toEqual({ x: FIELD_GATE.x, y: FIELD_GATE.y + 2 });
    expect(back.to).toEqual({ x: YARD_FIELD_GATE.x, y: YARD_FIELD_GATE.y + 2 });
  });
});

describe('矿洞屏（2026-11-21 追加第 9 区）', () => {
  it('第 160 行起属于「矿洞」，起点落在第 8 屏', () => {
    expect(regionOfRow(160)).toBe('cave');
    expect(REGIONS.cave.top).toBe(REGION_HEIGHT * 8);
    expect(WORLD_HEIGHT).toBe(REGION_HEIGHT * 10);
  });

  it('洞内可走区是一间收窄的封闭小室（2026-11-22）', () => {
    const row = REGIONS.cave.row;
    expect(CAVE_RECT.y1).toBe(row + 1);
    expect(CAVE_RECT.y2).toBe(row + REGION_ROWS - 2);
    // 小室横向收窄：不再铺满整区宽，居中偏左围一间岩壁小室
    expect(CAVE_RECT.x1).toBe(3);
    expect(CAVE_RECT.x2).toBe(18);
  });

  it('村西洞口 ↔ 洞内的两扇门：触发格与落点都可走，落点不压门槛', () => {
    const into = DOORS.find((d) => d.at.x === 8 && d.at.y === 51)!;
    const out = DOORS.find((d) => d.at.x === 8 && d.at.y === REGIONS.cave.row)!;
    expect(isWalkableTile(into.at.x, into.at.y)).toBe(true);
    expect(isWalkableTile(into.to.x, into.to.y)).toBe(true);
    expect(isWalkableTile(out.at.x, out.at.y)).toBe(true);
    expect(isWalkableTile(out.to.x, out.to.y)).toBe(true);
    // 落点都避开门槛格（落地即被二次传送的老坑）
    expect(into.to).not.toEqual(into.at);
    expect(out.to).not.toEqual(out.at);
  });
});

describe('集市屏（2026-11-22 追加第 10 区，路线 A）', () => {
  it('第 180 行起属于「集市」，起点落在第 9 屏', () => {
    expect(regionOfRow(180)).toBe('market');
    expect(REGIONS.market.top).toBe(REGION_HEIGHT * 9);
    expect(WORLD_HEIGHT).toBe(REGION_HEIGHT * 10);
  });

  it('集市是露天一屏，可走区铺满整屏 20 行与整宽', () => {
    const row = REGIONS.market.row;
    expect(MARKET_RECT.y1).toBe(row);
    expect(MARKET_RECT.y2).toBe(row + REGION_ROWS - 1);
    expect(MARKET_RECT.x1).toBe(0);
    expect(MARKET_RECT.x2).toBe(WORLD_TILES.cols - 1);
    // 摊位与戏台区块中央都走得到
    const stallCx = Math.floor((MARKET_STALL_RECT.x1 + MARKET_STALL_RECT.x2) / 2);
    const stageCx = Math.floor((STAGE_RECT.x1 + STAGE_RECT.x2) / 2);
    expect(isWalkableTile(stallCx, 186)).toBe(true);
    expect(isWalkableTile(stageCx, 186)).toBe(true);
  });

  it('村东 ↔ 集市的两扇门：触发格与落点都可走，落点不压门槛', () => {
    const into = DOORS.find((d) => d.at.x === 37 && d.at.y === 58)!;
    const back = DOORS.find((d) => d.at.x === 37 && d.at.y === REGIONS.market.row)!;
    expect(isWalkableTile(into.at.x, into.at.y)).toBe(true);
    expect(isWalkableTile(into.to.x, into.to.y)).toBe(true);
    expect(isWalkableTile(back.at.x, back.at.y)).toBe(true);
    expect(isWalkableTile(back.to.x, back.to.y)).toBe(true);
    expect(into.to).not.toEqual(into.at);
    expect(back.to).not.toEqual(back.at);
  });
});
