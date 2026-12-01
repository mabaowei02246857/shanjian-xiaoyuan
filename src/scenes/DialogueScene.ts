import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { buyBait, buybackFromNpc, flags, fulfillQuest, giftToNpc, inventory, quest, relation, repairWaterwheel, time } from '../context';
import { lineOf } from '../data/lines';
import { BAIT_BUY_QTY, NPC_SERVICES, BUYBACK_MULTIPLIER, todayBuybackCrop } from '../data/services';
import { requireNpc } from '../data/npcs';
import { ITEM_BY_ID } from '../data/items';
import type { ItemConfig } from '../data/items';
import { giftTaste } from '../data/gifts';
import type { GiftTaste } from '../data/gifts';
import { PRODUCE_ART, SEED_ART } from './art/cropArt';
import { ITEM_ART } from './art/itemArt';
import { attachQualityBadge, qualityTextColor } from './art/quality';
import { makeNpcTextures, PORTRAIT_ART } from './art';
import { addText, applyModalScale } from './renderScale';
import { UI, addPanelFrame } from './ui/theme';

/**
 * 邻居对话 —— 流程表任务 4.2「好感五级与解锁内容」的界面部分。
 *
 * 设计约束来自《游戏设定》：**关系阶段制替代好感点数制**。
 * 所以这个框里永远不会出现「好感 +5」这类字样，只会出现：
 *   - 他是谁、你们处到哪一步（阶段名）
 *   - 他此刻对你说的话（台词随阶段变）
 *   - 关系真的进了一步时，一句「你们之间近了一些」的提示
 * 点数在 RelationSystem 内部累积，界面这一层看不到它。
 *
 * 结构上与 ShopScene 同构：按需 launch / stop，打开时广播事件让下层场景
 * 冻结输入，避免对话框底下的地块仍然响应点击。
 */

const PANEL = { x: 110, y: 352, w: 740, h: 216 };
// 星露谷式暖棕木：深棕底、中棕行、浅木描边、深木外框
const COLOR_PANEL = UI.colors.panel;
const COLOR_ROW = UI.colors.panelMuted;
const COLOR_STROKE = UI.colors.stroke;
const COLOR_FRAME = UI.colors.ink;
// 右侧方形头像框尺寸与位置（相对面板左上角）
const AVATAR = { dx: PANEL.w - 128, dy: 22, size: 104 };

/** 送礼面板：对话之上再浮一层，避免把 216 高的对话框撑爆 */
const GIFT_PANEL = { x: 160, y: 84, w: 640, h: 470 };
/** 背包格上限 16（基础 8 + 木箱 8），两列各 8 行正好排满 */
const GIFT_GRID = { cols: 2, rows: 8, colW: 284, rowH: 40, gapX: 16, startY: 166 };

/**
 * 一次交谈累积的互动量。
 * 取 5 是为了让「聊几次进一级」有个大致可感的节奏（首级阈值 20，约四次），
 * 而不是聊一次就跳级、让阶段变化失去分量。
 */
export const TALK_GAIN = 5;

export class DialogueScene extends Phaser.Scene {
  private npcId!: string;
  private unsubscribers: Array<() => void> = [];
  /** 交差按钮状态：只读探针据此断言找错人 / 缺物品 / 已完成均不可点 */
  private questHit?: Phaser.GameObjects.Rectangle;
  private questLabel?: Phaser.GameObjects.Text;
  private questEnabled = false;
  private questVisible = false;
  /** 关系阶段文本：送礼即时提升后要同步刷新，不能停在打开对话时的旧阶段 */
  private stageLabel?: Phaser.GameObjects.Text;
  /** 送礼入口与送礼面板 */
  private giftEntryHit?: Phaser.GameObjects.Rectangle;
  private giftOpen = false;
  private giftPanel?: Phaser.GameObjects.Container;
  private giftMask?: Phaser.GameObjects.Rectangle;
  private giftHits = new Map<string, Phaser.GameObjects.Rectangle>();
  private giftRows: Array<{ itemId: string; name: string; count: number; taste: GiftTaste; enabled: boolean }> = [];

