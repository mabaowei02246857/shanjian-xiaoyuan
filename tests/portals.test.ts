import { describe, expect, it } from 'vitest';

import { TILE } from '../src/config';
import { DOORS, REGION_HEIGHT, REGIONS, isWalkableTile, regionOfRow } from '../src/data/worldMap';
import {
  DOOR_PORTALS,
  EXIT_PORTALS,
  EXIT_PUSH_PX,
  PORTALS,
  doorGrip,
  exitPressure,
  inDoorSpan,
} from '../src/data/portals';

/**
 * 门户几何的护栏（2026-11-20 重做切区时新建）。
 *
 * 上一版「站上 at 格就切图」的规则没有任何测试看着，于是出现了一整类
 * 只能靠眼睛发现的问题：门垫被房子贴图盖住、门前格与门洞格差半格、
 * 落点正好压在另一扇门的触发格上。这里把三类关系钉死：
 *
 *   - **覆盖面**：DOORS 里每一条都必须被一扇门或一个出口接管（不能有门户
 *     还留在「踩上即传」的老路上，也不能有门户根本没人负责）；
 *   - **几何**：门洞中心/门槛线/横向范围必须由门洞格推出来，且门前格落在
 *     门洞宽度里（否则站在门前推也不开门）；
 *   - **判定**：`doorGrip` / `exitPressure` 的边界值 —— 走过不算、顶到边才算。
 */

const doorIds = DOOR_PORTALS.map((p) => p.id);

describe('门户覆盖面 —— DOORS 的每一条都有人接管', () => {
  it('每条 DOORS 都被恰好一个门户（门或出口）接管', () => {
    const claimed = new Map<string, number>();
    for (const p of PORTALS) {
      const key = `${p.door.at.x},${p.door.at.y}`;
      claimed.set(key, (claimed.get(key) ?? 0) + 1);
    }
    for (const d of DOORS) {
      const key = `${d.at.x},${d.at.y}`;
      expect(claimed.get(key), `DOORS (${key}) 没有对应的门户几何`).toBe(1);
    }
    // 反向：门户不能指向 DOORS 里不存在的格子
    expect(PORTALS.length).toBe(DOORS.length);
  });

  it('门的数量与出口的数量都对得上（14 扇门 + 4 个出口）', () => {
    // 2026-11-22：村东 ↔ 集市两扇门加入，12 → 14
    expect(doorIds.length).toBe(14);
    expect(EXIT_PORTALS.length).toBe(4);
  });
});

