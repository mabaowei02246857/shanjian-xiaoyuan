import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { buyBait, buyFertilizer, buyMaterialPack, buybackQty, economy, inventory, time } from '../context';
import { CROPS, CROP_BY_ID } from '../data/crops';
import { BAIT_ID, FERTILIZER_ID, ITEM_BY_ID, seedId, type ItemConfig } from '../data/items';
import { requireNpc } from '../data/npcs';
import { BUYBACK_LIMIT, BUYBACK_MULTIPLIER, buybackItemId, MATERIAL_PACKS } from '../data/services';
import type { MaterialPackKind } from '../data/services';
import { addText, applyModalScale } from './renderScale';
import { PRODUCE_ART, SEED_ART } from './art/cropArt';
import { ITEM_ART } from './art/itemArt';
import { attachQualityBadge, qualityTextColor } from './art/quality';
import { UI } from './ui/theme';

/**
 * 货郎摊位 —— 流程表任务 2.7 的界面部分。
 *
 * 完成标准：「出售后货币数值正确累加，种子成本正确扣除」。
 * 界面本身不做任何算术 —— 买卖的校验与结算全在 EconomySystem，
 * 这里只负责把结果显示出来、把点击转成一次 buy/sell 调用。
 *
 * 一条设计上的呼应：摊位**只卖当季能种的种子**。这既是任务 3.3
 * 「节气切换时可购种子种类变化」的前置实现，也让「不知道该种什么」这件事
 * 由货郎的货架来回答，而不是靠弹一段说明文字 —— 对应《游戏设定》
 * 「以世界状态回声替代文字教程」的主张。
 */

const PANEL = { x: 110, y: 92, w: 740, h: 474 };
const COL_GAP = 16;
const COL_W = (PANEL.w - 24 * 2 - COL_GAP) / 2;
const LEFT_X = PANEL.x + 24;
const RIGHT_X = LEFT_X + COL_W + COL_GAP;
const HEADER_Y = PANEL.y + 76;
const ROW_TOP = HEADER_Y + 30;
// 行高 50、行背景/热区 44：对齐 Fitts 最小舒适点击目标 44px（建议 §四·4）；
// 行间距 6px 保证相邻行热区不重叠，避免买/卖邻键误触。
const ROW_H = 50;
const MAX_ROWS = 7;
const ROW_BTN_W = 54;
const ROW_BTN_H = 44;
/** 行内物品图标：源图 96×96，缩到 28px 高 */
const ROW_ICON = 28;
const ROW_ICON_SCALE = ROW_ICON / 96;
/** 图标右侧留给文字的起始偏移（有图标时）；无专属图标的物品沿用旧版缩进 */
const ROW_TEXT_X = 38;
const ROW_TEXT_PLAIN = 10;

const COLOR_PANEL = UI.colors.panel;
const COLOR_ROW = UI.colors.panelSoft;
const COLOR_STROKE = UI.colors.stroke;
const COLOR_BTN_BUY = UI.colors.good;
const COLOR_BTN_SELL = UI.colors.terracotta;

export class ShopScene extends Phaser.Scene {
  private dynamic!: Phaser.GameObjects.Container;
  private hintText!: Phaser.GameObjects.Text;
  private unsubscribers: Array<() => void> = [];

  constructor() {
    super('ShopScene');
  }

