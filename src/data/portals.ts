/**
 * 门户几何 —— 「门」与「区域出口」长在哪、什么时候算「玩家想过去」。
 *
 * 为什么要单独一层（2026-11-20 重做切区）：
 *
 * 旧规则是「站上 DOORS 里那个 at 格就立刻切图」。它有两个硬伤：
 *   1) 玩家根本看不见自己要跨过什么 —— 门垫被房子贴图盖住（(16,2) 那格
 *      整块落在屋身里），路口的踏石也只是地上一个光圈，走过去没有任何动作；
 *   2) 「路过」和「想进去」是同一件事。带着方向键从门前走过、被挤到那个格上，
 *      人就被弹走了 —— 这正是「踩地毯」的观感，也是所有「落点重合被二次
 *      传送」类 bug 的温床（DOORS 的注释里就留着一条）。
 *
 * 新规则把「意图」写进判定：
 *   - **门**：站在门前那一格朝门里推 → 门先开（有动作、有声响），门开着
 *     且还按着 → 跨过门槛才切图。
 *   - **出口**：顶到本区边界、还朝外推 → 才切图。
 *
 * 本模块只放**数据与纯函数**（不引 Phaser），于是几何可以被单测守着 ——
 * 这个项目已经被「门垫和门对不上」坑过一次，那次没有任何测试报警。
 */

import { TILE } from '../config';
import { DOORS, REGION_HEIGHT, regionTop, type DoorSpec, type RegionId } from './worldMap';

/** 门洞横向容差（像素）：站在门框边上一点点也算在门前 */
export const DOOR_SPAN_PAD = 6;

/**
 * 顶住区域边界的判定距离（像素）：必须真的顶到边，走过不算。
 *
 * 为什么不是 5 这种「几乎贴着」的数：角色是被**格心取整**的碰撞体拦下的，
 * 停在离边界 0 / 8 / 12px 处都有可能（取决于行的奇偶），掉帧时一帧还要
 * 走 10~17px，最后一步常常跨不过去。取 20（不到一格 32 的 2/3）
 * 既覆盖这些停位，又不会让人在离边界一格远的地方就被判定成「要出去」。
 */
export const EXIT_PUSH_PX = 20;

/** 开门后至少等这么久才允许跨门槛 —— 让「门开了」这件事被看见 */
export const DOOR_PRESS_SETTLE_MS = 340;

/** 门开着但没人用，多久自动关上 */
export const DOOR_AUTO_CLOSE_MS = 2400;

/** 门扇形态：自家屋是双扇木门；村屋门洞里站着邻居，用布帘（不挡人、更好看）；矿洞是岩壁缺口，没有门扇 */
export type DoorArt = 'leaf' | 'curtain' | 'cave';

/** 门洞里透出来的东西：屋里看是暗的，从屋里往外看是亮天光 */
export type DoorTone = 'interior' | 'daylight';

export interface DoorPortalSpec {
  id: string;
  kind: 'door';
  /** 拓扑（落点、文案、朝向）仍由 DOORS 承载 */
  door: DoorSpec;
  art: DoorArt;
  tone: DoorTone;
  /** 门洞横向中心（世界像素） */
  cx: number;
  /** 门洞净宽 / 净高 */
  w: number;
  h: number;
  /**
   * 门槛线（世界像素 y）：美术上门框立在哪。
   *
   * 默认取「门洞格的下沿」；村屋例外 —— 它的门洞画在屋身底边上，
   * 而门前那一格是村道，两者差半格，所以要显式给。
   */
  sill: number;
  /** 门洞格：跨进这一格就换区 */
  cell: { x: number; y: number };
  /** 门前格：站这一格朝门里推 = 想进门（村屋的门前格与门洞格同为村道那格） */
  front: { x: number; y: number };
  /**
   * 关着的时候挡不挡路。
   *
   * 自家屋、室内门都要挡（门洞是屋身/墙上的一个洞，不挡就是穿墙）；
   * 村屋门开在村道上，挡了等于在街心立一道隐形的墙，所以不挡。
   */
  solid: boolean;
  /** 门楣上挂的匾额文字（可选）：只给「路外人认不出来路」的露天门挂，屋内/帘门不挂 */
  label?: string;
}

export interface ExitPortalSpec {
  id: string;
  kind: 'exit';
  door: DoorSpec;
  /** 这个出口属于哪个区 —— 判定时必须是站在本区里，否则会隔区误触 */
  region: RegionId;
  /** 从本区上边界还是下边界离开 */
  edge: 'top' | 'bottom';
  /** 边界的世界像素 y */
  edgeY: number;
  /** 出口横向范围（世界像素） */
  x1: number;
  x2: number;
  /** 朝哪边推算「要出去」 */
  dir: 'up' | 'down';
  /** 门框匾额 / 地面上的地名小字 */
  label: string;
}

export type PortalSpec = DoorPortalSpec | ExitPortalSpec;