describe('门的几何 —— 必须由门洞格推出来', () => {
  const cases: ReadonlyArray<[string, boolean]> = DOOR_PORTALS.map((p) => [p.id, p.solid]);

  it('门洞中心落在门洞格的横向中心', () => {
    for (const p of DOOR_PORTALS) {
      expect(p.cx, `${p.id} 的门洞中心没对齐门洞格`).toBe((p.cell.x + 0.5) * TILE);
    }
  });

  it('默认门槛线 = 门洞格下沿；村屋例外，画在屋身底边上', () => {
    for (const p of DOOR_PORTALS) {
      const expected = (p.cell.y + 1) * TILE;
      if (p.sill !== expected) {
        // 只有村屋（门前格与门洞格同为村道那格）允许显式给
        expect(p.front.y, `${p.id} 的门槛线偏离门洞格，但门前格又不同格`).toBe(p.cell.y);
      }
    }
    // 三个村屋都画在屋身底边（1396）
    for (const id of ['n1-out', 'n2-out', 'n3-out']) {
      expect(DOOR_PORTALS.find((p) => p.id === id)?.sill).toBe(1396);
    }
  });

  it('门前格必须落在门洞横向范围内（否则站在门前推不开门）', () => {
    for (const p of DOOR_PORTALS) {
      expect(
        inDoorSpan(p, (p.front.x + 0.5) * TILE),
        `${p.id} 的门前格在门洞宽度之外`,
      ).toBe(true);
    }
  });

  it('门洞格与门前格都可走（走不到就推不着）', () => {
    for (const p of DOOR_PORTALS) {
      expect(isWalkableTile(p.cell.x, p.cell.y), `${p.id} 的门洞格不可走`).toBe(true);
      expect(isWalkableTile(p.front.x, p.front.y), `${p.id} 的门前格不可走`).toBe(true);
    }
  });

  it('落点不落在自家的门前格上（否则一落地就被门再吞一次）', () => {
    for (const p of DOOR_PORTALS) {
      const to = p.door.to;
      expect(
        to.x === p.front.x && to.y === p.front.y,
        `${p.id} 的落点 (${to.x},${to.y}) 正好是门前格 —— 按住方向键落地会立刻又开门`,
      ).toBe(false);
    }
  });

  it('落点不落在任何一扇门（含对面那扇）的门前格上', () => {
    // 上一条只比对自家门前格；跨屏往返时，落点压在**对面门**的门前格上同样会
    // 落地一步就再次开门回穿（集市回村曾把落点放在村侧门的门前格，两条老断言都漏检）。
    for (const p of DOOR_PORTALS) {
      const to = p.door.to;
      const ontoFront = DOOR_PORTALS.some((o) => o.front.x === to.x && o.front.y === to.y);
      expect(
        ontoFront,
        `${p.id} 的落点 (${to.x},${to.y}) 正好是某扇门的门前格 —— 落地再朝门一步就被二次吞走`,
      ).toBe(false);
    }
  });

  it('屏界/屋墙门挡路，街心帘门与山坡缺口不挡', () => {
    const solidIds = cases.filter(([, solid]) => solid).map(([id]) => id);
    expect(solidIds.sort()).toEqual([
      'field-to-yard',
      'home-room',
      'home-yard',
      'market-in',
      'market-out',
      'mine-in',
      'n1-in',
      'n2-in',
      'n3-in',
      'yard-to-field',
    ]);
    // 不挡的 -out 只有三座村屋帘门（街心）与矿洞户外口（山坡缺口）；
    // market-out 虽是 -out，但连着独立屏、空地南北可穿，关门必须挡门洞。
    for (const p of DOOR_PORTALS) {
      if (p.id.endsWith('-out') && p.id !== 'home-yard' && p.id !== 'market-out') {
        expect(p.solid, `${p.id} 开在村道上，不该挡路`).toBe(false);
      }
    }
  });
});

describe('门的判定 —— doorGrip', () => {
  const home = DOOR_PORTALS[0];

  it('门洞格中心判为 cell、门前格中心判为 front', () => {
    expect(doorGrip(home, home.cell.x, home.cell.y, (home.cell.x + 0.5) * TILE)).toBe('cell');
    expect(doorGrip(home, home.front.x, home.front.y, (home.front.x + 0.5) * TILE)).toBe('front');
  });

  it('隔两格、或横向偏出门洞，都不算在门前', () => {
    expect(doorGrip(home, home.front.x, home.front.y + 1, (home.front.x + 0.5) * TILE)).toBeNull();
    expect(doorGrip(home, home.front.x, home.front.y, home.cx + home.w / 2 + 40)).toBeNull();
  });

  it('横向容差只放一点点：门框边上 1px 仍算，偏出半格就不算', () => {
    expect(inDoorSpan(home, home.cx + home.w / 2 + 6)).toBe(true);
    expect(inDoorSpan(home, home.cx + home.w / 2 + 7)).toBe(false);
  });
});