  constructor() {
    super('DialogueScene');
  }

  init(data: { npcId?: string }): void {
    this.npcId = data.npcId ?? 'N01';
  }

  create(): void {
    applyModalScale(this);
    // 星露谷式面板浮现：短淡入，避免直接硬弹出
    this.cameras.main.fadeIn(160, 0, 0, 0);

    // 遮罩：压暗底层画面，同时吞掉面板之外的点击
    // 遮罩做宽：相机被 applyModalScale 整体右移过，只盖 0..960 会在宽屏上露出左边一条
    const mask = this.add
      .rectangle(-VIEW_WIDTH, 0, VIEW_WIDTH * 3, VIEW_HEIGHT, 0x000000, 0.5)
      .setOrigin(0, 0);
    mask.setInteractive();
    mask.on('pointerdown', () => this.close());

    // 投影：让面板从世界里「浮」出来（与其它面板同一套框架语言）
    this.add.rectangle(PANEL.x - 3, PANEL.y - 2, PANEL.w + 12, PANEL.h + 12, 0x000000, 0.35).setOrigin(0, 0);
    // 双层木框：外深棕粗边 + 内深棕面板（星露谷对话框的木质感）
    this.add
      .rectangle(PANEL.x - 6, PANEL.y - 6, PANEL.w + 12, PANEL.h + 12, COLOR_FRAME, 1)
      .setOrigin(0, 0);
    this.add
      .rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, COLOR_PANEL, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(2, COLOR_STROKE, 0.9);

    // 记录一次互动。返回值直接给出前后阶段与是否升阶 ——
    // 界面不必自己保存上一次的阶段再做比对
    const before = relation.stageOf(this.npcId);
    const result = relation.gain(this.npcId, TALK_GAIN);
    const npc = requireNpc(this.npcId);

    makeNpcTextures(this);
    this.createAvatar();
    this.createHeader(npc.name, npc.role, result.stageName);
    this.createBody(lineOf(this.npcId, result.to));
    this.createFooter();

    // 只有在真的跨阶段时才提示 —— 阶段内的点数是玩家不该看见的东西
    if (result.leveledUp) {
      const fromName = npc.stages[result.from].name;
      addText(this, PANEL.x + 24, PANEL.y + PANEL.h - 62, `（你们之间近了一些：${fromName} → ${result.stageName}）`, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: UI.font.goldInk,
      });
    }

    this.createCloseButton();

    const kb = this.input.keyboard;
    // Esc / 空格先关送礼面板，再关对话：只按一次不该把两层一起关掉
    const onCloseKey = (): void => {
      if (this.giftOpen) this.closeGift();
      else this.close();
    };
    kb?.on('keydown-ESC', onCloseKey);
    // 空格同样关闭：与「操作当前格」共用按键不冲突，因为对话打开时
    // FarmScene 的输入已被冻结
    kb?.on('keydown-SPACE', onCloseKey);

