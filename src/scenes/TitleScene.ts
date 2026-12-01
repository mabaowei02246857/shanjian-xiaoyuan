import Phaser from 'phaser';

import { FONT_FAMILY, RENDER_SCALE } from '../config';
import { PALETTE } from '../data/palette';
import {
  baseCanvasZoom,
  onViewportChange,
  viewportCenterX,
  viewportHeight,
  viewportWidth,
} from '../layout';
import {
  bus,
  createNewGamePlusSlot,
  createNewSlot,
  deleteSlotById,
  renameSlotById,
  save,
  time,
} from '../context';
import type { SlotInfo } from '../systems/saveSystem';
import { domSlotDialog } from '../dom/slotDialog';
import { addText, refreshTextResolution } from './renderScale';
import { UI, MOTION, addPanelFrame } from './ui/theme';

/**
 * 标题 / 存档选择场景（TitleScene）—— 启动级路由的第一站。
 *
 * 链路：SplashScene（品牌动画）→ TitleScene（选择时空 / 管理时空 / 新开 / 二周目）→ FarmScene。
 *
 * 定位：这是游戏的一级界面路由入口。玩家在这里决定「进哪一条进度线」，
 * 而不是像以前那样开屏后被直接丢进农场。本场景只做选择与跳转，
 * 不承载任何玩法规则：读档 / 新建 / 删除 / 导入导出都委托给 context 里的会话层。
 *
 * 2026-12-01：把游戏内「时空管理」面板的能力上收到本页 —— 列表点选进入、
 * 行尾 ✕ 删除（二步确认）、全新开局、二周目（NG+）、导入 / 导出 JSON，
 * 命名走键盘输入。口径与游戏内时空面板保持一致，首页不再只有「选槽 + 新建」。
 *
 * URL 带 ?skipSplash=1 时由 SplashScene 直接进 FarmScene（自动化冒烟测试口径），
 * 不经过本场景。
 *
 * ## 相机缩放口径（与 UIScene 同一类固定界面）
 *
 * 本页是贴在屏幕上的固定界面，**不能**用 `applyRenderScale` / `currentZoom()`：
 * 那套含用户世界缩放因子 `userZoom`，而它默认就是最大档 2（给农场滚轮放大看地用的）。
 * 标题页在进农场之前就被 ×2 放大一倍，宽屏再叠加水平居中偏移，设计内容会被挤到
 * 只剩右下角一小块。固定界面一律取基础缩放 `baseCanvasZoom()`（不含 userZoom），
 * 与顶栏 / 菜单等常驻 UI 保持同一倍率。
 *
 * ## 容器坐标口径
 *
 * 木牌容器放在 `(cx, boardY)`、面板容器顶部锚定在 `PANEL_TOP`，其内部子元素一律用**相对容器原点的局部坐标**
 * （居中锚点 x=0、竖向以面板中点为 0）。Phaser 的 `container.add` 不会把世界坐标
 * 折算成局部坐标：若子元素再用绝对世界坐标摆，就会被容器原点二次叠加，整体偏到
 * 右下角。宽屏重排时只需平移容器 x，内部子元素自动跟随。
 */

// 天空三段暖带（与 SplashScene 同一套晨景色，保证开屏到标题页视觉连贯）
const SKY_TOP = 0xa9d3ee;
const SKY_MID = 0xe9ecc4;
const SKY_HORIZON = 0xf6d98a;
const HILL_FAR = 0x7aa066;
const HILL_NEAR = 0x5c9650;
const CLOUD = 0xffffff;

const PANEL_W = 380;
const ROW_H = 44;
const ROW_GAP = 10;
/** 面板顶部锚定 y（设计视口恒定 640 高）；面板向下延展，高度随行数变化 */
const PANEL_TOP = 180;

// 面板内部竖向分区（局部坐标，相对面板中点）
const HEADER_H = 40;
const PAD = 18;
const MSG_H = 22;
const BTN1_H = 40;
const BTN2_H = 34;
const BTN_GAP = 8;
const BTN_ROW_GAP = 8;