describe('出口的判定 —— exitPressure', () => {
  it('顶到边界才触发，离边界还有一段就走过不等于要出去', () => {
    const down = EXIT_PORTALS.find((e) => e.dir === 'down');
    const up = EXIT_PORTALS.find((e) => e.dir === 'up');
    expect(down && up).toBeTruthy();
    if (!down || !up) return;

    const cx = (down.x1 + down.x2) / 2;
    // down：脚底下沿贴到边界（py+8 == edgeY）算顶住；离开一格（32px）不算
    expect(exitPressure(down, down.region, cx, down.edgeY - 8)).toBe(true);
    expect(exitPressure(down, down.region, cx, down.edgeY - 8 - TILE)).toBe(false);
    // up：脚底上沿贴到边界算顶住
    expect(exitPressure(up, up.region, (up.x1 + up.x2) / 2, up.edgeY + 4)).toBe(true);
    expect(exitPressure(up, up.region, (up.x1 + up.x2) / 2, up.edgeY + 4 + TILE)).toBe(false);
  });

  it('横向偏出口范围就不触发（即使贴着边界）', () => {
    const down = EXIT_PORTALS.find((e) => e.dir === 'down');
    if (!down) return;
    expect(exitPressure(down, down.region, down.x1 - 1, down.edgeY - 8)).toBe(false);
    expect(exitPressure(down, down.region, down.x2 + 1, down.edgeY - 8)).toBe(false);
  });

  /**
   * 回归：曾经只比 y 距离，站在院子中间（与「回院子」同列）朝上推，
   * 被判定成「要回院子」，人被扔到十几格外的落点 —— 正是「凭空传送」。
   * 现在必须同时站在该出口所属的区域里。
   */
  it('不在出口所属的区域里，一律不算（隔区误触的回归）', () => {
    const backToYard = EXIT_PORTALS.find((e) => e.id === 'village-to-yard');
    const backToVillage = EXIT_PORTALS.find((e) => e.id === 'river-to-village');
    expect(backToYard && backToVillage).toBeTruthy();
    if (!backToYard || !backToVillage) return;

    const gx = (backToYard.x1 + backToYard.x2) / 2;
    // 院子中间（与出口同列）：旧公式「py - 4 - edgeY <= 5」恒真，人被扔走
    expect(exitPressure(backToYard, 'yard', gx, 6 * TILE + 16)).toBe(false);
    // 同一列在屋子里（隔了一个区）也不算
    expect(exitPressure(backToYard, 'room', gx, 22 * TILE + 16)).toBe(false);
    // 站在村里但离边界还有 3 格 → 走过不算
    expect(exitPressure(backToYard, 'village', gx, backToYard.edgeY + 3 * TILE)).toBe(false);
    // 真站在村里的边界口才算
    expect(exitPressure(backToYard, 'village', gx, backToYard.edgeY + 4)).toBe(true);
    // 河岸的「回村里」：在村里朝上推不算，在河岸顶行才算
    expect(exitPressure(backToVillage, 'village', 4 * TILE + 16, 64 * TILE + 16)).toBe(false);
    expect(exitPressure(backToVillage, 'river', 4 * TILE + 16, backToVillage.edgeY + 4)).toBe(true);
  });

  it('边界线与所在区域自洽（出口顶的必须是本区的真边界）', () => {
    for (const e of EXIT_PORTALS) {
      const region = regionOfRow(e.door.at.y);
      const expectEdge = e.edge === 'top' ? REGIONS[region].top : REGIONS[region].top + REGION_HEIGHT;
      expect(e.edgeY, `${e.id} 的边界 ${e.edgeY} 不等于 ${region} 的 ${e.edge} 边界`).toBe(expectEdge);
      expect(e.region, `${e.id} 记的区域与门所在的行对不上`).toBe(region);
    }
  });

  it('每个出口脚下那一行真的走得上去（顶得到边界）', () => {
    // 反例背景：村北「回院子」原来放在 14 列，那一列被阿云家的屋身堵住，
    // 玩家顶到第 44 行就撞墙，永远离边界差 4 格 —— 改了「顶边界才出去」
    // 之后那里就彻底出不去。这条断言把「出口必须是能走到的边界」钉死。
    for (const e of EXIT_PORTALS) {
      const region = REGIONS[e.region];
      const row = e.edge === 'top' ? region.row : region.row + REGION_HEIGHT / TILE - 1;
      let reachable = 0;
      for (let x = Math.round(e.x1 / TILE); x < Math.round(e.x2 / TILE); x += 1) {
        if (isWalkableTile(x, row)) reachable += 1;
      }
      expect(reachable, `${e.id} 的边界那一行（第 ${row} 行）没有一格能站，顶不到边`).toBeGreaterThan(0);
      expect(isWalkableTile(e.door.at.x, e.door.at.y), `${e.id} 的触发格 (${e.door.at.x},${e.door.at.y}) 不可走`).toBe(true);
    }
  });

  it('边界线与方向自洽（落在整格边界上、跨度 3 格）', () => {
    for (const e of EXIT_PORTALS) {
      expect(e.edgeY % TILE, `${e.id} 的边界不在格线上`).toBe(0);
      expect(e.x2 - e.x1).toBe(3 * TILE);
      expect(EXIT_PUSH_PX).toBeLessThan(TILE);
    }
  });
});