  create(): void {
    // 画布后备缓冲是设计尺寸的 RENDER_SCALE 倍，先把相机缩放回设计空间
    applyModalScale(this);
    // 星露谷式面板浮现：短淡入，避免直接硬弹出
    this.cameras.main.fadeIn(160, 0, 0, 0);

    // 遮罩：把底层画面压暗，同时吞掉落在面板之外的点击
    // 遮罩做宽：相机被 applyModalScale 整体右移过，只盖 0..960 会在宽屏上露出左边一条
    const mask = this.add
      .rectangle(-VIEW_WIDTH, 0, VIEW_WIDTH * 3, VIEW_HEIGHT, 0x000000, 0.55)
      .setOrigin(0, 0);
    mask.setInteractive();

    // 统一面板框架：偏移投影 + 面板底 + 外圈深色描边（与 UIScene 的框架语言一致）
    this.add.rectangle(PANEL.x + 3, PANEL.y + 4, PANEL.w, PANEL.h, 0x000000, 0.35).setOrigin(0, 0);
    const panel = this.add.rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, COLOR_PANEL, 0.98).setOrigin(0, 0);
    panel.setStrokeStyle(1, COLOR_STROKE, 0.9);
    this.add
      .rectangle(PANEL.x - 3, PANEL.y - 3, PANEL.w + 6, PANEL.h + 6, 0x000000, 0)
      .setOrigin(0, 0)
      .setStrokeStyle(2, UI.colors.ink, 1);