/** 按触发格找 DOORS 里的那一条。找不到就是数据写错了，直接炸在初始化期 */
function doorAt(x: number, y: number): DoorSpec {
  const found = DOORS.find((d) => d.at.x === x && d.at.y === y);
  if (!found) throw new Error(`DOORS 里没有 (${x},${y}) 这一条门户`);
  return found;
}

/**
 * 造一扇门。`cx` 与 `sill` 都由门洞格推出来，避免同一条门在两处各写一套坐标 ——
 * 门画歪一点点在画面上极难看，但极难自查。
 */
function makeDoor(spec: {
  id: string;
  at: { x: number; y: number };
  front: { x: number; y: number };
  art: DoorArt;
  tone: DoorTone;
  solid: boolean;
  w: number;
  h: number;
  label?: string;
  sill?: number;
}): DoorPortalSpec {
  return {
    id: spec.id,
    kind: 'door',
    door: doorAt(spec.at.x, spec.at.y),
    art: spec.art,
    tone: spec.tone,
    cx: (spec.at.x + 0.5) * TILE,
    w: spec.w,
    h: spec.h,
    sill: spec.sill ?? (spec.at.y + 1) * TILE,
    cell: spec.at,
    front: spec.front,
    solid: spec.solid,
    label: spec.label,
  };
}

/**
 * 造一个区域出口。横向范围按触发格左右各展开一格（3 格宽 ≈ 96px），
 * 于是顺着土路走上来一定落在里面，绕到别处就不会误触。
 */
function makeExit(spec: {
  id: string;
  at: { x: number; y: number };
  region: RegionId;
  edge: 'top' | 'bottom';
  dir: 'up' | 'down';
  label: string;
}): ExitPortalSpec {
  const top = regionTop(spec.region);
  return {
    id: spec.id,
    kind: 'exit',
    door: doorAt(spec.at.x, spec.at.y),
    region: spec.region,
    edge: spec.edge,
    edgeY: spec.edge === 'top' ? top : top + REGION_HEIGHT,
    x1: (spec.at.x - 1) * TILE,
    x2: (spec.at.x + 2) * TILE,
    dir: spec.dir,
    label: spec.label,
  };
}

/**
 * 七扇门。
 *
 * 所有门都在**北侧**：屋在区域顶部，人从南边走过来朝上推 —— 这一条是
 * 场景里所有房子的共同摆法，所以判定里直接写「朝上推」，不再逐门存方向。
 */
