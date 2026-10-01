import Phaser from 'phaser';

import './style.css';
import { GRID_ORIGIN_Y, RENDER_SCALE, TILE, VIEW_HEIGHT, VIEW_WIDTH } from './config';
import { analytics, bus, economy, farm, inventory, time } from './context';
import { BAIT_ID, FISH_ID } from './data/items';
import type { ToolId } from './data/tools';
import { BOTTOM_BAR_LAYOUT } from './scenes/bottomBarLayout';
import { DialogueScene } from './scenes/DialogueScene';
import { FarmScene } from './scenes/FarmScene';
import { FestivalScene } from './scenes/FestivalScene';
import { MetricsScene } from './scenes/MetricsScene';
import { SfxScene } from './scenes/SfxScene';
import { ShopScene } from './scenes/ShopScene';
import { UIScene } from './scenes/UIScene';
import { buildExport, computeMetrics, toCsv } from './systems/metricsSystem';

/**
 * 入口：装配 Phaser 游戏实例。
 *
 * 场景注册顺序即渲染顺序 —— UIScene 在 FarmScene 之后注册，
 * 因此始终绘制在主场景之上；两者并行运行，互不切换。
 * ShopScene 与 DialogueScene 最后注册，按需由 UIScene 启停，盖在 HUD 之上。
 *
 * 画布尺寸 = 设计尺寸 × RENDER_SCALE。世界坐标仍是 960×640 那一套，
 * 各场景用相机 setZoom(RENDER_SCALE) 把世界铺满更大的后备缓冲，
 * 从而在大屏上不再被拉伸糊掉。详见 config.ts 中 RENDER_SCALE 的注释。
 */
const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: VIEW_WIDTH * RENDER_SCALE,
  height: VIEW_HEIGHT * RENDER_SCALE,
  backgroundColor: '#22301f',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  // 数组里只有第一个会自动启动（FarmScene），其余由它按需 launch。
  // MetricsScene 排在最后 = 需要时画在最上层。
  scene: [FarmScene, UIScene, SfxScene, ShopScene, DialogueScene, FestivalScene, MetricsScene],
};

// 右键是「切地图」的操作键（需求 10/17）：在页面级也拦掉浏览器右键菜单。
// Phaser 的 disableContextMenu 只覆盖画布，这里再兜一层 —— 菜单一旦弹出来，
// 玩家会以为「右键没反应」，这类困惑排查起来很费时间
document.addEventListener('contextmenu', (e) => e.preventDefault());

const game = new Phaser.Game(config);

/**
 * 供自动化测试读取的布局钩子（scripts/smoke.mjs 使用）。
 *
 * 它让测试能把「设计坐标」换算成屏幕坐标，而不必在测试脚本里重算一遍布局公式 ——
 * 否则每次调整界面（比如这次把渲染分辨率提到 2 倍、底部栏多一个按钮）
 * 都要同步改测试，漏改就静默点到空处、断言变红却看不出原因。
 *
 * 只读、无副作用，不参与任何玩法逻辑。改这些数值时不需要动测试。
 */
(globalThis as unknown as Record<string, unknown>).__SJY__ = {
  // 设计空间与网格
  viewWidth: VIEW_WIDTH,
  viewHeight: VIEW_HEIGHT,
  tile: TILE,
  gridOriginY: GRID_ORIGIN_Y,
  cols: farm.width,
  rows: farm.height,
  renderScale: RENDER_SCALE,
  // 底部栏（含三个操作按钮的中心坐标）
  bottomBar: BOTTOM_BAR_LAYOUT,
  // 只读状态探针：供端到端测试断言「游戏状态」而非像素指纹。
  // 像素指纹会受渲染细节（进度条微动、节气 tint、反锯齿）影响而雪崩 ——
  // 「状态没变」这个断言的本质是状态本身，直接读它比对比截图更可靠。
  debug: {
    plot: (col: number, row: number) => ({ ...farm.plotAt(col, row) }),
    day: () => time.currentDay,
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
      return {
        scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom,
        vwX: cam.worldView.x, vwY: cam.worldView.y, vwW: cam.worldView.width, vwH: cam.worldView.height,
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
      return { x: view.x, y: view.y, w: view.width, h: view.height };
    },
    // 背包容量与物品（制造/扩容验证用，只读）
    bag: () => ({ used: inventory.usedSlots, capacity: inventory.capacity }),
    count: (itemId: string) => inventory.countOf(itemId),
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
    // 钓鱼状态（蓄力抛竿的验证用）：状态机 / 力度 / 浮标落点
    fishing: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        fishing: string;
        chargePower: number;
        bobber: { x: number; y: number } | null;
      };
      return { state: scene.fishing, power: scene.chargePower, bobber: scene.bobber };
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
    // 角色位置（世界像素）与所在格 —— 验证半步移动与门口传送用
    pos: () => {
      const scene = game.scene.getScene('FarmScene') as unknown as {
        px: number; py: number; tx: number; ty: number; frames: number;
      };
      return { px: scene.px, py: scene.py, tx: scene.tx, ty: scene.ty, frames: scene.frames };
    },
    // 直接触发一次邻居交谈（绕过点击命中），用于二分定位对话链路问题
    interact: (npcId: string) => bus.emit('npc:interact', { npcId }),

    // ---- 埋点指标面板（流程表 5.6）----
    //
    // 面板上显示的一切都从这几个探针读得到，且走的是**同一个函数**
    // （computeMetrics）。端到端测试因此可以断言「面板说完成率 1/4」，
    // 而不必去认屏幕上的像素 —— 也保证了测试验的正是面板真正用的那份换算。
    metrics: () => computeMetrics(analytics.all(), Date.now()),
    /** 记录条数（判「这一步有没有被采集」） */
    analyticsCount: () => analytics.all().length,
    /** 最近若干条事件的「事件名 + 相对开局的毫秒」—— 断言采集顺序用 */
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
    metricsPanel: (open: boolean) => {
      // 两个方向都先问一句「现在是什么状态」再动手。
      // 直接对**从未启动过**的场景调 stop 会把它的内部状态弄坏，
      // 之后再 start 出来的场景，文字纹理是空的（setText 时 frame.data 为 null），
      // 表现为面板打开着、却整片是初始占位符 —— 这个坑在调试脚本里踩过一次。
      if (open) {
        if (!game.scene.isActive('MetricsScene')) game.scene.start('MetricsScene');
      } else if (game.scene.isActive('MetricsScene')) {
        game.scene.stop('MetricsScene');
      }
      return game.scene.isActive('MetricsScene');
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
