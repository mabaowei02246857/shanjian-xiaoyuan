/**
 * 调试 / 端到端测试探针（挂到 globalThis.__SJY__）。
 *
 * 本文件由 main.ts 的装配段抽出：只承载只读状态钩子与等价于玩家操作的调试动作，
 * 不参与任何玩法规则。main.ts 负责装配 Phaser 实例后调用 buildProbes(game) 完成注册。
 *
 * 分层口径：与 main.ts 同属装配 / 调试层，可直接引用 Phaser 实例与各系统单例；
 * 系统层（systems/ data/）仍不得反向依赖本文件。
 */
import Phaser from 'phaser';

import { domMetricsPanel } from '../dom/metricsPanel';
import { domSlotDialog } from '../dom/slotDialog';
import { GRID_ORIGIN_Y, INITIAL_MONEY, RENDER_SCALE, TILE, VIEW_HEIGHT, WORLD_WIDTH } from '../config';
import { currentZoom, legacyOffsetX, viewportHeight, viewportWidth } from '../layout';
import { HUD_BOTTOM_H, bottomBarLayout } from '../scenes/bottomBarLayout';
import { menuLayout } from '../scenes/menuLayout';
import { DELIVERY_BOX, ORIGIN_X, QUEST_BOARD, REGION_ORDER, regionTop, isWalkableTile } from '../data/worldMap';
import { SPEED_OPTIONS } from '../systems/timeSystem';
import { FACILITIES } from '../data/facilities';
import {
  SHEET_OUTLINE,
  TINY_FARM_DEBRIS,
  TINY_FARM_SHEET,
  WEED_OUTLINE_TINT,
  allDebrisFrames,
} from '../data/assets';
import type { Facility } from '../data/facilities';
import { BAIT_ID, FISH_ID, ITEM_BY_ID } from '../data/items';
import type { ToolId } from '../data/tools';
import type { SpeciesId } from '../data/animals';
import type { MaterialPackKind } from '../data/services';
import { buildExport, computeMetrics, toCsv } from '../systems/metricsSystem';
import {
  advanceOneDay,
  analytics,
  animal,
  bus,
  createNewSlot,
  createNewGamePlusSlot,
  craft,
  delivery,
  deleteSlotById,
  economy,
  enterSlot,
  facility,
  farm,
  feeder,
  inventory,
  quest,
  renameSlotById,
  save,
  saveNow,
  story,
  time,
  upgrades,
  world,
} from '../context';
import { COOP_NEST_CHICKEN_IDS, collectAnimalProduct, coopEggNestCount, coopNestYield, buyAnimal as sessionBuyAnimal, expandBarn as sessionExpandBarn, buyMaterialPack as sessionBuyMaterialPack } from '../session';

/**
 * 构造 __SJY__ 探针对象。
 * @param game 已装配完成的 Phaser 游戏实例（探针通过它取各场景句柄）
 */