    // 与开合状态一一对应，避免「事件说开了但场景没开」这类不一致
    bus.emit('dialogue:opened', { npcId: this.npcId, stage: before });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
      bus.emit('dialogue:closed', { npcId: this.npcId });
    });
  }

  /**
   * 右侧方形木框头像。
   *
   * 2026-11-20：优先用 `PORTRAIT_ART` 的半身插画（224×224，FarmScene preload 进纹理表）。
   * 原先是裁 `sjy-npc-*` 那个 32×44 方块小人的上半身再放大 —— 一格颜色一台阶，
   * 地图上的邻居已经是插画，对话框里却还是一张像素脸，两套画风对不上。
   * 插画缺失（单文件版异常 / 加载失败）时才回落到旧的裁图逻辑。
   */
  private createAvatar(): void {
    const ax = PANEL.x + AVATAR.dx;
    const ay = PANEL.y + AVATAR.dy;
    const s = AVATAR.size;

    // 木框外深棕、内浅木底
    this.add.rectangle(ax, ay, s, s, COLOR_FRAME, 1).setOrigin(0, 0);
    this.add
      .rectangle(ax + 5, ay + 5, s - 10, s - 10, UI.colors.panelSoft, 1)
      .setOrigin(0, 0)
      .setStrokeStyle(1, COLOR_STROKE, 0.8);

    const portraitKey = PORTRAIT_ART[this.npcId]?.key;
    if (portraitKey && this.textures.exists(portraitKey)) {
      // 方形图直接铺满内圈（94×94），不做裁切：插画本来就按 1:1 画的头肩构图
      this.add.image(ax + 5, ay + 5, portraitKey).setOrigin(0, 0).setDisplaySize(s - 10, s - 10);
      return;
    }

    const key = `sjy-npc-${this.npcId}`;
    if (this.textures.exists(key)) {
      const src = this.textures.get(key).getSourceImage();
      const cropH = Math.round(src.height * 0.62);
      const img = this.add
        .image(ax + s / 2, ay + s / 2 + 4, key)
        .setCrop(0, 0, src.width, cropH)
        .setOrigin(0.5, 0.5);
      const scale = (s - 16) / src.width;
      img.setScale(scale, scale);
    }
  }

  /** 职业 + 阶段（左上）；名字落在头像上方的木牌卷轴上。阶段是玩家唯一能看到的关系刻度 */
  private createHeader(name: string, role: string, stageName: string): void {
    // 名字卷轴：头像正上方的浅木小牌，深棕字居中（星露谷式名牌）
    const ax = PANEL.x + AVATAR.dx;
    const ay = PANEL.y + AVATAR.dy;
    this.add
      .rectangle(ax, ay - 26, AVATAR.size, 22, UI.colors.panelMuted, 1)
      .setOrigin(0, 0)
      .setStrokeStyle(1, COLOR_FRAME, 1);
    addText(this, ax + AVATAR.size / 2, ay - 15, name, {
      fontFamily: FONT_FAMILY,
      fontSize: '17px',
      color: UI.font.text,
    }).setOrigin(0.5, 0.5);

    addText(this, PANEL.x + 24, PANEL.y + 18, role, {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.text,
    });

    // 阶段标签在职业下方，用金色区分于一般信息
    this.stageLabel = addText(this, PANEL.x + 24, PANEL.y + 40, stageName, {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: UI.font.goldInk,
    });

    // 分隔线收窄到头像左侧，不压到头像
    this.add
      .rectangle(PANEL.x + 24, PANEL.y + 62, AVATAR.dx - 56, 1, COLOR_STROKE, 0.5)
      .setOrigin(0, 0.5);
  }

  /** 台词本体：竖线 + 文本，读起来像一段引述 */
  private createBody(line: string): void {
    const x = PANEL.x + 36;
    const y = PANEL.y + 76;

    // 左侧竖线：给台词一个「引述」的视觉边界
    this.add.rectangle(x - 12, y + 6, 3, 72, COLOR_STROKE, 0.8).setOrigin(0, 0);

    addText(this, x, y, line, {
      fontFamily: FONT_FAMILY,
      fontSize: '16px',
      color: UI.font.text,
      wordWrap: { width: AVATAR.dx - 72 },
      lineSpacing: 8,
    });
  }

  /**
   * 面板底栏：邻居服务按钮（左）+ 关闭按钮（右）。
   *
   * 「到邻居家里，通过货币交易邻居可以帮助我做一些事」—— 服务按邻居定位分工
   * （data/services.ts）：陈伯修水车、阿云代卖、小满卖鱼饵。行为在编排层
   * （session），这里只发按钮、执行并把结果显示在面板内。
   */
  private createFooter(): void {
    // 服务执行的结果反馈，显示在按钮上方（面板内即时可见）
    let resultText: Phaser.GameObjects.Text | null = null;

    // A5：告示板只读，交差必须来到发布委托的邻居跟前。
    // 找错人 / 物品不足 / 已完成都保留按钮但灰色禁用，玩家能看懂下一步该做什么。
    const qw = 196;
    const qx = PANEL.x + 24;
    const qy = PANEL.y + PANEL.h - 30;
    const questRect = this.add.rectangle(qx + qw / 2, qy, qw, 34, COLOR_ROW, 0.62);
    questRect.setStrokeStyle(1, COLOR_ROW, 0.9);
    const questLabel = addText(this, qx + qw / 2, qy, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.disabled,
    }).setOrigin(0.5, 0.5);
    const questHit = this.add.rectangle(qx + qw / 2, qy, qw, 34, 0xffffff, 0.001);
    this.questHit = questHit;
    this.questLabel = questLabel;

    const refreshQuestButton = (): void => {
      const current = quest.currentQuest();
      this.questVisible = current !== null;
      questRect.setVisible(this.questVisible);
      questLabel.setVisible(this.questVisible);
      questHit.setVisible(this.questVisible);
      this.questEnabled = false;

      let label = '';
      if (current?.done) {
        label = '委托已交付';
      } else {
        const active = quest.active();
        if (active) {
          const target = requireNpc(active.template.npcId);
          const item = ITEM_BY_ID.get(active.template.itemId);
          const itemName = item?.name ?? active.template.itemId;
          if (target.id !== this.npcId) {
            label = `今日委托找${target.name}`;
          } else {
            const have = inventory.countOf(active.template.itemId);
            const enough = have >= active.template.qty;
            this.questEnabled = enough;
            label = enough ? `交付${itemName}（${have}/${active.template.qty}）` : `还差${itemName}（${have}/${active.template.qty}）`;
          }
        }
      }

      questLabel.setText(label);
      questLabel.setColor(this.questEnabled ? UI.font.text : UI.font.disabled);
      questRect.setFillStyle(this.questEnabled ? UI.colors.panelSoft : COLOR_ROW, this.questEnabled ? 1 : 0.62);
      questRect.setStrokeStyle(1, this.questEnabled ? UI.colors.good : COLOR_ROW, 0.9);
      if (this.questEnabled) questHit.setInteractive({ useHandCursor: true });
      else questHit.disableInteractive();
    };

    questHit.on('pointerover', () => {
      if (this.questEnabled) questRect.setFillStyle(UI.colors.panelSoft, 1);
    });
    questHit.on('pointerout', () => {
      questRect.setFillStyle(this.questEnabled ? UI.colors.panelSoft : COLOR_ROW, this.questEnabled ? 1 : 0.62);
    });
    questHit.on('pointerdown', () => {
      if (!this.questEnabled) return;
      const r = fulfillQuest(this.npcId);
      const text = r.ok
        ? `委托已交付，收下 ${r.rewardMoney ?? 0} 文`
        : (r.reason ?? '委托还没法交付');
      if (resultText) resultText.setText(text);
      bus.emit('ui:message', { text, kind: r.ok ? 'success' : 'warn' });
      refreshQuestButton();
    });
    refreshQuestButton();
    this.unsubscribers.push(
      bus.on('inventory:changed', refreshQuestButton),
      bus.on('quest:fulfilled', refreshQuestButton),
      bus.on('quest:posted', refreshQuestButton),
    );

    const services = NPC_SERVICES[this.npcId] ?? [];
    services.forEach((svc, i) => {
      const w = 196;
      const x = PANEL.x + 24 + (i + 1) * (w + 12);
      const y = PANEL.y + PANEL.h - 30;

      // 水车修好后按钮变成「已完成」的静态标识，避免重复委托总吃闭门羹
      const done = svc.id === 'repair-waterwheel' && flags.waterwheel;
      // 阿云高价收购的按钮带上「今天收什么」—— 让「攒哪种菜」这件事有依据
      const label = done
        ? '水车已修好'
        : svc.id === 'buyback'
          ? `高价收${todayBuybackCrop(time.currentDay).name}`
          : svc.price > 0
            ? `${svc.label}（${svc.price} 文）`
            : svc.label;

      const rect = this.add.rectangle(x + w / 2, y, w, 34, COLOR_ROW, 0.98);
      rect.setStrokeStyle(1, done ? UI.colors.good : COLOR_STROKE, 0.9);
      rect.setInteractive({ useHandCursor: !done });
      rect.on('pointerover', () => {
        if (!done) rect.setFillStyle(UI.colors.panelSoft, 1);
      });
      rect.on('pointerout', () => {
        if (!done) rect.setFillStyle(COLOR_ROW, 0.98);
      });
      rect.on('pointerdown', () => {
        if (done) return;
        const r = this.runService(svc.id);
        if (resultText) resultText.setText(r);
        bus.emit('ui:message', { text: r, kind: 'info' });
      });

      addText(this, x + w / 2, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: done ? UI.font.greenInk : UI.font.text,
      }).setOrigin(0.5, 0.5);
    });

    // 送礼入口（A4 界面）：服务按钮与关闭按钮之间的空位，常驻可点。
    // 面板里背包全量列出，不可送的物品灰色禁用，不把玩家猜「为什么送的按钮没了」。
    const gw = 88;
    const gh = 34;
    const gx = PANEL.x + PANEL.w - 24 - 148 - 16 - gw;
    const gy = PANEL.y + PANEL.h - 30;
    const giftRect = this.add.rectangle(gx + gw / 2, gy, gw, gh, UI.colors.panelSoft, 0.98);
    giftRect.setStrokeStyle(1, UI.colors.strokeGold, 0.9);
    addText(this, gx + gw / 2, gy, '送礼', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.text,
    }).setOrigin(0.5, 0.5);
    const giftHit = this.add.rectangle(gx + gw / 2, gy, gw, gh, 0xffffff, 0.001);
    giftHit.setInteractive({ useHandCursor: true });
    giftHit.on('pointerover', () => giftRect.setFillStyle(UI.colors.panel, 1));
    giftHit.on('pointerout', () => giftRect.setFillStyle(UI.colors.panelSoft, 0.98));
    giftHit.on('pointerdown', () => this.openGift());
    this.giftEntryHit = giftHit;

    resultText = addText(this, PANEL.x + 24, PANEL.y + PANEL.h - 58, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.goldInk,
    });

    this.createCloseButton();
  }

  /** 测试专用：当前对话的交差按钮状态 */
  debugQuestButton(): { label: string; enabled: boolean; visible: boolean } {
    return { label: this.questLabel?.text ?? '', enabled: this.questEnabled, visible: this.questVisible };
  }

  /** 测试专用：走按钮自身的 pointerdown；禁用时返回 false，等价于玩家点不动 */
  debugClickQuest(): boolean {
    if (!this.questHit || !this.questEnabled) return false;
    this.questHit.emit('pointerdown');
    return true;
  }

  // ---- 送礼面板（A4 界面）----

  /** 打开送礼面板：只开一层，不拦截对话本身的遮罩 */
  private openGift(): void {
    if (this.giftOpen) return;
    this.giftOpen = true;
    this.giftMask = this.add
      .rectangle(-VIEW_WIDTH, 0, VIEW_WIDTH * 3, VIEW_HEIGHT, 0x000000, 0.42)
      .setOrigin(0, 0)
      .setDepth(50)
      .setInteractive();
    this.giftMask.on('pointerdown', () => this.closeGift());
    this.renderGiftPanel();
  }

  /** 关闭送礼面板：对话仍然保留；关闭零延迟，与项目其它面板一致 */
  private closeGift(): void {
    if (!this.giftOpen) return;
    this.giftOpen = false;
    this.giftHits.clear();
    this.giftRows = [];
    this.giftPanel?.destroy(true);
    this.giftPanel = undefined;
    this.giftMask?.destroy();
    this.giftMask = undefined;
  }

  /**
   * 重建送礼面板。每次送出一份后整体重排，而不是只改一格计数：
   * 物品送空后那一行要从列表里消失，只改数字会留下「×0」的幽灵行。
   */
  private renderGiftPanel(message = ''): void {
    if (!this.giftOpen) return;
    this.giftPanel?.destroy(true);
    this.giftHits.clear();
    this.giftRows = [];

    const panel = this.add.container(0, 0).setDepth(60);
    this.giftPanel = panel;
    const { x, y, w } = GIFT_PANEL;
    const entries = inventory.entries();
    // 面板高度跟实际行数走：8 件只排 4 行时，不该在下面留出一整块空白。
    const visibleRows = Math.max(1, Math.min(GIFT_GRID.rows, Math.ceil(entries.length / GIFT_GRID.cols)));
    const panelH = 82 + visibleRows * GIFT_GRID.rowH + 56;
    addPanelFrame(this, panel, x, y, w, panelH, { headerH: 58 });

    // 面板本身吞掉点击，避免点空白处一路穿透到全屏遮罩把面板关掉
    const bodyBlock = this.add.rectangle(x, y, w, panelH, 0xffffff, 0.001).setOrigin(0, 0).setInteractive();
    bodyBlock.on('pointerdown', () => undefined);
    panel.add(bodyBlock);

    const npc = requireNpc(this.npcId);
    const title = addText(this, x + 24, y + 18, `给${npc.name}送点什么`, {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color: UI.font.text,
    });
    const subtitle = addText(this, x + 24, y + 42, '背包全部列出；只有收成能送，灰色物品不适合送人 · 点一行消耗 1 份', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.dim,
    });
    panel.add([title, subtitle]);

    // 关闭叉号：送礼面板单独一层，不该顺手把整段对话关掉
    const closeBg = this.add.rectangle(x + w - 26, y + 20, 28, 28, UI.colors.panelMuted, 0.95);
    closeBg.setStrokeStyle(1, UI.colors.stroke, 0.9);
    closeBg.setInteractive({ useHandCursor: true });
    closeBg.on('pointerdown', () => this.closeGift());
    closeBg.on('pointerover', () => closeBg.setFillStyle(UI.colors.panelSoft, 1));
    closeBg.on('pointerout', () => closeBg.setFillStyle(UI.colors.panelMuted, 0.95));
    const closeX = addText(this, x + w - 26, y + 20, '×', {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color: UI.font.text,
    }).setOrigin(0.5, 0.5);
    panel.add([closeBg, closeX]);

    if (entries.length === 0) {
      const empty = addText(this, x + w / 2, y + panelH / 2 - 8, '背包里还没有东西，先去种地、采集或钓鱼吧', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: UI.font.dim,
      }).setOrigin(0.5, 0.5);
      panel.add(empty);
    }

    entries.slice(0, GIFT_GRID.cols * GIFT_GRID.rows).forEach((entry, index) => {
      const item = ITEM_BY_ID.get(entry.itemId);
      if (!item) return;
      const taste = giftTaste(this.npcId, entry.itemId);
      const enabled = taste !== 'rejected';
      this.giftRows.push({ itemId: entry.itemId, name: item.name, count: entry.count, taste, enabled });

      // 横向优先排：8 件时左右各 4 行，而不是把左列塞满、右列空着
      const col = index % GIFT_GRID.cols;
      const row = Math.floor(index / GIFT_GRID.cols);
      const rx = x + 20 + col * (GIFT_GRID.colW + GIFT_GRID.gapX);
      const cy = GIFT_GRID.startY + row * GIFT_GRID.rowH + GIFT_GRID.rowH / 2;

      const bg = this.add
        .rectangle(rx, cy, GIFT_GRID.colW, GIFT_GRID.rowH - 6, enabled ? UI.colors.panelSoft : UI.colors.panelMuted, enabled ? 1 : 0.5)
        .setOrigin(0, 0.5);
      bg.setStrokeStyle(1, enabled ? UI.colors.stroke : UI.colors.panelMuted, enabled ? 0.8 : 0.6);

      // 有插画用插画，没有就在格子里放首字色标 —— 与背包 / 商店同一套降级语言
      const iconKey = this.giftIconKey(item);
      if (iconKey && this.textures.exists(iconKey)) {
        const img = this.add.image(rx + 17, cy, iconKey).setDisplaySize(24, 24);
        panel.add(img);
      } else {
        const badge = this.add.rectangle(rx + 17, cy, 24, 24, enabled ? UI.colors.slot : UI.colors.slotEmpty, 0.85);
        const glyph = addText(this, rx + 17, cy, item.name.slice(0, 1), {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: UI.font.onDarkDim,
        }).setOrigin(0.5, 0.5);
        panel.add([badge, glyph]);
      }

      attachQualityBadge(this, panel, rx + 17, cy, 24, entry.itemId);

      const name = addText(this, rx + 34, cy, item.name, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: enabled ? (qualityTextColor(entry.itemId) ?? UI.font.text) : UI.font.disabled,
      }).setOrigin(0, 0.5);
      const count = addText(this, rx + 142, cy, `×${entry.count}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: enabled ? UI.font.dim : UI.font.disabled,
      }).setOrigin(0, 0.5);
      const tasteText =
        taste === 'loved' ? '★ 最爱' : taste === 'liked' ? '喜欢' : taste === 'neutral' ? '普通' : '不可送';
      const tasteColor =
        taste === 'loved'
          ? UI.font.goldInk
          : taste === 'liked'
            ? UI.font.greenInk
            : taste === 'neutral'
              ? UI.font.dim
              : UI.font.disabled;
      const tasteLabel = addText(this, rx + GIFT_GRID.colW - 12, cy, tasteText, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: tasteColor,
      }).setOrigin(1, 0.5);

      panel.add([bg, name, count, tasteLabel]);

      const hit = this.add.rectangle(rx, cy, GIFT_GRID.colW, GIFT_GRID.rowH - 6, 0xffffff, 0.001).setOrigin(0, 0.5);
      if (enabled) {
        hit.setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => bg.setFillStyle(UI.colors.panel, 1));
        hit.on('pointerout', () => bg.setFillStyle(UI.colors.panelSoft, 1));
        hit.on('pointerdown', () => this.sendGift(entry.itemId));
      } else {
        hit.disableInteractive();
      }
      this.giftHits.set(entry.itemId, hit);
      panel.add(hit);
    });

    const line = this.add.rectangle(x + 20, y + panelH - 46, w - 40, 1, UI.colors.paperLine, 0.7).setOrigin(0, 0.5);
    const footer = addText(this, x + 24, y + panelH - 27, message || '灰色物品不适合送人；送出后当场消耗，并增进邻里关系', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: message ? UI.font.goldInk : UI.font.dim,
      wordWrap: { width: w - 48 },
    });
    panel.add([line, footer]);
  }

  private giftIconKey(item: ItemConfig): string | null {
    const itemArt = ITEM_ART[item.id];
    if (itemArt) return itemArt.key;
    if (item.kind === 'seed') return SEED_ART[item.cropId]?.key ?? null;
    if (item.kind === 'produce' && /^C\d{2}$/.test(item.cropId)) {
      return PRODUCE_ART[item.cropId]?.key ?? null;
    }
    return null;
  }

  /** 送出一份：成功就刷新面板与阶段文本，失败也把原因写在面板底栏 */
  private sendGift(itemId: string): boolean {
    const item = ITEM_BY_ID.get(itemId);
    const r = giftToNpc(this.npcId, itemId);
    if (!r.ok) {
      this.renderGiftPanel(r.reason ?? '这份东西不适合送人');
      return false;
    }

    this.stageLabel?.setText(r.stageName);
    const npc = requireNpc(this.npcId);
    const tasteText = r.taste === 'loved' ? '最爱' : r.taste === 'liked' ? '喜欢' : '普通';
    const message = `${npc.name}收下了${item?.name ?? '这份礼物'}（${tasteText}）${r.leveledUp ? ` · 关系进了：${r.stageName}` : ''}`;
    this.renderGiftPanel(message);
    bus.emit('ui:message', { text: message, kind: r.leveledUp ? 'success' : 'info' });
    return true;
  }

  /** 测试专用：送礼入口是否画在对话里 */
  debugGiftEntry(): { visible: boolean } {
    return { visible: this.giftEntryHit?.visible ?? false };
  }

  /** 测试专用：走入口的 pointerdown 打开面板 */
  debugOpenGift(): boolean {
    if (!this.giftEntryHit) return false;
    this.giftEntryHit.emit('pointerdown');
    return this.giftOpen;
  }

  /** 测试专用：当前面板行快照；不可送的行 enabled=false 且点不动 */
  debugGiftPanel(): {
    open: boolean;
    rows: Array<{ itemId: string; name: string; count: number; taste: GiftTaste; enabled: boolean }>;
  } {
    return { open: this.giftOpen, rows: this.giftRows.map((row) => ({ ...row })) };
  }

  /** 测试专用：走行自身的 pointerdown；灰色行返回 false */
  debugClickGift(itemId: string): boolean {
    const hit = this.giftHits.get(itemId);
    if (!hit || !hit.input?.enabled) return false;
    hit.emit('pointerdown');
    return true;
  }

  /** 测试专用：关掉送礼面板，对话应保持打开 */
  debugCloseGift(): boolean {
    this.closeGift();
    return !this.giftOpen;
  }

  /** 执行一项服务，返回可直接展示的结果文案 */
  private runService(id: 'repair-waterwheel' | 'buy-bait' | 'buyback'): string {
    switch (id) {
      case 'buyback': {
        const r = buybackFromNpc();
        return r.count > 0
          ? `阿云按 ${BUYBACK_MULTIPLIER} 倍价收了 ${r.count} 份${r.cropName}，入账 ${r.total} 文`
          : `今天阿云高价收「${r.cropName}」，你还没有 —— 攒点再来`;
      }
      case 'repair-waterwheel': {
        const r = repairWaterwheel();
        return r.ok ? '水车修好了！以后每天它自己浇地' : (r.reason ?? '没能修水车');
      }
      case 'buy-bait': {
        const r = buyBait(BAIT_BUY_QTY);
        return r.ok ? '从小满那儿买到了一包鱼饵' : (r.reason ?? '没能买到鱼饵');
      }
    }
  }

  private createCloseButton(): void {
    const w = 148;
    const h = 34;
    const cx = PANEL.x + PANEL.w - 24 - w / 2;
    const cy = PANEL.y + PANEL.h - 30;

    const rect = this.add.rectangle(cx, cy, w, h, UI.colors.terracotta, 0.98);
    rect.setStrokeStyle(1, UI.colors.strokeGold, 0.9);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', () => this.close());
    rect.on('pointerover', () => rect.setFillStyle(0xc8734d, 1));
    rect.on('pointerout', () => rect.setFillStyle(UI.colors.terracotta, 0.98));

    addText(this, cx, cy, '聊到这儿（Esc）', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.onDark,
    }).setOrigin(0.5, 0.5);
  }

  private close(): void {
    this.scene.stop();
  }
}
