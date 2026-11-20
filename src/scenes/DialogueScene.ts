import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { buyBait, buybackFromNpc, flags, relation, repairWaterwheel, time } from '../context';
import { lineOf } from '../data/lines';
import { BAIT_BUY_QTY, NPC_SERVICES, BUYBACK_MULTIPLIER, todayBuybackCrop } from '../data/services';
import { requireNpc } from '../data/npcs';
import { makeNpcTextures, PORTRAIT_ART } from './art';
import { addText, applyModalScale } from './renderScale';
import { UI } from './ui/theme';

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

/**
 * 一次交谈累积的互动量。
 * 取 5 是为了让「聊几次进一级」有个大致可感的节奏（首级阈值 20，约四次），
 * 而不是聊一次就跳级、让阶段变化失去分量。
 */
export const TALK_GAIN = 5;

export class DialogueScene extends Phaser.Scene {
  private npcId!: string;
  private unsubscribers: Array<() => void> = [];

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
    kb?.on('keydown-ESC', () => this.close());
    // 空格同样关闭：与「操作当前格」共用按键不冲突，因为对话打开时
    // FarmScene 的输入已被冻结
    kb?.on('keydown-SPACE', () => this.close());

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
    addText(this, PANEL.x + 24, PANEL.y + 40, stageName, {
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

    const services = NPC_SERVICES[this.npcId] ?? [];
    services.forEach((svc, i) => {
      const w = 196;
      const x = PANEL.x + 24 + i * (w + 12);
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

    resultText = addText(this, PANEL.x + 24, PANEL.y + PANEL.h - 58, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: UI.font.goldInk,
    });

    this.createCloseButton();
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