export function buildProbes(game: Phaser.Game): Record<string, unknown> {
  return {
  // 设计空间与网格。
  // viewWidth / bottomBar 用 getter：视口跟着窗口走，测试取的必须是**当下**的值，
  // 写死成快照的话，窗口一改尺寸测试就按旧坐标点，点空处还看不出原因
  get viewWidth() {
    return viewportWidth();
  },
  viewHeight: VIEW_HEIGHT,
  // 游戏实例引用：供调试/测试取场景与纹理（装配层暴露，不违反分层）
  game,
  /** 相机缩放：设计坐标 → 画布后备缓冲像素。测试的坐标换算要用它 */
  get zoom() {
    return currentZoom();
  },
  tile: TILE,
  gridOriginY: GRID_ORIGIN_Y,
  /** 世界宽度（像素）。世界的 x 范围是 0..worldWidth */
  worldWidth: WORLD_WIDTH,
  /** 农田网格左上角（世界像素）—— 农田不再随视口居中，测试要用这个 */
  farmOriginX: ORIGIN_X,
  /**
   * 弹窗场景的横向偏移。
   * 摊位 / 对话 / 丰收宴 / 指标面板的坐标照 960 宽写就，页面用相机偏移
   * 把它们搬到真正居中的位置；测试点这些界面时要把同一个量加上（见 smoke.mjs）。
   */
  get modalShift() {
    return -legacyOffsetX();
  },
  cols: farm.width,
  rows: farm.height,
  renderScale: RENDER_SCALE,
  // 底部栏（背包格 + 菜单按钮的中心坐标）。同样是 getter，随视口居中
  get bottomBar() {
    return bottomBarLayout();
  },
  // 菜单面板：头部状态与各行的中心坐标。测试点菜单里的按钮要读同一份数
  get menu() {
    return menuLayout();
  },
  /** 开合菜单面板（测试用：headless 里点画布坐标也算，但探针更稳） */
  menuPanel: (open: boolean) => {
    const ui = game.scene.getScene('UIScene') as unknown as { toggleMenuPanel: (o?: boolean) => void };
    ui.toggleMenuPanel(open);
    return true;
  },
  // 只读状态探针：供端到端测试断言「游戏状态」而非像素指纹。
  // 像素指纹会受渲染细节（进度条微动、节气 tint、反锯齿）影响而雪崩 ——
  // 「状态没变」这个断言的本质是状态本身，直接读它比对比截图更可靠。
  debug: {
    plot: (col: number, row: number) => ({ ...farm.plotAt(col, row) }),
    // 农田屏那块田（2026-11-21）：与 plot 同一形状，供端到端验证分区与存档
    fieldPlot: (col: number, row: number) => ({ ...farm.fieldPlotAt(col, row) }),
    fieldLifecycle: (col: number, row: number) => farm.fieldLifecycleAt(col, row),
    fieldSize: () => ({ cols: farm.fieldWidth, rows: farm.fieldHeight }),
    // 端到端用：直接在农田格上做一次操作（不传工具 = 跳过工具门槛）
    fieldAct: (col: number, row: number, seedItemId: string | null = null) =>
      farm.actField(col, row, { seedItemId }),
    // 端到端用：探针直接改数据后重铺农田精灵（正常玩法由 act() 自己刷新）
    fieldRefresh: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugRefreshFieldPlots: () => void;
      };
      scene.debugRefreshFieldPlots();
      return true;
    },
    // 端到端用：院子菜畦的一次操作与重铺（2026-11-21 作物插画重制时补，
    // 让截图脚本能把不同品种摆成熟期，验证插画在引擎里的实际观感）
    yardAct: (col: number, row: number, seedItemId: string | null = null) =>
      farm.act(col, row, { seedItemId }),
    yardLifecycle: (col: number, row: number) => farm.lifecycleAt(col, row),
    // 仅供截图/视觉核对：把一格直接置为成熟作物（理由见 farmSystem.debugSetMature）
    yardMature: (col: number, row: number, cropId: string) =>
      farm.debugSetMature(col, row, cropId, false),
    fieldMature: (col: number, row: number, cropId: string) =>
      farm.debugSetMature(col, row, cropId, true),
    yardRefresh: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugRefreshPlots: () => void;
      };
      scene.debugRefreshPlots();
      return true;
    },
    day: () => time.currentDay,
    // 立刻存盘（测试「读档后一次性节点不重播」用）
    save: () => saveNow(),
    money: () => economy.money,
    teleport: (col: number, row: number) => bus.emit('debug:teleport', { col, row }),
    // 切换手持农具：工具门槛上线后，测试必须先选对工具才能锄地/播种/浇水/收获
    tool: (id: string) => bus.emit('tool:changed', { tool: id as ToolId }),
    // 大地图：任意世界格直传（村/河等农田格之外的区域测试用）
    warp: (x: number, y: number) => bus.emit('debug:warp', { x, y }),
    // 测试专用：灌入大量埋点记录（模拟长时间游玩），
    // 用来验证「埋点变多后切地图是否还会卡」
    spamAnalytics: (n: number) => {
      for (let i = 0; i < n; i += 1) {
        bus.emit('plot:acted', { x: i % 20, y: Math.floor(i / 20) % 13, action: 'till' });
      }
      return true;
    },
    // 测试专用：人为把过渡卡在「全黑 + transitioning=true」，
    // 用来验证看门狗能不能自动救回来（黑屏这类问题的防线自检）
    forceStuck: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugBreakTransition: () => void;
      };
      scene.debugBreakTransition();
      return true;
    },
    // 相机与过渡的完整状态（黑屏类问题定位用）
    cam: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        cameras: { main: Phaser.Cameras.Scene2D.Camera };
        transitioning: boolean;
        px: number; py: number; tx: number; ty: number;
      };
      const cam = scene.cameras.main;
      const fx = (cam as unknown as {
        fadeEffect: { isRunning: boolean; isComplete: boolean; direction: boolean; alpha: number };
      }).fadeEffect;
      const bounds = cam.getBounds();
      return {
        scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom,
        vwX: cam.worldView.x, vwY: cam.worldView.y, vwW: cam.worldView.width, vwH: cam.worldView.height,
        bounds: { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height },
        fade: { running: fx?.isRunning, complete: fx?.isComplete, direction: fx?.direction, alpha: fx?.alpha },
        transitioning: scene.transitioning,
        px: scene.px, py: scene.py, tx: scene.tx, ty: scene.ty,
      };
    },
    // 相机可视区（渲染时钳制过的实际矩形）—— 世界坐标点击换算以它为准
    camera: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        cameras: { main: Phaser.Cameras.Scene2D.Camera & { worldView: Phaser.Geom.Rectangle } };
      };
      const view = scene.cameras.main.worldView;
      const b = scene.cameras.main.getBounds();
      return { x: view.x, y: view.y, w: view.width, h: view.height, bounds: { x: b.x, y: b.y, w: b.width, h: b.height } };
    },
    /**
     * 相机当前**锁定在哪个区域**（测试用）。
     *
     * 2026-10-08 给相机加了底部余量（bounds 下沿 +HUD 高度、中心下移 HUD/2），
     * 于是「相机 y 等于某个数」这种写死的期望值全部失效 ——
     * 而且那种断言本来就不该存在：改一次布局就得改一次测试。
     *
     * 改验**性质**：相机的可视区必须落在它锁定的那个区域内。
     * 区域顶从 worldView 与角色行号一起推，测试只要问「区域对不对」。
     */
    cameraRegion: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        regionId: string;
        cameras: { main: Phaser.Cameras.Scene2D.Camera & { worldView: Phaser.Geom.Rectangle } };
      };
      const v = scene.cameras.main.worldView;
      return { region: scene.regionId, top: Math.round(v.y), bottom: Math.round(v.y + v.height) };
    },
    /** 临时诊断：列出 FarmScene 内指定前缀的 image 精灵 key/位置/可见性/纹理是否存在（递归 container） */
    propSpriteDump: (prefix = 'sjy-prop-') => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        textures: Phaser.Textures.TextureManager;
        children: { list: Phaser.GameObjects.GameObject[] };
      };
      const out: Array<Record<string, unknown>> = [];
      const walk = (obj: Phaser.GameObjects.GameObject, parent: string): void => {
        const im = obj as Phaser.GameObjects.Image;
        const cont = obj as Phaser.GameObjects.Container;
        if (im && im.texture && im.texture.key && im.texture.key.startsWith(prefix)) {
          const b = im.getBounds();
          out.push({
            key: im.texture.key,
            x: Math.round(im.x),
            y: Math.round(im.y),
            sx: Number(im.scaleX.toFixed(3)),
            sy: Number(im.scaleY.toFixed(3)),
            dw: Math.round(im.displayWidth),
            dh: Math.round(im.displayHeight),
            alpha: Number(im.alpha.toFixed(2)),
            visible: im.visible,
            active: im.active,
            worldVisible: (im as unknown as { worldVisible: boolean }).worldVisible,
            bx: Math.round(b.x),
            by: Math.round(b.y),
            bw: Math.round(b.width),
            bh: Math.round(b.height),
            tex: scene.textures.exists(im.texture.key),
            parent,
          });
        }
        if (cont && cont.list) cont.list.forEach((c) => walk(c, cont.type || 'container'));
      };
      for (const obj of scene.children.list) walk(obj, 'root');
      return out;
    },
    /** 场景里各类杂物精灵的可见数（排查「草和石头没了」） */
    debrisSpriteStats: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debrisSprites: Map<string, Phaser.GameObjects.Image[]>;
      };
      let total = 0;
      let visible = 0;
      for (const list of scene.debrisSprites.values()) {
        for (const im of list) {
          total += 1;
          if (im.visible) visible += 1;
        }
      }
      return { total, visible, groups: scene.debrisSprites.size };
    },
    /**
     * 素材图集加载状态（批0 护栏）。
     *
     * sheetLoaded = 图集纹理是否进了缓存；图集在但清单帧号取不到帧 = 切分尺寸 /
     * 帧号写错。与音频 `__SFX_MISSING__` 同一思路：localhost 文件齐全时容易漏，
     * 端到端跑一次 smoke 即可发现「声明了却没加载到」。
     */
    assetTextures: () => {
      const sheetLoaded = game.textures.exists(TINY_FARM_SHEET.key);
      let missingFrames: number[] = [];
      if (sheetLoaded) {
        const tex = game.textures.get(TINY_FARM_SHEET.key);
        missingFrames = allDebrisFrames().filter((f) => !tex.has(String(f)));
      }
      return { sheetLoaded, missingFrames };
    },
    /**
     * 草帧描边重着色核对：统计草帧里残留的深褐紫描边像素与新深绿描边像素。
     * 后处理生效时 oldOutline 应为 0、freshOutline > 0；图集未加载则 loaded=false。
     */
    weedOutlineStats: () => {
      if (!game.textures.exists(TINY_FARM_SHEET.key)) return { loaded: false };
      const tex = game.textures.get(TINY_FARM_SHEET.key);
      const src = tex.getSourceImage() as unknown as HTMLImageElement | HTMLCanvasElement;
      if (!src || !src.width) return { loaded: true, readable: false };
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const ctx = c.getContext('2d');
      if (!ctx) return { loaded: true, readable: false };
      ctx.drawImage(src, 0, 0);
      const img = ctx.getImageData(0, 0, c.width, c.height).data;
      const cols = TINY_FARM_SHEET.columns;
      const fw = TINY_FARM_SHEET.frameWidth;
      const fh = TINY_FARM_SHEET.frameHeight;
      const or = (SHEET_OUTLINE >> 16) & 255;
      const og = (SHEET_OUTLINE >> 8) & 255;
      const ob = SHEET_OUTLINE & 255;
      const nr = (WEED_OUTLINE_TINT >> 16) & 255;
      const ng = (WEED_OUTLINE_TINT >> 8) & 255;
      const nb = WEED_OUTLINE_TINT & 255;
      let oldOutline = 0;
      let freshOutline = 0;
      for (const frame of TINY_FARM_DEBRIS.weed) {
        const row = Math.floor(frame / cols);
        const col = frame % cols;
        for (let y = 0; y < fh; y += 1) {
          for (let x = 0; x < fw; x += 1) {
            const i = ((row * fh + y) * c.width + (col * fw + x)) * 4;
            if (img[i + 3] === 0) continue;
            if (img[i] === or && img[i + 1] === og && img[i + 2] === ob) oldOutline += 1;
            else if (img[i] === nr && img[i + 1] === ng && img[i + 2] === nb) freshOutline += 1;
          }
        }
      }
      return { loaded: true, oldOutline, freshOutline };
    },
    /** 相机 bounds 比区域多出的那一条（给底部 HUD 留的滚动余量） */
    hudMargin: () => Math.round(HUD_BOTTOM_H),
    /** 各区域的顶边 y（测试用，别在测试里写死） */
    regionTops: () => {
      const out: Record<string, number> = {};
      for (const id of REGION_ORDER) out[id] = regionTop(id);
      return out;
    },
    // 背包容量与物品（制造/扩容验证用，只读）
    bag: () => ({ used: inventory.usedSlots, capacity: inventory.capacity }),
    count: (itemId: string) => inventory.countOf(itemId),
    // 背包全部格子明细（端到端卖收成前定位产物 id 用，只读）
    bagItems: () => inventory.entries().map((s) => ({ itemId: s.itemId, count: s.count })),
    /**
     * 端到端用：直接走牌价卖出编排（与摊位「卖 1」按钮同一入口 economy.sell）。
     *
     * 摊位是 applyModalScale 弹窗：设计坐标叠加 legacyOffsetX 横移 + baseCanvasZoom，
     * headless 坐标链路曾多次点空（按钮画在那里、点击却没反应）。这里验的是
     * 「收成出背包 → 钱累加」这条结算链本身；按钮能不能点得到由截图与人工使用确认
     * （与 clickClose 探针同一取舍）。
     */
    sell: (itemId: string, qty = 1) => {
      const r = economy.sell(itemId, qty);
      return r.ok
        ? { ok: true, qty: r.qty, total: r.total, money: r.money }
        : { ok: false, reason: r.reason };
    },
    /**
     * 走到门/路牌上并触发传送（走 FarmScene 的真实路径 useDoor）。
     *
     * 为什么要有这个：headless 里合成按键（F / 右键）不可靠，而「切区域」又是
     * 「一屏一区」的核心路径 —— 没有探针就验不到它。
     * 返回落位后的位置与相机，用来断言「人和画面一起换了区」。
     */
    useDoor: (x: number, y: number) => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugUseDoorAt: (x: number, y: number) => boolean;
      };
      return scene.debugUseDoorAt(x, y);
    },
    // 测试专用：直接发放材料，免得为了验一次制造要先清半小时杂物
    give: (itemId: string, qty = 1) => inventory.add(itemId, qty).ok,
    // 杂物清单（测试用）：找出杂草/石块所在的格。
    // 直接扫农田网格而不是读存档 —— 存档只在特定操作时落盘，开局前还没有。
    debris: () => {
      const out: Array<{ col: number; row: number; kind: string }> = [];
      for (let row = 0; row < farm.height; row += 1) {
        for (let col = 0; col < farm.width; col += 1) {
          const kind = farm.debrisAt(col, row);
          if (kind) out.push({ col, row, kind });
        }
      }
      return out;
    },
    // 测试专用：把已播种的地块推进到成熟。
    // 可用性测试的「任务二（收获换钱）」需要一块成熟的田，而正常生长要
    // 6–12 个游戏日且每天得浇水 —— 现场等不起，必须预先布置前置状态
    ripen: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { debugRipen: () => number };
      return scene.debugRipen();
    },
    // 钓鱼线的只读计数
    bait: () => inventory.countOf(BAIT_ID),
    // 钓鱼状态（两段式验证用）：状态机 / 力度 / 浮标落点 / 鱼影 / 张力进度
    fishing: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        fishing: string;
        chargePower: number;
        bobber: { x: number; y: number } | null;
        fishGoal: { x: number; y: number } | null;
        tensionState: { progress: number; status: string; elapsedMs: number } | null;
        tensionPointer: number;
        tensionCfg: { durationMs: number } | null;
        lastTensionCenter: number;
        lastTensionWidth: number;
        lastTensionResult: 'success' | 'failed' | null;
        tensionBarRect: () => { x: number; y: number; w: number; h: number };
      };
      return {
        state: scene.fishing,
        power: scene.chargePower,
        bobber: scene.bobber,
        goal: scene.fishGoal,
        result: scene.lastTensionResult,
        tension: scene.tensionState
          ? {
              progress: scene.tensionState.progress,
              status: scene.tensionState.status,
              pointer: scene.tensionPointer,
              center: scene.lastTensionCenter,
              width: scene.lastTensionWidth,
              durationMs: scene.tensionCfg?.durationMs ?? 0,
              bar: scene.tensionBarRect(),
            }
          : null,
      };
    },
    // 音效播放留痕（由 SfxScene 挂到 globalThis，供「这一步真的响了吗」的断言）
    sfxLog: () => (globalThis as unknown as { __SFX_LOG__?: string[] }).__SFX_LOG__ ?? [],
    // 背景音乐是否在跑。无头环境听不到声，能验证的只有「调度器活着、没抛异常」
    bgm: () => {
      const scene = game.scene.getScene('SfxScene') as unknown as {
        bgm?: { isPlaying: boolean } | null;
      };
      return { playing: scene.bgm?.isPlaying ?? false };
    },
    /**
     * 音频链路状态（2026-10-03）。
     *
     * 「更柔和」是听感改动，无头环境验证不了 —— 但**链路本身**可以验：
     * 全局低通有没有真的装上、三条音源是不是都汇到它上面、响度归一化
     * 系数有没有真的乘进去。这些没生效的话，改动等于没做。
     */
    audioChain: () => {
      const scene = game.scene.getScene('SfxScene') as unknown as {
        debugAudioChain: () => unknown;
      };
      return scene.debugAudioChain();
    },
    // 清空音效留痕：每次断言前调用，避免读到上一步的残留
    clearSfxLog: () => {
      const log = (globalThis as unknown as { __SFX_LOG__?: string[] }).__SFX_LOG__;
      if (log) log.length = 0;
      return true;
    },
    // 场景里所有可见文字的包围盒（世界坐标），供测试检测「文字重叠」
    texts: () => {
      const out: Array<{ scene: string; t: string; x: number; y: number; w: number; h: number }> = [];
      for (const key of ['UIScene', 'FarmScene', 'MetricsScene']) {
        const sc = game.scene.getScene(key) as unknown as {
          children?: { list: Array<{ type: string; visible: boolean; text?: string; getBounds: () => Phaser.Geom.Rectangle }> };
        } | null;
        // 未启动过的场景没有显示列表 —— 直接读 children.list 会抛异常
        if (!sc?.children) continue;
        for (const c of sc.children.list) {
          if (c.type === 'Text' && c.visible && c.text && c.text.trim()) {
            const b = c.getBounds();
            out.push({ scene: key, t: c.text.slice(0, 24), x: b.x, y: b.y, w: b.width, h: b.height });
          }
        }
      }
      return out;
    },
    fish: () => inventory.countOf(FISH_ID),
    // 剧情状态：当前篇章、已完成节点、已触发事件（只读，供 e2e 断言一次性与幂等）
    story: () => ({
      act: story.currentAct(),
      nodes: story.completedNodes(),
      events: story.triggeredEvents(),
    }),
    // 三位邻居当下的站位格（日程落位结果，供 e2e 与截图核对）
    npcCells: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        npcViews: Map<string, { cell: { x: number; y: number } }>;
      };
      return [...scene.npcViews.entries()].map(([id, v]) => ({ id, cell: { ...v.cell } }));
    },
    // 角色位置（世界像素）与所在格 —— 验证半步移动与门口传送用
    pos: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        px: number; py: number; tx: number; ty: number; frames: number;
      };
      return { px: scene.px, py: scene.py, tx: scene.tx, ty: scene.ty, frames: scene.frames };
    },
    // 直接触发一次邻居交谈（绕过点击命中），用于二分定位对话链路问题
    interact: (npcId: string) => bus.emit('npc:interact', { npcId }),

    // ---- 村道告示板 / 委托交差（A5 界面）----
    questBoard: () => quest.board().map((entry) => ({
      day: entry.day,
      templateId: entry.template.id,
      npcId: entry.template.npcId,
      itemId: entry.template.itemId,
      qty: entry.template.qty,
      rewardMoney: entry.template.rewardMoney,
      done: entry.done,
      expired: entry.expired,
    })),
    questBoardCell: () => ({ ...QUEST_BOARD }),
    /** 走场景告示板热区自身的 pointerdown，包含「必须走近」的距离校验 */
    clickQuestBoard: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        questBoardHit?: { emit: (event: string) => void };
      };
      if (!scene.questBoardHit) return false;
      scene.questBoardHit.emit('pointerdown');
      return true;
    },
    questPanelRows: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugQuestPanelRows: () => Array<{ day: number; status: string; muted: boolean }>;
      };
      return ui.debugQuestPanelRows();
    },
    questButton: () => {
      if (!game.scene.isActive('DialogueScene')) return null;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugQuestButton?: () => { label: string; enabled: boolean; visible: boolean };
      } | null;
      return scene?.debugQuestButton?.() ?? null;
    },
    clickQuest: () => {
      if (!game.scene.isActive('DialogueScene')) return false;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugClickQuest?: () => boolean;
      } | null;
      return scene?.debugClickQuest?.() ?? false;
    },
    // ---- 送礼面板（A4 界面）----
    giftEntry: () => {
      if (!game.scene.isActive('DialogueScene')) return null;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugGiftEntry?: () => { visible: boolean };
      } | null;
      return scene?.debugGiftEntry?.() ?? null;
    },
    openGift: () => {
      if (!game.scene.isActive('DialogueScene')) return false;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugOpenGift?: () => boolean;
      } | null;
      return scene?.debugOpenGift?.() ?? false;
    },
    giftPanel: () => {
      if (!game.scene.isActive('DialogueScene')) return { open: false, rows: [] };
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugGiftPanel?: () => {
          open: boolean;
          rows: Array<{ itemId: string; name: string; count: number; taste: string; enabled: boolean }>;
        };
      } | null;
      return scene?.debugGiftPanel?.() ?? { open: false, rows: [] };
    },
    clickGift: (itemId: string) => {
      if (!game.scene.isActive('DialogueScene')) return false;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugClickGift?: (id: string) => boolean;
      } | null;
      return scene?.debugClickGift?.(itemId) ?? false;
    },
    closeGift: () => {
      if (!game.scene.isActive('DialogueScene')) return false;
      const scene = game.scene.getScene('DialogueScene') as unknown as {
        debugCloseGift?: () => boolean;
      } | null;
      return scene?.debugCloseGift?.() ?? false;
    },
    closeDialogue: () => {
      if (game.scene.isActive('DialogueScene')) game.scene.stop('DialogueScene');
      return !game.scene.isActive('DialogueScene');
    },

    // ---- 门口出货箱（A6 界面）----
    deliveryBoxCell: () => ({ ...DELIVERY_BOX }),
    /** 走箱子热区自身的 pointerdown，包含「必须走近」的距离校验 */
    clickDeliveryBox: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        deliveryBoxHit?: { emit: (event: string) => void };
      };
      if (!scene.deliveryBoxHit) return false;
      scene.deliveryBoxHit.emit('pointerdown');
      return true;
    },
    deliveryRows: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugDeliveryRows: () => Array<{ index: number; kind: 'box' | 'bag'; itemId: string; qty: number }>;
      };
      return ui.debugDeliveryRows();
    },
    clickDeliveryRow: (index: number) => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugClickDeliveryRow: (i: number) => boolean;
      };
      return ui.debugClickDeliveryRow(index);
    },
    deliveryPending: () => ({ count: delivery.pendingCount(), total: delivery.pendingTotal(), entries: delivery.entries() }),

    // ---- 畜牧（B3 阶段 2）----
    // 在栏牲口快照（系统层数据，供 e2e 断言售出过滤 / 心情 / 饲喂 / 配额）
    animals: () => animal.list(),
    // 调试：内部挂账日期 + 已收标记，核对读档不会把收过的蛋补回来
    animalStates: () => animal.debugStates(),
    // 食槽存量快照（草料 / 精饲料 / 合计）
    feederStock: () => feeder.snapshot(),
    // 等价于右键某只牲口：打开信息面板（绕过合成右键命中）
    inspectAnimal: (animalId: string) => bus.emit('animal:inspect', { animalId }),
    // 村西鸡窝：每窝对应鸡的今日蛋量 + 有蛋的窝数（验证蛋只看畜牧产出）
    coopEggs: () => ({
      nestCount: coopEggNestCount(world),
      nests: COOP_NEST_CHICKEN_IDS.map((chickenId, i) => ({ index: i, chickenId, yield: coopNestYield(world, i) })),
    }),
    // 等价于点一下食槽：走真实「放一份料 → 未喂牲口来吃」路径（喂食 e2e 用）
    troughFeed: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { onTroughClicked: () => void };
      return new Promise((resolve) => {
        game.events.once(Phaser.Core.Events.POST_STEP, () => {
          resolve({ stock: feeder.snapshot(), animals: animal.list() });
        });
        scene.onTroughClicked();
      });
    },
    // 等价于畜牧面板「收下」：走 collectAnimalProduct，验证收面板蛋后窝里的蛋同步消失
    collectAnimal: (animalId: string) => collectAnimalProduct(world, animalId),
    // 阶段 3：各物种在栏数 / 当前容量（核对添购入栏与扩舍扩容）
    animalCapacity: () => ({
      chicken: { count: animal.countOf('chicken'), capacity: animal.capacityOf('chicken') },
      pig: { count: animal.countOf('pig'), capacity: animal.capacityOf('pig') },
      cow: { count: animal.countOf('cow'), capacity: animal.capacityOf('cow') },
    }),
    // 等价于棚舍面板「添购」：走 session.buyAnimal，含容量与钱校验、当场扣款存档
    buyAnimal: (species: SpeciesId) => sessionBuyAnimal(world, species),
    // 等价于棚舍面板「扩舍」：走 session.expandBarn，含封顶与钱校验、当场扣款存档
    expandBarn: (species: SpeciesId) => sessionExpandBarn(world, species),
    // 测试专用：把钱设到指定数额（验添购 / 扩舍的扣款与余额校验）
    grantMoney: (amount: number) => economy.load({ money: amount }),
    /** 开局启动资金（验二周目金钱结转口径用，只读） */
    initialMoney: () => INITIAL_MONEY,
    /** 已造的工具升级（验二周目工具等级保留用，只读） */
    toolUpgrades: () => ({ ...upgrades }),
    // 等价于制造面板点一行：走 craft 系统原子结算（验火腿深加工链路）
    craftRecipe: (recipeId: string) => craft.craft(recipeId),
    // 等价于货郎材料包一行：走 session.buyMaterialPack（验草料直购链路）
    buyPack: (kind: MaterialPackKind) => sessionBuyMaterialPack(world, kind),
    // 场景里每只牲口的落点（世界格）：验证 7 只都迁到了村东，不再留旧院圈
    animalCells: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        animalViews: Map<string, { cell: { x: number; y: number } }>;
      };
      return [...scene.animalViews.entries()].map(([id, v]) => ({ id, x: v.cell.x, y: v.cell.y }));
    },
    // 阶段 3 围栏：某格是否可走（验东缘阻挡与小门 / 窝位放行）
    walkable: (x: number, y: number) => isWalkableTile(x, y),

    // ---- 埋点指标面板（流程表 5.6）----
    //
    // 面板上显示的一切都从这几个探针读得到，且走的是**同一个函数**
    // （computeMetrics）。端到端测试因此可以断言「面板说完成率 1/4」，
    // 而不必去认屏幕上的像素 —— 也保证了测试验的正是面板真正用的那份换算。
    metrics: () => computeMetrics(analytics.all(), Date.now()),
    /** 记录条数（判「这一步有没有被采集」） */
    analyticsCount: () => analytics.all().length,
    /** 最近若干条事件的「事件名 + 相对开局的毫秒」—— 断言采集顺序用 */
    /** 当前时空的全部埋点（不加窗口；查「某事件发生过几次」用它） */
    analyticsAll: () => analytics.all().map((r) => ({ name: r.name, ts: r.ts })),
    analyticsRecent: (n = 10) => {
      const all = analytics.all();
      return all.slice(-n).map((r) => ({ name: r.name, ts: r.ts }));
    },
    /** 与面板「导出 CSV」按钮产出的内容完全一致 */
    analyticsCsv: () => toCsv(analytics.all(), Date.now()),
    /** 与面板「导出 JSON」按钮产出的内容完全一致 */
    analyticsJson: () =>
      buildExport(
        [...analytics.all()],
        { participant: 'debug', exportedAt: new Date().toISOString(), appVersion: '0.1.0' },
        Date.now(),
      ),
    /** 清空并重落零点，等价于面板上的「清空数据」 */
    analyticsClear: () => {
      analytics.clear();
      bus.emit('session:start', {
        at: Date.now(),
        firstVisit: false,
        viewport: { w: window.innerWidth, h: window.innerHeight },
      });
      return analytics.all().length;
    },
    /**
     * 开合指标面板（F10 的等价入口）。
     * 用 SceneManager.start 而非 ScenePlugin.launch —— 这里是模块作用域，
     * 手里只有 game.scene（管理器），没有某个场景的 this.scene。
     * 二者最终走的是同一个 start，效果一致。
     */
    /** 开合操作说明面板（H 的等价入口；headless 测试里合成按键不可靠） */
    helpPanel: (open: boolean) => {
      const ui = game.scene.getScene('UIScene') as unknown as { toggleHelpPanel: (o?: boolean) => void };
      ui.toggleHelpPanel(open);
      return true;
    },

    /**
     * 点某个产出物（走 FarmScene 的**真实路径**，含点位记录），返回当天已摘的点位序号。
     *
     * 与 facilityUse 的区别：后者直接调系统层，验证的是「结算对不对」；
     * 这个走场景层，验证的是「玩家点的那一颗是不是真的灭掉了」——
     * 曾经按「前 N 个亮」来画，摘第三颗灭的却是第一颗，就是这类断言抓的。
     */
    /**
     * 点某个产出物（走 FarmScene 的**真实路径**，含点位记录）。
     *
     * 与 facilityUse 的区别：后者直接调系统层，验证「结算对不对」；
     * 这个走场景层，验证「玩家点的那一颗是不是真的灭掉了」——
     * 曾经按「前 N 个亮」来画，摘第三颗、灭的却是第一颗，就是这类断言抓的。
     */
    /** 某设施已摘掉/已采走的点位（e2e 用它取「点之前」的基线） */
    pickedSpots: (id: string) => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        pickedSpots: Map<string, Set<number>>;
      };
      return [...(scene.pickedSpots.get(id) ?? [])].sort((a, b) => a - b);
    },
    facilityPick: (id: string, spotIndex: number) => {
      const f = FACILITIES.find((x) => x.id === id);
      if (!f) return { result: { ok: false, message: `没有这个设施：${id}` }, picked: [], hits: 0 };
      const scene = game.scene.getScene('FarmScene') as unknown as {
        hitFacilitySpot: (f: Facility, i?: number) => void;
        pickedSpots: Map<string, Set<number>>;
      };
      // 走真实路径：点一下 = 敲一下。砍树第一下不该给木料（2026-10-04）
      //
      // 必须**等一拍**再读：hitFacilitySpot 内部是 deferAction（延后一帧执行，
      // 见那儿的注释 —— 输入回调里直接改状态会与 Phaser 的命中测试打架）。
      // 同步读会读到「还没点」的状态，`picked` 恒为空。
      return new Promise((resolve) => {
        game.events.once(Phaser.Core.Events.POST_STEP, () => {
          resolve({
            result: { ok: true, message: '' },
            picked: [...(scene.pickedSpots.get(id) ?? [])].sort((a, b) => a - b),
            hits: facility.hitProgress(f, spotIndex),
          });
        });
        scene.hitFacilitySpot(f, spotIndex);
      });
    },

    /** 菜单是否开着（2026-10-04：点菜单项后必须自动收回） */
    /**
     * 2026-10-04：统一关闭按钮的探针。
     *
     * 验两件事：① 每个面板都有叉号 ② 位置都在**右上角**。
     * 「有没有」截图能看，「位置是否统一」只能靠数据断言 ——
     * 而「不统一」正是玩家找不到出口的原因。
     */
    closeButtons: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugCloseButtons: () => Array<{ panel: string; x: number; y: number }>;
      };
      return ui.debugCloseButtons();
    },
    /** 某个面板当前是否开着（只读 —— 别用 openPanel 来查，它会顺手把面板打开） */
    panelOpen: (id: string) => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugPanelOpen: (i: string) => boolean } | null;
      return ui ? ui.debugPanelOpen(id) : false;
    },
    /** 打开某个面板（craft / fish / volume / help / menu），返回是否开成了 */
    openPanel: (id: string) => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        toggleCraftPanel: (o?: boolean) => void;
        toggleFishPanel: (o?: boolean) => void;
        toggleVolumePanel: (o?: boolean) => void;
        toggleHelpPanel: (o?: boolean) => void;
        toggleMenuPanel: (o?: boolean) => void;
        toggleCollectionPanel: (o?: boolean) => void;
        toggleSkillPanel: (o?: boolean) => void;
        toggleQuestPanel: (o?: boolean) => void;
        toggleDeliveryPanel: (o?: boolean) => void;
        debugPanelOpen: (id: string) => boolean;
      };
      if (id === 'craft') ui.toggleCraftPanel(true);
      else if (id === 'fish') ui.toggleFishPanel(true);
      else if (id === 'volume') ui.toggleVolumePanel(true);
      else if (id === 'help') ui.toggleHelpPanel(true);
      else if (id === 'menu') ui.toggleMenuPanel(true);
      else if (id === 'collection') ui.toggleCollectionPanel(true);
      else if (id === 'skill') ui.toggleSkillPanel(true);
      else if (id === 'quest') ui.toggleQuestPanel(true);
      else if (id === 'delivery') ui.toggleDeliveryPanel(true);
      return ui.debugPanelOpen(id);
    },
    /** 流速下拉是否展开（2026-10-04：改成下拉选择，不再点一下循环） */
    speedDropdownOpen: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugSpeedDropdownOpen: () => boolean };
      return ui.debugSpeedDropdownOpen();
    },
    /** 下拉里列出的全部档位（要能一次看到所有选项） */
    speedOptions: () => SPEED_OPTIONS.slice(),
    /**
     * 点某个面板的关闭叉号（2026-10-04）。
     *
     * 为什么用 emit 而不是派发鼠标事件：e2e 的坐标换算链
     * （设计坐标 → 后备缓冲像素 → CSS 像素）里还叠着 applyModalScale 的
     * legacyOffsetX，且画布后备缓冲是窗口的 RENDER_SCALE 倍 ——
     * 我在这条链上试了四版换算都点不中（症状是「叉号明明画在那里」，
     * 排查成本远高于这段代码本身）。
     *
     * 这里直接走对象自己的 emit，等价于玩家点了那一下（Phaser 内部
     * 也是这么派发的），验的是**叉号接的那个回调对不对**。
     * 「能不能点得到」由截图与人工使用确认。
     */
    clickClose: (panel: string) => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugClickClose: (name: string) => boolean;
      };
      return ui.debugClickClose(panel);
    },
    /**
     * 世界（设计）坐标 → 视口 CSS 像素（2026-10-04）。
     *
     * e2e 要点 UI 元素，事件必须发在 CSS 坐标上。
     * 与 smoke.mjs 里 `toViewportRect` 的 t.scale × zoom 是**同一套换算** ——
     * 之前那条换算漏了 applyModalScale 带来的横向平移（modalShift），
     * 面板类界面一律点空。这里直接从 camera 拿现成的答案，不复算。
     */
    cssPoint: (wx: number, wy: number) => {
      const canvas = game.canvas;
      const rect = canvas.getBoundingClientRect();
      // ⚠️ 不要再乘 cam.zoom：那一步是「后备缓冲像素」，而画布后备缓冲是窗口的
      // RENDER_SCALE 倍（这里 2×）。乘两次就得到 3251 这种超出视口的坐标，
      // 点下去永远落空（症状：叉号明明在那儿，断言一直判失败）。
      // CSS 只需要「世界坐标 × (视口宽 / 设计视口宽)」。
      return {
        x: rect.left + (wx / viewportWidth()) * rect.width,
        y: rect.top + (wy / viewportHeight()) * rect.height,
      };
    },
    /** 开合流速下拉（走菜单那一行的回调，见 clickClose 里关于坐标换算的说明） */
    toggleSpeedDropdown: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { toggleSpeedDropdown: () => void };
      ui.toggleSpeedDropdown();
      return true;
    },
    /** 下层玩法输入此刻是否放行（2026-10-04：面板打开时必须为 false） */
    inputGateOpen: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { inputGateOpen: boolean } | null;
      return scene ? scene.inputGateOpen : true;
    },
    /** 当前手持工具（测「菜单里按数字不该换工具」） */
    toolNow: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { tool: string };
      return scene.tool;
    },
    /** 各点位当前是否还亮着（排查「牌子卡住不再计数」） */
    pickupVisible: (id: string) => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        facilityPickups: Map<string, Phaser.GameObjects.Image[]>;
      };
      const list = scene.facilityPickups.get(id) ?? [];
      return list.map((im) => im.visible);
    },
    /**
     * 某设施**数据层**认为还挂着的点位（不是画面上的可见性）。
     *
     * 与 `pickupVisible` 的区别很关键：那个读的是精灵的 `visible`，
     * 这个读的是 `isSpotAvailable()`。两者在「精灵已画但状态已摘」
     * 这类中间态下会不一致 —— 点按走的是后者，
     * 所以测试挑目标必须用后者，否则会挑到一个点不动的点位。
     */
    availableSpots: (id: string) => {
      const f = FACILITIES.find((x) => x.id === id);
      if (!f) return [];
      const n = (f.visual?.spots ?? []).length;
      const out: number[] = [];
      for (let i = 0; i < n; i += 1) if (facility.isSpotAvailable(f, i)) out.push(i);
      return out;
    },
    /** 某设施某个点位的世界坐标（格）。e2e 要走过去点，得先知道往哪走 */
    spotGrid: (id: string, spotIndex: number) => {
      const f = FACILITIES.find((x) => x.id === id);
      const sp = f?.visual?.spots?.[spotIndex];
      if (!sp) return null;
      return { x: Math.floor(sp.x / 32), y: Math.floor(sp.y / 32) };
    },
    /** 已拿走的点位序号 */
    picked: (id: string) => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        pickedSpots: Map<string, Set<number>>;
      };
      return [...(scene.pickedSpots.get(id) ?? [])].sort((a, b) => a - b);
    },
    /** 某点位已敲了几下（验证砍树的 3 下累积） */
    /**
     * 找 woods 里**离某格最近的一个树点位**（2026-10-16）。
     *
     * 为什么需要它：树林的点位表改过好几轮（18 棵 → 31 棵密铺网格），
     * 而 e2e 一直**写死站位**（比如 42,51）。改完点位那个位置附近
     * 什么都没有，按多少次空格都没反应 —— 看起来像「砍树坏了」，
     * 其实只是站错了地方（实测站位要差 2 格以上才触发 reach 检查）。
     *
     * 由测试问「最近的树在哪」，而不是把坐标写死：
     * 点位表再改，测试自动跟着走。
     */
    nearestTree: () => {
      const f = FACILITIES.find((x) => x.id === 'woods');
      const spots = f?.visual?.spots ?? [];
      const wood = new Set(f?.woodSpots ?? []);
      const out: Array<{ spot: number; x: number; y: number }> = [];
      spots.forEach((sp, i) => {
        if (!wood.has(i)) return;
        if (!facility.isSpotAvailable(f!, i)) return;
        out.push({ spot: i, x: Math.floor(sp.x / 32), y: Math.floor(sp.y / 32) });
      });
      return out;
    },
    /**
     * 离 (tx,ty) 最近的**菌丛**（拿镰刀采的那种，不是树）。
     *
     * 与 `nearestTreeTo` 成对：e2e 里「拿镰刀采菌」那几条也要站位，
     * 而菌丛的点位同样改过（密铺之后原来的 (41,55) 已经不是菌丛），
     * 写死坐标就会「按空格没反应」，看起来像闸门坏了。
     */
    nearestMushroomTo: (tx: number, ty: number) => {
      const f = FACILITIES.find((x) => x.id === 'woods');
      const spots = f?.visual?.spots ?? [];
      const wood = new Set(f?.woodSpots ?? []);
      let best: { spot: number; x: number; y: number } | null = null;
      let bestD = Infinity;
      spots.forEach((sp, i) => {
        if (wood.has(i)) return;
        if (!facility.isSpotAvailable(f!, i)) return;
        const gx = Math.floor(sp.x / 32);
        const gy = Math.floor(sp.y / 32);
        const d = Math.max(Math.abs(gx - tx), Math.abs(gy - ty));
        if (d < bestD) {
          bestD = d;
          best = { spot: i, x: gx, y: gy };
        }
      });
      return best;
    },
    /**
     * 离 (tx,ty) 最近的**当前还在场上的**树（站在它旁边就能砍）。
     *
     * 🔴 「还在场上」这个条件不能省（2026-10-16）：
     * 静态查最近的点位会返回**已经被砍掉的那棵** —— 它已经不在画面上了，
     * 走过去当然砍不动。症状是「按了 5 下树不倒、挥臂也没动」，
     * 看起来像砍树坏了，其实是选了一个不存在的目标。
     */
    nearestTreeTo: (tx: number, ty: number) => {
      const f = FACILITIES.find((x) => x.id === 'woods');
      const spots = f?.visual?.spots ?? [];
      const wood = new Set(f?.woodSpots ?? []);
      let best: { spot: number; x: number; y: number } | null = null;
      let bestD = Infinity;
      spots.forEach((sp, i) => {
        if (!wood.has(i)) return;
        if (!facility.isSpotAvailable(f!, i)) return;
        const gx = Math.floor(sp.x / 32);
        const gy = Math.floor(sp.y / 32);
        const d = Math.max(Math.abs(gx - tx), Math.abs(gy - ty));
        if (d < bestD) {
          bestD = d;
          best = { spot: i, x: gx, y: gy };
        }
      });
      return best;
    },
    /** 某点位要敲几下才结算（砍树下数改过，别在测试里写死） */
    hitsNeeded: (id: string, spot: number) => {
      const f = FACILITIES.find((x) => x.id === id);
      return f ? facility.hitsNeeded(f, spot) : -1;
    },
    hitProgress: (id: string, spot: number) => {
      const f = FACILITIES.find((x) => x.id === id);
      return f ? facility.hitProgress(f, spot) : -1;
    },
    /**
     * 某处设施的再生状态（2026-10-08）。
     *
     * 「砍掉的树要等几天才长回来」这件事在无头浏览器里也得能被验：
     * 光看 `remaining` 分不出「今天额度用完了」和「树还没长回来」，
     * 而这两种状态给玩家的话术与预期完全不同（见 facilitySystem.use）。
     */
    facilityRegrow: (id: string) => {
      const f = FACILITIES.find((x) => x.id === id);
      if (!f) return null;
      return {
        regrowDays: f.regrowDays ?? 1,
        available: facility.availableSpotIndices(f),
        regrowing: facility.regrowingSpotIndices(f),
        wait: facility.regrowingSpotIndices(f).map((i) => facility.spotRegrowIn(f, i)),
      };
    },
    /** 某格杂物的再生剩余天数（null = 没在等再生） */
    debrisRegrowIn: (col: number, row: number) => farm.debrisRegrowIn(col, row),
    /** 这一格当前有什么杂物（null = 没有） */
    debrisAt: (col: number, row: number) => farm.debrisAt(col, row),
    /** 清掉一格杂物（走系统层。验证「清掉的草会不会长回来」用） */
    clearDebris: (col: number, row: number) => farm.clearDebris(col, row),
    /**
     * 推进一个游戏日（走与「下一天」按钮**同一条**路径：session.advanceOneDay）。
     *
     * 为什么要有这个钩子：再生是**按天**发生的，验它至少要推进 5 天。
     * 而「下一天」按钮收在菜单里（先开菜单 → 再点按钮），点 5 次既慢又脆 ——
     * 菜单位置一调，测试就静默点到空处。这里直接走同一条编排函数，
     * 行为与玩家点按钮完全一致（含自动存档）。
     */
    advanceDay: () => advanceOneDay(),
    /** 各点位还要几天才回来（0 = 已回来）。测再生用 */
    regrowingIn: (id: string) => {
      const f = FACILITIES.find((x) => x.id === id);
      if (!f) return [];
      return facility.regrowingSpotIndices(f).map((i) => ({ spot: i, inDays: facility.spotRegrowIn(f, i) }));
    },
    /** 某设施的再生周期（天） */
    regrowDays: (id: string) => {
      const f = FACILITIES.find((x) => x.id === id);
      return f ? (f.regrowDays ?? 1) : -1;
    },
    /** 此刻有多少格杂物在等再生 */
    debrisRegrowing: () => {
      let n = 0;
      for (let row = 0; row < farm.height; row += 1) {
        for (let col = 0; col < farm.width; col += 1) {
          if (farm.debrisRegrowIn(col, row) !== null) n += 1;
        }
      }
      return n;
    },
    /**
     * 平行时空：当前各槽位（2026-10-13）。
     *
     * 为什么要有这组探针：时空选择面板**整块都是 Canvas 图形**，
     * e2e 要点某一行就得知道那一行的**屏幕绝对坐标**。
     * 而坐标由容器 anchor 决定（面板整体居中），
     * 测试自己算一遍公式 = 布局一改就静默点空 ——
     * 症状是「点了没反应」，很容易误判成功能坏了。
     * 所以坐标直接问场景，测试只负责点。
     */
    slots: () => save.listSlots(),
    activeSlot: () => save.activeSlot,
    /** 时空选择面板当前是否开着 */
    slotPanelOpen: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugSlotPanelOpen: () => boolean;
      } | null;
      return ui ? ui.debugSlotPanelOpen() : false;
    },
    /** 面板上第 i 行（时空条目）的中心点，设计坐标 */
    slotRowPoint: (i: number) => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugSlotRowPoint: (idx: number) => { x: number; y: number } | null;
      };
      return ui.debugSlotRowPoint(i);
    },
    /** 开合时空面板（测试用；启动时的自动弹出也走它） */
    toggleSlotPanel: (force?: boolean) => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugToggleSlotPanel: (v?: boolean) => void;
      };
      ui.debugToggleSlotPanel(force);
      return true;
    },
    /** 直接进入某个时空（跳过一次点击，验的是切换本身而不是点得准不准） */
    enterSlotById: (id: string) => enterSlot(id),
    /** 建一个新时空 */
    createSlot: (name: string) => {
      const r = createNewSlot(name);
      return r.ok ? { ok: true, id: r.slotId } : { ok: false, reason: r.reason };
    },
    /** 二周目继承开局：带一半金钱 / 全部种子 / 已造工具升级开新时空 */
    createPlusSlot: (name: string) => {
      const r = createNewGamePlusSlot(name);
      return r.ok ? { ok: true, id: r.slotId } : { ok: false, reason: r.reason };
    },
    /** 删掉某个时空 */
    deleteSlot: (id: string) => {
      deleteSlotById(id);
      return true;
    },
    /** 重命名某个时空（后端口径：空名 / 超长返回 false，不查重名） */
    renameSlot: (id: string, name: string) => renameSlotById(id, name),
    /** 导出当前激活时空为 JSON 字符串（无激活槽返回 null），供 e2e 核验存档往返 */
    exportJSON: () => save.exportJSON(),
    /** 从 JSON 字符串导入为新时空（不自动切入），返回会话层原始结果 */
    importJSON: (raw: string, rawName?: string) => save.importJSON(raw, rawName),
    menuOpen: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugMenuOpen: () => boolean } | null;
      return ui ? ui.debugMenuOpen() : false;
    },

    /** 说明面板是否开着（用来验「点菜单项后菜单让位给内容」） */
    helpOpen: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugHelpOpen: () => boolean } | null;
      return ui ? ui.debugHelpOpen() : false;
    },

    /** 说明面板滚动状态：偏移 / 内容高 / 可视高 / 内容子对象数 */
    helpScroll: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugHelpScroll: () => { scroll: number; contentH: number; viewH: number; children: number };
      } | null;
      return ui ? ui.debugHelpScroll() : null;
    },

    /** 制造面板滚动状态：偏移 / 内容高 / 可视高 / 内容子对象数 */
    craftScroll: () => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugCraftScroll: () => { scroll: number; contentH: number; viewH: number; children: number };
      } | null;
      return ui ? ui.debugCraftScroll() : null;
    },

    /** 提示条当前的不透明度（2026-10-04：应淡到 0，不能停在 0.3 半透明） */
    messageAlpha: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugMessageAlpha: () => number };
      return ui.debugMessageAlpha();
    },
    /**
     * 提示条当前写着什么。
     * 「点了没反应」和「被拒绝了」在状态上完全一样，只有这句话能区分 ——
     * 排查割草/砍树这类动作时，它比任何状态断言都先给出方向。
     */
    messageText: () => {
      const ui = game.scene.getScene('UIScene') as unknown as { debugMessageText: () => string };
      return ui?.debugMessageText?.() ?? '';
    },
    /** 主动发一条提示（测淡出逻辑时需要一条必定显示的消息做触发源） */
    uiMessage: (text: string, kind: 'info' | 'success' | 'warn') => {
      bus.emit('ui:message', { text, kind });
      return true;
    },
    /** 模拟一次成就解锁，弹解锁 toast（真机/回归复核用，不改动收集记录） */
    achievementUnlock: (label: string) => {
      bus.emit('achievement:unlocked', { achievementId: 'probe', label });
      return true;
    },

    metricsPanel: (open: boolean) => {
      // v2 DOM 试点：指标面板已迁到 DOM 覆盖层，开关与「是否开着」都读 DOM 面板单例。
      if (open) domMetricsPanel.open();
      else domMetricsPanel.close();
      return domMetricsPanel.isOpen();
    },
    /** DOM 指标面板当前渲染出的可见文本（冒烟用来断言「面板真的画出来了」） */
    domMetricsTexts: () => domMetricsPanel.texts(),
    /** 时空创建 / 重命名 DOM 弹窗当前是否开着 */
    slotDialogOpen: () => domSlotDialog.isOpen(),
    /** 弹窗可见文本（断言标题 / 继承清单真的渲染出来了） */
    slotDialogTexts: () => domSlotDialog.texts(),
    /** 弹窗输入框当前值 */
    slotDialogInput: () => domSlotDialog.inputValue(),
    /** 弹窗二周目勾选态（仅创建模式） */
    slotDialogPlus: () => domSlotDialog.plusChecked(),
    /** 触发首页「创建新时空」弹窗（直通场景方法，e2e 断言弹窗渲染用） */
    openSlotCreateDialog: () => {
      const sc = game.scene.getScene('TitleScene') as unknown as { openCreateDialog?: () => void } | null;
      sc?.openCreateDialog?.();
      return true;
    },
    /** 触发「重命名时空」弹窗（直通场景方法，e2e 断言弹窗渲染用） */
    openSlotRenameDialog: (id: string) => {
      const slot = save.listSlots().find((s) => s.id === id);
      if (!slot) return false;
      const sc = game.scene.getScene('TitleScene') as unknown as {
        openRenameDialog?: (slot: unknown) => void;
      } | null;
      sc?.openRenameDialog?.(slot);
      return true;
    },
    /** 任意场景主相机的状态（弹窗居中偏移的核对用） */
    sceneCam: (key: string) => {
      const sc = game.scene.getScene(key) as unknown as {
        cameras?: { main: Phaser.Cameras.Scene2D.Camera };
      } | null;
      const cam = sc?.cameras?.main;
      if (!cam) return null;
      return {
        scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom,
        w: cam.width, h: cam.height, x: cam.x, y: cam.y,
      };
    },
    // ---- 东侧设施（2026-10-01）----
    /** 六处设施今日的剩余次数 */
    facilityStatus: () => facility.status(),
    /**
     * 直接使用一处设施（绕开走位，用于二分定位交互链路）。
     *
     * @param tool 手持工具。不传 = 拿该设施需要的那件 ——
     *             「结算对不对」的断言不该被工具前置挡住；
     *             传 'hoe' 这类错工具可以显式验证工具前置是否生效。
     */
    facilityUse: (id: string, tool?: ToolId) => {
      const f = FACILITIES.find((x) => x.id === id);
      if (!f) return { ok: false, reason: 'not-found', message: `没有这个设施：${id}` };
      return facility.use(f, tool ?? f.tool);
    },
    /** 玩家所在格附近可交互的设施 id（判定「站对了地方没有」） */
    facilityHere: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { tx: number; ty: number };
      return facility.at(scene.tx, scene.ty)?.id ?? null;
    },
    /**
     * 某设施的产出物「有多少颗还看得见」（测试用）。
     *
     * 2026-10-02 摘掉的果子改成**真的消失**（之前是变暗留在树上，
     * 玩家的读法是「我摘了它怎么还在」）。这条断言守住「消失」而不是「变暗」。
     */
    facilityVisible: (id: string) => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugFacilityVisible: (fid: string) => { total: number; visible: number };
      };
      return scene.debugFacilityVisible(id);
    },
    /**
     * 每种物资点一下背包格会显示什么（测试用）。
     *
     * 「木料没有获取方式」这件事的根因不是来源缺失，而是**玩家不知道它能干什么**：
     * 捡到「木料」两个字之后没有任何地方告诉他用途，于是当成没用的东西。
     * 这条断言守住「点背包里的木料要说清它的用途与来源」。
     */
    materialHint: (itemId: string) => {
      const item = ITEM_BY_ID.get(itemId);
      return { kind: item?.kind ?? null, name: item?.name ?? null, desc: item?.desc ?? null };
    },
    /**
     * 场景里所有木牌/标语的文字（测试用）。
     * 林间那块「林间 · 拾取」路牌已删（2026-10-02）—— 立牌子反而把
     * 「可以进去捡东西的林子」说成了「这里有个需要操作的设施」。
     * 留着这个探针是为了让「又立起牌子来」这种回退能被断言抓到。
     */
    signTexts: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { debugSignTexts: () => string[] };
      return scene.debugSignTexts();
    },
    /** 人物各部件当前的旋转（走路摆腿 / 挥工具挥臂的自动化验法） */
    parts: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        debugParts: () => Record<string, number>;
      };
      return scene.debugParts();
    },
    /** 工具条 / 背包当前是否可见（屋内：工具条 false、背包 true） */
    hudVisible: (what: 'tool' | 'bag' = 'tool') => {
      const ui = game.scene.getScene('UIScene') as unknown as {
        debugHudVisible: (w?: 'tool' | 'bag') => boolean;
      };
      return ui.debugHudVisible(what);
    },

    /** 开合货郎摊位（测试用；等价于按 E） */
    shopToggle: (open: boolean) => {
      if (open) {
        if (!game.scene.isActive('ShopScene')) game.scene.start('ShopScene');
      } else if (game.scene.isActive('ShopScene')) {
        game.scene.stop('ShopScene');
      }
      return game.scene.isActive('ShopScene');
    },
    /**
     * FarmScene 的输入开关。
     * 用来验证模态面板真的把下层冻住了 —— 冻不住的话，主持人在面板上点一下
     * 就会在底下的地里留下一串真实埋点，而这种事在数据里看不出来。
     */
    inputEnabled: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as { input: { enabled: boolean } };
      return scene.input.enabled;
    },
  },
  };
}