/** 删除 / 回程这类不可逆操作的二步确认窗口（毫秒） */
const CONFIRM_WINDOW_MS = 3000;
/** 提示条自动隐藏时长（毫秒） */
const TOAST_MS = 2600;

export class TitleScene extends Phaser.Scene {
  private leaving = false;
  private bg!: Phaser.GameObjects.Graphics;
  private titleBoard!: Phaser.GameObjects.Container;
  private panel!: Phaser.GameObjects.Container;
  private unsub: (() => void) | null = null;
  private busUnsub: Array<() => void> = [];

  // ---- 时空管理状态 ----
  private slotDeleteConfirm: { id: string; at: number } | null = null;
  private messageText!: Phaser.GameObjects.Text;
  private msgTimer: Phaser.Time.TimerEvent | null = null;
  private saveFileInput: HTMLInputElement | null = null;

  constructor() {
    super('TitleScene');
  }

  create(): void {
    // 回程 `scene.start('TitleScene')` 可能复用休眠实例：一次性离场标志与上一局的
    // 命名 / 删除确认 / 提示定时器都必须在每次 create 复位，否则残留状态会把
    // 删除 / 导出 / 再建局的首行守卫静默拦住，或留下重复定时器。
    this.leaving = false;
    this.slotDeleteConfirm = null;
    this.msgTimer?.remove();
    this.msgTimer = null;
    this.fixCamera();
    this.drawBackdrop();

    const cx = viewportCenterX();
    this.drawTitle(cx);
    this.buildPanel(cx);

    // 进场淡入：接住 Splash 开屏淡出 / 农场回程淡出留下的黑场，与 FarmScene 抵达淡入对称
    this.cameras.main.fadeIn(MOTION.arriveMs, 0, 0, 0);

    // 窗口尺寸变化：重设相机缩放 + 背景铺满 + 两块容器重新居中 + 文字纹理重渲
    this.unsub = onViewportChange(() => this.relayout());

    // 时空命名/改名 DOM 弹窗占用期间，冻结本场景自身的 Phaser 输入派发，
    // 避免画布之上的点击被下层遮罩/槽行误命中（与 UIScene 同一类模态冻结）。
    // 标题页会被回程复用休眠实例，先退掉上一轮残留订阅再重挂，防止叠加。
    this.busUnsub.forEach((off) => off());
    this.busUnsub = [];
    this.busUnsub.push(
      bus.on('slot-dialog:opened', () => {
        this.input.enabled = false;
      }),
      bus.on('slot-dialog:closed', () => {
        this.input.enabled = true;
      }),
    );
  }

  /** 固定界面相机：只用基础缩放，不乘用户世界缩放因子。 */
  private fixCamera(): void {
    const cam = this.cameras.main;
    cam.setZoom(baseCanvasZoom());
    cam.centerOn(viewportCenterX(), viewportHeight() / 2);
  }

  /** 视口变化后的重排（与 UIScene 的 relayout 同口径）。 */
  private relayout(): void {
    this.fixCamera();
    this.paintStaticBackdrop();
    const cx = viewportCenterX();
    this.titleBoard.x = cx;
    this.panel.x = cx;
    refreshTextResolution(this);
  }

  /** 晨景背景：天空 + 两层山 + 草地，铺满当前设计视口。 */
  private drawBackdrop(): void {
    this.bg = this.add.graphics().setDepth(0);
    this.paintStaticBackdrop();

    // 两朵淡云（装饰；resize 不追位置，低频事件下可接受）
    const makeCloud = (x: number, y: number, s: number) => {
      const c = this.add.container(x, y).setDepth(2);
      const cg = this.add.graphics();
      cg.fillStyle(CLOUD, 0.9);
      cg.fillRoundedRect(0, 10 * s, 130 * s, 24 * s, 10);
      cg.fillRoundedRect(26 * s, 0, 70 * s, 30 * s, 12);
      c.add(cg);
      this.tweens.add({
        targets: c,
        x: viewportWidth() + 180,
        duration: 20000,
        repeat: -1,
        ease: 'Linear',
      });
    };
    makeCloud(viewportWidth() * 0.14, viewportHeight() * 0.18, 0.9);
    makeCloud(viewportWidth() * 0.58, viewportHeight() * 0.26, 0.6);
  }