    const npc = requireNpc('N02');
    addText(this, PANEL.x + 24, PANEL.y + 16, `${npc.name}的摊子`, {
      fontFamily: FONT_FAMILY,
      fontSize: '19px',
      color: UI.font.text,
    });
    addText(this, PANEL.x + 24, PANEL.y + 44, '种子、鱼饵、肥料在这儿买；收成、物资与当日紧俏菜在这儿卖', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.dim,
    });

    this.hintText = addText(this, VIEW_WIDTH / 2, PANEL.y + PANEL.h - 24, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.dim,
    }).setOrigin(0.5, 0.5);

    this.createCloseButton();
    this.createHeaders();

    this.dynamic = this.add.container(0, 0);
    this.render();

    this.unsubscribers.push(
      bus.on('inventory:changed', () => this.render()),
      bus.on('money:changed', () => this.render()),
    );

    const kb = this.input.keyboard;
    kb?.on('keydown-ESC', () => this.close());

    // 开合状态与事件一一对应：场景真的起来了才广播 opened，
    // 避免「事件说开了但场景没开」这类不一致
    bus.emit('shop:opened', { day: time.currentDay });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
      bus.emit('shop:closed', { day: time.currentDay });
    });
  }

  // -------------------------------------------------------------------------

  private createHeaders(): void {
    addText(this, LEFT_X, HEADER_Y, '买种子', {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: UI.font.greenInk,
    });
    addText(this, RIGHT_X, HEADER_Y, '卖收成', {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: UI.font.goldInk,
    });
  }

  /**
   * 右上角关闭叉号（2026-10-04）。
   *
   * 原本是一个底部的「收摊（Esc 或 E）」按钮。功能不缺，问题是**位置不统一**：
   * 菜单/说明/制造/音量的关闭在右上角，摊位在底部正中，
   * 玩家每次都要重新找一遍出口。改成与其它面板同位置的叉号。
   *
   * Esc 与 E 仍然有效 —— 快捷键是「加速手段」，不是「唯一手段」。
   */
  private createCloseButton(): void {
    const cx = PANEL.x + PANEL.w - 22;
    const cy = PANEL.y + 22;

    const bg = this.add.rectangle(cx, cy, 26, 26, COLOR_ROW, 0.98);
    bg.setStrokeStyle(1, COLOR_STROKE, 1);
    const glyph = addText(this, cx, cy, '×', {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color: UI.font.text,
    }).setOrigin(0.5, 0.5);

    const hit = this.add.rectangle(cx, cy, 30, 30, 0xffffff, 0.001);
    hit.setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => this.close());
    hit.on('pointerover', () => {
      bg.setFillStyle(UI.colors.terracotta, 1);
      glyph.setColor(UI.font.onDark);
    });
    hit.on('pointerout', () => {
      bg.setFillStyle(COLOR_ROW, 0.98);
      glyph.setColor(UI.font.text);
    });
  }

  private close(): void {
    this.scene.stop();
  }

  // -------------------------------------------------------------------------
  // 列表渲染
  // -------------------------------------------------------------------------

  private render(): void {
    this.dynamic.removeAll(true);

    const season = time.currentSeason;
    // 卖当季适播种子；晚熟作物（萝卜/白菜）在晚售节气白露仍照卖，供补种终局材料。
    // 秋分不再挂卖：剩余天数不足以走完生长周期（见 crops.ts 的 lateSeasons 说明）。
    const buyable = CROPS.filter(
      (c) => c.sowSeason === season.id || (c.lateSeasons?.includes(season.id) ?? false),
    );
    // 卖列 = 收成 + 制造物资。物资来自清理杂物（2026-10-01 起不再直接给钱），
    // 想换钱就拿到这儿卖 —— 与收成走同一条「卖 1 / 全卖」路径
    const sellable = [...inventory.produces(), ...inventory.materials()];

    // 买列：消耗品（鱼饵、肥料）+ 草料 / 木料 / 石料补给，其后才是当季种子
    this.renderBaitRow();
    this.renderFertilizerRow();
    this.renderMaterialPackRow('hay');
    this.renderMaterialPackRow('wood');
    this.renderMaterialPackRow('stone');
    this.renderBuySeeds(buyable.map((c) => seedId(c.id)), 5);
    // 卖列第一行是阿云当日紧俏作物的溢价收购，其后是牌价收成 / 物资
    this.renderBuybackRow();
    this.renderSellColumn(sellable.map((s) => s.itemId), 1);

    this.hintText.setText(`第 ${time.currentDay} 日 · ${season.name} · 现有 ${economy.money} 文`);
  }

  /** 买列第一行：鱼饵（钓鱼消耗品），走小满同款买饵编排，不占用种子货架 */
  private renderBaitRow(): void {
    const item = ITEM_BY_ID.get(BAIT_ID);
    if (!item) return;

    const rowY = ROW_TOP;
    this.addRowBackground(LEFT_X, rowY);
    const hasIcon = this.addRowIcon(LEFT_X + 8, rowY, item);
    const textX = LEFT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
    this.addRowText(textX, rowY, item.name, UI.font.text);
    this.addRowPrice(LEFT_X + COL_W - 200, rowY, `${item.price} 文`);
    this.addRowSubText(textX, rowY, '钓鱼消耗品', UI.font.greenInk);

    this.addRowButton(LEFT_X + COL_W - 128, rowY, '买 1', COLOR_BTN_BUY, () => this.buyBaitOne());
  }

  /** 买列第二行：肥料（提质消耗品），走买肥料编排 */
  private renderFertilizerRow(): void {
    const item = ITEM_BY_ID.get(FERTILIZER_ID);
    if (!item) return;

    const rowY = ROW_TOP + ROW_H;
    this.addRowBackground(LEFT_X, rowY);
    const hasIcon = this.addRowIcon(LEFT_X + 8, rowY, item);
    const textX = LEFT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
    this.addRowText(textX, rowY, item.name, UI.font.text);
    this.addRowPrice(LEFT_X + COL_W - 200, rowY, `${item.price} 文`);
    this.addRowSubText(textX, rowY, '提升收成品质', UI.font.greenInk);

    this.addRowButton(LEFT_X + COL_W - 128, rowY, '买 1', COLOR_BTN_BUY, () => this.buyFertilizerOne());
  }

  /** 买列：草料 / 木料 / 石料补给，走买材料包编排（后期盈余的省力出口；草料是畜牧必需） */
  private renderMaterialPackRow(kind: MaterialPackKind): void {
    const pack = MATERIAL_PACKS[kind];
    const item = ITEM_BY_ID.get(pack.itemId);
    if (!item) return;

    const rowIndex: Record<MaterialPackKind, number> = { hay: 2, wood: 3, stone: 4 };
    const rowY = ROW_TOP + rowIndex[kind] * ROW_H;
    this.addRowBackground(LEFT_X, rowY);
    const hasIcon = this.addRowIcon(LEFT_X + 8, rowY, item);
    const textX = LEFT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
    const isPack = kind !== 'hay';
    this.addRowText(textX, rowY, isPack ? `${item.name}包` : item.name, UI.font.text);
    this.addRowPrice(LEFT_X + COL_W - 200, rowY, `${pack.price} 文`);
    this.addRowSubText(
      textX,
      rowY,
      kind === 'hay' ? '牲口基础饲料' : `含 ${pack.qty} 份${item.name}（省力补给）`,
      UI.font.greenInk,
    );

    this.addRowButton(LEFT_X + COL_W - 128, rowY, '买 1', COLOR_BTN_BUY, () => this.buyMaterialPackOne(kind));
  }

  private renderBuySeeds(itemIds: readonly string[], rowOffset: number): void {
    const rows = itemIds.slice(0, MAX_ROWS - rowOffset);
    if (rows.length === 0) {
      if (rowOffset === 0) this.addRowText(LEFT_X, 0, `${time.currentSeason.name}没有能下种的菜`, UI.font.dim);
      return;
    }

    rows.forEach((itemId, i) => {
      const item = ITEM_BY_ID.get(itemId);
      const crop = item ? CROP_BY_ID.get(item.cropId) : undefined;
      if (!item || !crop) return;

      const rowY = ROW_TOP + (rowOffset + i) * ROW_H;
      this.addRowBackground(LEFT_X, rowY);
      const hasIcon = this.addRowIcon(LEFT_X + 8, rowY, item);
      const textX = LEFT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
      this.addRowText(textX, rowY, item.name, UI.font.text);
      this.addRowPrice(LEFT_X + COL_W - 200, rowY, `${item.price} 文`);

      this.addRowButton(LEFT_X + COL_W - 128, rowY, '买 1', COLOR_BTN_BUY, () => this.buy(itemId, 1));
      this.addRowButton(
        LEFT_X + COL_W - 66,
        rowY,
        '买 5',
        COLOR_BTN_BUY,
        (p) => this.buy(itemId, p?.event?.shiftKey ? 10 : 5),
      );

      // 顺手标一句生长天数，让「买哪个」这件事有依据。
      // 大田作物（玉米/小麦/高粱）再补一句「农田种」：种子都摆在一起，
      // 不标的话玩家会把玉米买回院子、然后发现种不下去。
      this.addRowSubText(
        textX,
        rowY,
        `${crop.growDays} 日成熟${crop.fieldCrop ? ' · 农田' : ''} · Shift 买 10`,
        UI.font.greenInk,
      );
    });
  }

  /** 卖列第一行：阿云当日紧俏作物的溢价收购（1.5 倍、单次限量），与对话入口同一份结算 */
  private renderBuybackRow(): void {
    const itemId = buybackItemId(time.currentDay);
    const item = ITEM_BY_ID.get(itemId);
    if (!item) return;

    const have = inventory.countOf(itemId);
    const unit = Math.round(item.price * BUYBACK_MULTIPLIER);
    const rowY = ROW_TOP;
    this.addRowBackground(RIGHT_X, rowY);
    const hasIcon = this.addRowIcon(RIGHT_X + 8, rowY, item);
    const textX = RIGHT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
    this.addRowText(textX, rowY, `紧俏 · ${item.name}`, UI.font.goldInk);
    this.addRowPrice(RIGHT_X + COL_W - 200, rowY, `${unit} 文/份`);
    this.addRowSubText(textX, rowY, `有 ${have} 份 · 限收 ${BUYBACK_LIMIT}`, UI.font.goldInk);

    this.addRowButton(RIGHT_X + COL_W - 128, rowY, '卖 1', COLOR_BTN_SELL, () => this.sellBuyback(1));
    this.addRowButton(RIGHT_X + COL_W - 66, rowY, `卖${BUYBACK_LIMIT}`, COLOR_BTN_SELL, () => this.sellBuyback(BUYBACK_LIMIT));
  }

  private renderSellColumn(itemIds: readonly string[], rowOffset: number): void {
    const rows = itemIds.slice(0, MAX_ROWS - rowOffset);
    if (rows.length === 0) {
      if (rowOffset === 0) this.addRowText(RIGHT_X, 0, '背包里还没有收成', UI.font.dim);
      return;
    }

    rows.forEach((itemId, i) => {
      const item = ITEM_BY_ID.get(itemId);
      if (!item) return;

      const have = inventory.countOf(itemId);
      const rowY = ROW_TOP + (rowOffset + i) * ROW_H;
      this.addRowBackground(RIGHT_X, rowY);
      const hasIcon = this.addRowIcon(RIGHT_X + 8, rowY, item);
      const textX = RIGHT_X + (hasIcon ? ROW_TEXT_X : ROW_TEXT_PLAIN);
      const iconCx = RIGHT_X + 8 + ROW_ICON / 2;
      const iconCy = rowY + (ROW_H - 6) / 2;
      attachQualityBadge(this, this.dynamic, iconCx, iconCy, ROW_ICON, itemId);
      this.addRowText(textX, rowY, item.name, qualityTextColor(itemId) ?? UI.font.text);
      this.addRowPrice(RIGHT_X + COL_W - 200, rowY, `${item.price} 文`);
      this.addRowSubText(textX, rowY, `有 ${have} 份`, UI.font.goldInk);

      this.addRowButton(RIGHT_X + COL_W - 128, rowY, '卖 1', COLOR_BTN_SELL, () => this.sell(itemId, 1));
      this.addRowButton(RIGHT_X + COL_W - 66, rowY, '全卖', COLOR_BTN_SELL, () => this.sell(itemId, have));
    });
  }

  // -------------------------------------------------------------------------
  // 行内组件
  // -------------------------------------------------------------------------

  private addRowBackground(x: number, rowY: number): void {
    const rect = this.add
      .rectangle(x, rowY, COL_W, ROW_H - 6, COLOR_ROW, 0.9)
      .setOrigin(0, 0);
    rect.setStrokeStyle(1, COLOR_STROKE, 0.45);
    this.dynamic.add(rect);
  }

  /** 行内物品插画图标；非作物物品（鱼饵 / 鱼 / 采集 / 加工品）无专属图，返回 false 留空 */
  private addRowIcon(x: number, rowY: number, item: ItemConfig): boolean {
    let key: string | null = ITEM_ART[item.id]?.key ?? null;
    if (!key && item.kind === 'seed') key = SEED_ART[item.cropId]?.key ?? null;
    else if (!key && item.kind === 'produce' && /^C\d{2}$/.test(item.cropId)) {
      key = PRODUCE_ART[item.cropId]?.key ?? null;
    }
    if (!key || !this.textures.exists(key)) return false;
    const icon = this.add
      .image(x + ROW_ICON / 2, rowY + (ROW_H - 6) / 2, key)
      .setScale(ROW_ICON_SCALE);
    this.dynamic.add(icon);
    return true;
  }

  private addRowText(x: number, rowY: number, text: string, color: string): void {
    this.dynamic.add(
      addText(this, x, rowY + 10, text, { fontFamily: FONT_FAMILY, fontSize: '14px', color }),
    );
  }

  private addRowSubText(x: number, rowY: number, text: string, color: string): void {
    this.dynamic.add(
      addText(this, x, rowY + 28, text, { fontFamily: FONT_FAMILY, fontSize: '11px', color }),
    );
  }

  private addRowPrice(x: number, rowY: number, text: string): void {
    this.dynamic.add(
      addText(this, x, rowY + 14, text, {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: UI.font.goldInk,
      }),
    );
  }

  private addRowButton(
    x: number,
    rowY: number,
    label: string,
    fill: number,
    onClick: (pointer: Phaser.Input.Pointer) => void,
  ): void {
    const rowH = ROW_H - 6;
    const cy = rowY + rowH / 2;
    const visual = this.add
      .rectangle(x, cy, ROW_BTN_W, ROW_BTN_H, fill, 0.95)
      .setOrigin(0, 0.5);
    visual.setStrokeStyle(1, COLOR_STROKE, 0.8);
    // 交互热区与视觉按钮分离：纵向撑满整行背景（视觉按钮 34 高、行背景 36 高），
    // 落点更宽容；横向不扩——相邻买/卖按钮间隙仅 8px，加宽会互相吃热区造成误触。
    const hit = this.add
      .rectangle(x, cy, ROW_BTN_W, rowH, 0xffffff, 0.001)
      .setOrigin(0, 0.5);
    hit.setInteractive({ useHandCursor: true });
    hit.on('pointerdown', (pointer: Phaser.Input.Pointer) => onClick(pointer));
    // 悬停提亮：买/卖按钮小，若没有 hover 反馈，快速操作时很难确认指针落在哪颗按钮上
    hit.on('pointerover', () => visual.setFillStyle(fill === COLOR_BTN_BUY ? 0x5f7749 : 0xc8734d, 1));
    hit.on('pointerout', () => visual.setFillStyle(fill, 0.95));

    const text = addText(this, x + ROW_BTN_W / 2, cy, label, {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: UI.font.onDark,
    }).setOrigin(0.5, 0.5);

    this.dynamic.add(visual);
    this.dynamic.add(hit);
    this.dynamic.add(text);
  }

  // -------------------------------------------------------------------------
  // 交易：金额一律由 EconomySystem 结算，这里只把结果转成一句提示
  // -------------------------------------------------------------------------

  private buy(itemId: string, qty: number): void {
    const result = economy.buy(itemId, qty);
    if (!result.ok) {
      bus.emit('ui:message', { text: result.reason, kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `买了 ${result.item.name} ×${result.qty}，花了 ${result.total} 文`,
      kind: 'info',
    });
  }

  private sell(itemId: string, qty: number): void {
    if (qty <= 0) return;
    const result = economy.sell(itemId, qty);
    if (!result.ok) {
      bus.emit('ui:message', { text: result.reason, kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `卖了 ${result.item.name} ×${result.qty}，得 ${result.total} 文`,
      kind: 'success',
    });
  }

  /** 买一包鱼饵：复用小满同款买饵编排（校验钱、入包、扣款、存档在编排内完成） */
  private buyBaitOne(): void {
    const r = buyBait(1);
    const item = ITEM_BY_ID.get(BAIT_ID);
    if (!r.ok) {
      bus.emit('ui:message', { text: r.reason ?? '没能买到鱼饵', kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `买了 ${item?.name ?? '鱼饵'} ×1，花了 ${item?.price ?? 5} 文`,
      kind: 'info',
    });
  }

  /** 买一包肥料：走买肥料编排（校验钱、入包、扣款、存档在编排内完成） */
  private buyFertilizerOne(): void {
    const r = buyFertilizer(1);
    const item = ITEM_BY_ID.get(FERTILIZER_ID);
    if (!r.ok) {
      bus.emit('ui:message', { text: r.reason ?? '没能买到肥料', kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `买了 ${item?.name ?? '肥料'} ×1，花了 ${item?.price ?? 10} 文`,
      kind: 'info',
    });
  }

  /** 买一份材料补给包：走买材料包编排（校验钱、入包、扣款、存档在编排内完成） */
  private buyMaterialPackOne(kind: MaterialPackKind): void {
    const pack = MATERIAL_PACKS[kind];
    const item = ITEM_BY_ID.get(pack.itemId);
    const r = buyMaterialPack(kind);
    if (!r.ok) {
      bus.emit('ui:message', { text: r.reason ?? '没能买到材料包', kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `买了 ${item?.name ?? '材料'} ×${pack.qty}，花了 ${pack.price} 文`,
      kind: 'info',
    });
  }

  /** 卖给阿云当日紧俏作物（溢价、限量）：结算走 session 编排，这里只转反馈 */
  private sellBuyback(qty: number): void {
    const r = buybackQty(qty);
    if (!r.ok) {
      bus.emit('ui:message', { text: r.reason ?? '没能收购', kind: 'warn' });
      return;
    }
    bus.emit('ui:message', {
      text: `按 ${BUYBACK_MULTIPLIER} 倍价卖了 ${r.count} 份${r.cropName}，得 ${r.total} 文`,
      kind: 'success',
    });
  }
}