export const DOOR_PORTALS: readonly DoorPortalSpec[] = [
  // 院子里的自家屋门：门洞格就是屋身最下面那一格，门前格是屋前空地
  makeDoor({
    id: 'home-yard',
    at: { x: 15, y: 3 },
    front: { x: 15, y: 4 },
    art: 'leaf',
    tone: 'interior', // 站在院里往屋里看：暗
    solid: true,
    w: 40,
    h: 56,
  }),
  // 屋内的北墙门：往院里看是亮的
  makeDoor({
    id: 'home-room',
    at: { x: 16, y: 20 },
    front: { x: 16, y: 21 },
    art: 'leaf',
    tone: 'daylight',
    solid: true,
    w: 40,
    h: 40,
  }),
  // 三座村屋：门洞画在屋身底边上，门前那格是村道，所以门前格 = 门洞格。
  // 尺寸贴着屋身贴图里那个门洞走（34 宽 / 44 高）：村屋 100 高，门帘再大
  // 就变成挂在屋檐下的横幅，而不是一扇挂在门口的帘子。
  makeDoor({
    id: 'n1-out', at: { x: 7, y: 44 }, front: { x: 7, y: 44 },
    art: 'curtain', tone: 'interior', solid: false, w: 34, h: 44, sill: 1396,
  }),
  makeDoor({
    id: 'n2-out', at: { x: 16, y: 44 }, front: { x: 16, y: 44 },
    art: 'curtain', tone: 'interior', solid: false, w: 34, h: 44, sill: 1396,
  }),
  makeDoor({
    id: 'n3-out', at: { x: 23, y: 44 }, front: { x: 23, y: 44 },
    art: 'curtain', tone: 'interior', solid: false, w: 34, h: 44, sill: 1396,
  }),
  // 三间邻居室内：与自家屋内同模型，门在北墙
  makeDoor({
    id: 'n1-in', at: { x: 7, y: 80 }, front: { x: 7, y: 81 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  makeDoor({
    id: 'n2-in', at: { x: 16, y: 100 }, front: { x: 16, y: 101 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  makeDoor({
    id: 'n3-in', at: { x: 23, y: 120 }, front: { x: 23, y: 121 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  // 院子 ↔ 农田（2026-11-21）：院子北口的院门通大田，农田北口的门回院子。
  // 两扇都是「北侧、朝上推」，与上面所有门同一套判定，不新增方向分支。
  makeDoor({
    id: 'yard-to-field', at: { x: 18, y: 1 }, front: { x: 18, y: 2 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  makeDoor({
    id: 'field-to-yard', at: { x: 18, y: 141 }, front: { x: 18, y: 142 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  // 村西洞口 ↔ 矿洞室内（2026-11-21）：岩壁缺口，没有门扇。
  // 户外那侧开在山坡上不挡路；洞内那侧是北墙岩壁，挡穿墙。
  makeDoor({
    id: 'mine-out', at: { x: 8, y: 51 }, front: { x: 8, y: 52 },
    art: 'cave', tone: 'interior', solid: false, w: 40, h: 56,
  }),
  makeDoor({
    id: 'mine-in', at: { x: 8, y: 160 }, front: { x: 8, y: 161 },
    art: 'cave', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
  // 村东空地 ↔ 集市屏（2026-11-22）：两扇都是露天乡集，往门里看是天光。
  // 村侧这扇关门也要挡门洞：门前是开阔空地、南北都走得通，若不挡，玩家直冲会在
  // 开门的 340ms 等待期内穿过门洞格、脱离触发格，看着像「穿过门却没进集市」。
  // 挡一格后玩家必然停在门前格推门，门开再进，与院子北口通大田那扇门同构。
  makeDoor({
    id: 'market-out', at: { x: 37, y: 58 }, front: { x: 37, y: 59 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40, label: '集市',
  }),
  makeDoor({
    // 集市北墙门：楣上方会被屏顶裁掉、门槛下方又压站位，故不挂匾；回村靠北墙门、土路与落地提示指引。
    id: 'market-in', at: { x: 37, y: 180 }, front: { x: 37, y: 181 },
    art: 'leaf', tone: 'daylight', solid: true, w: 40, h: 40,
  }),
];

/** 四个区域出口：两条南北向的村道 + 院子南口 + 河边北口 */
export const EXIT_PORTALS: readonly ExitPortalSpec[] = [
  makeExit({ id: 'yard-to-village', at: { x: 4, y: 17 }, region: 'yard', edge: 'bottom', dir: 'down', label: '村口 · 去村里' }),
  makeExit({ id: 'village-to-yard', at: { x: 11, y: 44 }, region: 'village', edge: 'top', dir: 'up', label: '回院子' }),
  makeExit({ id: 'village-to-river', at: { x: 26, y: 56 }, region: 'village', edge: 'bottom', dir: 'down', label: '去河边' }),
  makeExit({ id: 'river-to-village', at: { x: 4, y: 64 }, region: 'river', edge: 'top', dir: 'up', label: '回村里' }),
];

export const PORTALS: readonly PortalSpec[] = [...DOOR_PORTALS, ...EXIT_PORTALS];

/** 玩家横向是否落在门洞宽度里（含容差） */
export function inDoorSpan(p: DoorPortalSpec, px: number): boolean {
  return Math.abs(px - p.cx) <= p.w / 2 + DOOR_SPAN_PAD;
}

/**
 * 玩家站在门的哪个位置：'cell' 门洞里、'front' 门前、null 不在门口。
 *
 * 横向也在判定里 —— 站在门框外一格宽的边上朝上推不该开门。
 */
export function doorGrip(p: DoorPortalSpec, tx: number, ty: number, px: number): 'cell' | 'front' | null {
  if (!inDoorSpan(p, px)) return null;
  if (ty === p.cell.y && tx === p.cell.x) return 'cell';
  if (ty === p.front.y && tx === p.front.x) return 'front';
  return null;
}

/**
 * 玩家是否顶到了出口边界。
 *
 * 用**脚底碰撞体**而不是身体中心：脚底矩形下沿 py+8 / 上沿 py-4 才是真正
 * 被拦下的那个东西，按中心判会早半格触发（走过后半格就被弹走）。
 *
 * 两道闸门，缺一不可：
 *   1) 必须站在**这个出口所属的区域里**。曾经只比 y 距离，结果站在院子中间
 *      （(15,6)）朝上推，被「回院子」那条出口（edgeY=1280）判成成立 ——
 *      「py 比边界小」对任何靠上的位置都恒真，人直接被扔到十几格外
 *      的落点，正是用户说的「很 low、很容易出 bug」那类二次传送；
 *   2) 到边界的距离要**在两侧都算近**（绝对值）。只判一侧的话，离边界
 *      好几格远也算「顶住了」。
 */
export function exitPressure(
  e: ExitPortalSpec,
  region: RegionId,
  px: number,
  py: number,
): boolean {
  if (region !== e.region) return false;
  if (px < e.x1 || px > e.x2) return false;
  const edgePx = e.dir === 'down' ? py + 8 : py - 4;
  return Math.abs(edgePx - e.edgeY) <= EXIT_PUSH_PX;
}

/** 该门是否挡路（关着且要求挡） */
export function isSolidDoor(p: DoorPortalSpec): boolean {
  return p.solid;
}