  /** 静态山草横带（背景 graphics，可在 resize 时 clear 后重画）。 */
  private paintStaticBackdrop(): void {
    const g = this.bg;
    const W = viewportWidth();
    const H = viewportHeight();
    g.clear();

    g.fillStyle(SKY_TOP, 1);
    g.fillRect(0, 0, W, H * 0.42);
    g.fillStyle(SKY_MID, 1);
    g.fillRect(0, H * 0.42, W, H * 0.2);
    g.fillStyle(SKY_HORIZON, 1);
    g.fillRect(0, H * 0.62, W, H * 0.16);

    g.fillStyle(HILL_FAR, 1);
    g.beginPath();
    g.moveTo(0, H * 0.74);
    for (let x = 0; x <= W; x += 56) {
      const step = Math.floor(x / 56);
      g.lineTo(x, H * 0.74 - 18 - (step % 3) * 13);
    }
    g.lineTo(W, H * 0.74);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
    g.fillPath();

    g.fillStyle(HILL_NEAR, 1);
    g.beginPath();
    g.moveTo(0, H * 0.86);
    for (let x = 0; x <= W; x += 64) {
      const step = Math.floor(x / 64);
      g.lineTo(x, H * 0.86 - 16 - ((step + 1) % 3) * 11);
    }
    g.lineTo(W, H * 0.86);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
    g.fillPath();

    g.fillStyle(PALETTE.grass, 1);
    g.fillRect(0, H * 0.9, W, H * 0.1);
  }

  /** 顶部木牌标题，沿用开屏同一套字形与配色。 */
  private drawTitle(cx: number): void {
    const boardW = Math.min(460, viewportWidth() * 0.7);
    const boardH = 104;
    const boardY = 92;
    this.titleBoard = this.add.container(cx, boardY).setDepth(10);
    const g = this.add.graphics();
    g.fillStyle(UI.colors.ink, 1);
    g.fillRoundedRect(-boardW / 2 - 10, -boardH / 2 - 10, boardW + 20, boardH + 20, 14);
    g.fillStyle(UI.colors.panel, 1);
    g.fillRoundedRect(-boardW / 2, -boardH / 2, boardW, boardH, 12);
    g.fillStyle(UI.colors.paperLine, 1);
    g.fillRect(-boardW / 2, -boardH / 5, boardW, 3);
    g.fillRect(-boardW / 2, boardH / 5, boardW, 3);
    this.titleBoard.add(g);

    const title = addText(this, 0, 0, '山间小院', {
      fontFamily: FONT_FAMILY,
      fontSize: '52px',
      fontStyle: 'bold',
      color: UI.font.text,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5).setPosition(0, -20);
    const sub = addText(this, 0, 0, '一方田舍 · 四季耕作', {
      fontFamily: FONT_FAMILY,
      fontSize: '20px',
      color: UI.font.dim,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5).setPosition(0, 30);
    this.titleBoard.add([title, sub]);
  }

  /**
   * 中部选择面板：时空列表（含删除）+ 命名输入行 + 提示行 + 建局 / 导入导出按钮。
   * 子元素全部使用相对面板中点的局部坐标。增删槽 / 导入后整体重建本面板。
   */
  private buildPanel(cx: number): void {
    const slots = save.listSlots();
    const rowsH = slots.length > 0 ? slots.length * (ROW_H + ROW_GAP) - ROW_GAP : 60;
    const panelH =
      HEADER_H + PAD + rowsH + MSG_H + BTN1_H + BTN_ROW_GAP + BTN2_H + PAD;

    this.panel = this.add.container(cx, PANEL_TOP + panelH / 2).setDepth(10);
    addPanelFrame(this, this.panel, -PANEL_W / 2, -panelH / 2, PANEL_W, panelH, { headerH: HEADER_H });

    const band = addText(this, 0, -panelH / 2 + HEADER_H / 2, '选择你的小院', {
      fontFamily: FONT_FAMILY,
      fontSize: '16px',
      fontStyle: 'bold',
      color: UI.font.text,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5, 0.5);
    this.panel.add(band);

    // 相对面板中点的局部 y
    const rowTop = -panelH / 2 + HEADER_H + PAD;

    if (slots.length === 0) {
      const empty = addText(this, 0, rowTop + rowsH / 2, '还没有小院，从下方启程吧', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: UI.font.dim,
        resolution: RENDER_SCALE,
      }).setOrigin(0.5, 0.5);
      this.panel.add(empty);
    } else {
      const activeId = save.activeSlot;
      slots.forEach((slot, i) => {
        const ly = rowTop + i * (ROW_H + ROW_GAP) + ROW_H / 2;
        const row = this.buildSlotRow(ly, slot, slot.id === activeId);
        this.panel.add(row);
      });
    }

    // 提示行（失败 / 删除确认 / 导入导出反馈），先占位隐藏
    const msgY = rowTop + rowsH + MSG_H / 2;
    this.messageText = addText(this, 0, msgY, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.dim,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5, 0.5).setVisible(false);
    this.panel.add(this.messageText);

    // 按钮区：上行通栏「创建新时空」（弹窗内含命名 + 二周目选项）；下行 导入 / 导出
    const fullW = PANEL_W - PAD * 2;
    const btnW = (PANEL_W - PAD * 2 - BTN_GAP) / 2;
    const leftX = -PANEL_W / 2 + PAD;
    const rightX = leftX + btnW + BTN_GAP;
    const btn1Y = panelH / 2 - PAD - BTN2_H - BTN_ROW_GAP - BTN1_H / 2;
    const btn2Y = panelH / 2 - PAD - BTN2_H / 2;

    this.panel.add(
      this.buildActionButton(btn1Y, leftX, fullW, BTN1_H, '＋ 创建新时空', UI.colors.good, UI.colors.ink, UI.font.onDark, () =>
        this.openCreateDialog(),
      ),
    );
    this.panel.add(
      this.buildActionButton(btn2Y, leftX, btnW, BTN2_H, '导入存档', UI.colors.panelSoft, UI.colors.paperLine, UI.font.text, () =>
        this.importSave(),
      ),
    );
    this.panel.add(
      this.buildActionButton(btn2Y, rightX, btnW, BTN2_H, '导出存档', UI.colors.panelSoft, UI.colors.paperLine, UI.font.text, () =>
        this.exportSave(),
      ),
    );
  }

  /** 一条可点的时空存档行；ly 为相对面板中点的局部 y。行尾 ✕ 删除。 */
  private buildSlotRow(
    ly: number,
    slot: SlotInfo,
    active: boolean,
  ): Phaser.GameObjects.Container {
    const w = PANEL_W - 36;
    const c = this.add.container(0, ly).setDepth(11);
    const rect = this.add.rectangle(0, 0, w, ROW_H, active ? UI.colors.slotSelected : UI.colors.panelSoft, 0.96);
    rect.setStrokeStyle(active ? 2 : 1, active ? UI.colors.strokeGold : UI.colors.paperLine, 0.9);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', () => this.enterTitle(slot.id));
    rect.on('pointerover', () => {
      rect.setFillStyle(UI.colors.panelMuted, 1);
      rect.setStrokeStyle(2, UI.colors.strokeGold, 0.9);
    });
    rect.on('pointerout', () => {
      rect.setFillStyle(active ? UI.colors.slotSelected : UI.colors.panelSoft, 0.96);
      rect.setStrokeStyle(active ? 2 : 1, active ? UI.colors.strokeGold : UI.colors.paperLine, 0.9);
    });
    c.add(rect);

    const dayText = slot.day && slot.day > 0 ? `第 ${slot.day} 天` : '新的一天';
    const label = addText(this, -w / 2 + 16, 0, slot.name, {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      fontStyle: 'bold',
      color: active ? UI.font.onDark : UI.font.text,
      resolution: RENDER_SCALE,
    }).setOrigin(0, 0.5);
    // 右侧给 ✎ 改名 / ✕ 删除留出位置，天数文字右界内缩
    const meta = addText(this, w / 2 - 70, 0, dayText, {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: active ? UI.font.onDarkDim : UI.font.dim,
      resolution: RENDER_SCALE,
    }).setOrigin(1, 0.5);
    c.add([label, meta]);

    // 改名小按钮（✎）：独立热区，点下阻止冒泡，避免同时触发整行进入
    const renameHit = this.add.rectangle(w / 2 - 50, 0, 30, ROW_H, 0xffffff, 0);
    renameHit.setInteractive({ useHandCursor: true });
    renameHit.on('pointerdown', (p: Phaser.Input.Pointer) => {
      p.event.stopPropagation();
      this.openRenameDialog(slot);
    });
    const rename = addText(this, w / 2 - 50, 0, '✎', {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: UI.font.goldInk,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5, 0.5);
    c.add([renameHit, rename]);

    // 删除小按钮（✕）：独立加宽热区（透明矩形 36×30，避免单字 12px 命中落空），
    // 点下时阻止冒泡，避免同时触发整行进入
    const delHit = this.add.rectangle(w / 2 - 16, 0, 36, ROW_H, 0xffffff, 0);
    delHit.setInteractive({ useHandCursor: true });
    delHit.on('pointerdown', (p: Phaser.Input.Pointer) => {
      p.event.stopPropagation();
      this.removeSlot(slot);
    });
    const del = addText(this, w / 2 - 16, 0, '✕', {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: '#a74e3f',
      resolution: RENDER_SCALE,
    }).setOrigin(0.5, 0.5);
    c.add([delHit, del]);

    return c;
  }

  /** 通用操作按钮。ly 为相对面板中点的局部 y，x 为局部左缘。 */
  private buildActionButton(
    ly: number,
    x: number,
    w: number,
    h: number,
    label: string,
    fill: number,
    stroke: number,
    labelColor: string,
    onClick: () => void,
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x + w / 2, ly).setDepth(11);
    const rect = this.add.rectangle(0, 0, w, h, fill, 1);
    rect.setStrokeStyle(2, stroke, 1);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', onClick);
    rect.on('pointerover', () => rect.setFillStyle(UI.colors.slotSelected, 1));
    rect.on('pointerout', () => rect.setFillStyle(fill, 1));
    c.add(rect);
    const text = addText(this, 0, 0, label, {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      fontStyle: 'bold',
      color: labelColor,
      resolution: RENDER_SCALE,
    }).setOrigin(0.5);
    c.add(text);
    return c;
  }

  // -------------------------------------------------------------------------
  // 时空管理：命名 / 删除 / 导入 / 导出
  // -------------------------------------------------------------------------

  /** 打开「创建新时空」DOM 弹窗：名字输入 + 二周目继承可选项 */
  private openCreateDialog(): void {
    if (this.leaving) return;
    const canPlus = save.listSlots().length > 0;
    domSlotDialog.openCreate({
      canPlus,
      plusDisabledHint: '还没有存档作为母局，二周目暂不可用。',
      onConfirm: (name, plus) => {
        const r = plus ? createNewGamePlusSlot(name) : createNewSlot(name);
        if (!r.ok) return { ok: false, reason: r.reason };
        this.enterTitle(r.slotId);
        return { ok: true };
      },
    });
  }

  /** 打开「重命名时空」DOM 弹窗，改名不影响进度 */
  private openRenameDialog(slot: SlotInfo): void {
    if (this.leaving) return;
    domSlotDialog.openRename({
      currentName: slot.name,
      onConfirm: (name) => {
        const ok = renameSlotById(slot.id, name);
        if (!ok) return { ok: false, reason: '名字为空或超过 12 个字' };
        this.showToast(`已改名为「${name}」`, 'success');
        this.rebuildPanel();
        return { ok: true };
      },
    });
  }

  /** 删除一个时空；二步确认：首次点只警告并记下窗口，窗口内再点同一行才真删。 */
  private removeSlot(slot: SlotInfo): void {
    if (this.leaving) return;
    const now = this.time.now;
    const pending = this.slotDeleteConfirm;
    if (!pending || pending.id !== slot.id || now - pending.at > CONFIRM_WINDOW_MS) {
      this.slotDeleteConfirm = { id: slot.id, at: now };
      this.showToast(`再点一次 ✕ 确认删除「${slot.name}」`, 'warn');
      return;
    }
    this.slotDeleteConfirm = null;
    deleteSlotById(slot.id);
    this.showToast(`已删除「${slot.name}」`, 'info');
    this.rebuildPanel();
  }

  /** 导出最近进入（当前激活）的时空为 JSON 文件下载；无激活槽则提示。 */
  private exportSave(): void {
    if (this.leaving) return;
    const json = save.exportJSON();
    if (!json) {
      this.showToast('当前没有可导出的存档', 'warn');
      return;
    }
    const filename = `山间小院-第${time.currentDay}天.json`;
    const ok = this.downloadSaveFile(filename, json, 'application/json');
    this.showToast(ok ? '存档已导出为 JSON 文件' : '导出失败，浏览器拦截了下载', ok ? 'info' : 'warn');
  }

  /** 触发隐藏文件选择框，从 JSON 文件导入为一个新时空（不覆盖现有进度、不自动切入）。 */
  private importSave(): void {
    if (this.leaving) return;
    const input = this.ensureSaveFileInput();
    // 重复选同一个文件不会再触发 change，先把 value 清空再打开选择框
    input.value = '';
    input.click();
  }

  /** 懒创建一次隐藏的 <input type="file">，Phaser 没有原生文件选择 API。 */
  private ensureSaveFileInput(): HTMLInputElement {
    if (this.saveFileInput) return this.saveFileInput;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const r = save.importJSON(raw, file.name.replace(/\.json$/i, ''));
        if (r.ok) {
          this.showToast(`已导入「${r.slot.name}」，可在列表中进入`, 'info');
          this.rebuildPanel();
        } else {
          this.showToast(r.reason, 'warn');
        }
      };
      reader.onerror = () => this.showToast('读取存档文件失败', 'warn');
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    this.saveFileInput = input;
    return input;
  }

  /** Blob + 临时 <a> 触发文件下载（file:// 单文件版同样有效）。 */
  private downloadSaveFile(filename: string, text: string, mime: string): boolean {
    try {
      const blob = new Blob([text], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch {
      return false;
    }
  }

  /** 轻量提示条：写一行文字并在片刻后自动隐藏。kind 决定文字色。 */
  private showToast(text: string, kind: 'info' | 'warn' | 'success'): void {
    if (!this.messageText) return;
    const color =
      kind === 'warn' ? '#a74e3f' : kind === 'success' ? UI.font.greenInk : UI.font.dim;
    this.messageText.setText(text).setColor(color).setVisible(true);
    this.msgTimer?.remove();
    this.msgTimer = this.time.delayedCall(TOAST_MS, () => {
      this.messageText?.setVisible(false);
    });
  }

  /** 增删 / 导入后整体重建面板：清掉旧容器，按最新槽位重画，删除确认态与提示复位。 */
  private rebuildPanel(): void {
    this.slotDeleteConfirm = null;
    this.msgTimer?.remove();
    this.messageText?.setVisible(false);
    this.panel?.destroy(true);
    this.buildPanel(viewportCenterX());
  }

  /** 淡入转场后进入农场，把选中的时空 id 交给 FarmScene。 */
  private enterTitle(slotId: string): void {
    if (this.leaving) return;
    this.leaving = true;
    this.unsub?.();
    this.unsub = null;
    this.busUnsub.forEach((off) => off());
    this.busUnsub = [];
    this.input.removeAllListeners();
    this.cameras.main.fadeOut(380, 0x000000, 1);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('FarmScene', { slotId });
    });
  }
}
