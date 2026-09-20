import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { relation } from '../context';
import { lineOf } from '../data/lines';
import { requireNpc } from '../data/npcs';
import { addText, applyRenderScale } from './renderScale';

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
const COLOR_PANEL = 0x1a2417;
const COLOR_ROW = 0x22301f;
const COLOR_STROKE = 0x4a6347;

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
    applyRenderScale(this);

    // 遮罩：压暗底层画面，同时吞掉面板之外的点击
    const mask = this.add.rectangle(0, 0, VIEW_WIDTH, VIEW_HEIGHT, 0x000000, 0.5).setOrigin(0, 0);
    mask.setInteractive();
    mask.on('pointerdown', () => this.close());

    const panel = this.add
      .rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, COLOR_PANEL, 0.98)
      .setOrigin(0, 0);
    panel.setStrokeStyle(1, COLOR_STROKE, 0.9);

    // 记录一次互动。返回值直接给出前后阶段与是否升阶 ——
    // 界面不必自己保存上一次的阶段再做比对
    const before = relation.stageOf(this.npcId);
    const result = relation.gain(this.npcId, TALK_GAIN);
    const npc = requireNpc(this.npcId);

    this.createHeader(npc.name, npc.role, result.stageName);
    this.createBody(lineOf(this.npcId, result.to));

    // 只有在真的跨阶段时才提示 —— 阶段内的点数是玩家不该看见的东西
    if (result.leveledUp) {
      const fromName = npc.stages[result.from].name;
      addText(this, PANEL.x + 24, PANEL.y + PANEL.h - 62, `（你们之间近了一些：${fromName} → ${result.stageName}）`, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#ffd54f',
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

  /** 名字 + 定位 + 阶段。阶段是玩家唯一能看到的关系刻度 */
  private createHeader(name: string, role: string, stageName: string): void {
    addText(this, PANEL.x + 24, PANEL.y + 18, name, {
      fontFamily: FONT_FAMILY,
      fontSize: '20px',
      color: '#e8f5e9',
    });

    addText(this, PANEL.x + 84, PANEL.y + 24, role, {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: '#9ccc9c',
    });

    // 阶段标签靠右，用金色区分于一般信息
    addText(this, PANEL.x + PANEL.w - 24, PANEL.y + 22, stageName, {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: '#ffd54f',
    }).setOrigin(1, 0);

    this.add
      .rectangle(PANEL.x + 24, PANEL.y + 54, PANEL.w - 48, 1, COLOR_STROKE, 0.5)
      .setOrigin(0, 0.5);
  }

  /** 台词本体：竖线 + 文本，读起来像一段引述 */
  private createBody(line: string): void {
    const x = PANEL.x + 36;
    const y = PANEL.y + 76;

    // 左侧竖线：给台词一个「引述」的视觉边界
    this.add.rectangle(x - 12, y + 6, 3, 66, COLOR_STROKE, 0.8).setOrigin(0, 0);

    addText(this, x, y, line, {
      fontFamily: FONT_FAMILY,
      fontSize: '16px',
      color: '#e8f5e9',
      wordWrap: { width: PANEL.w - 96 },
      lineSpacing: 8,
    });
  }

  private createCloseButton(): void {
    const w = 148;
    const h = 34;
    const cx = PANEL.x + PANEL.w - 24 - w / 2;
    const cy = PANEL.y + PANEL.h - 30;

    const rect = this.add.rectangle(cx, cy, w, h, COLOR_ROW, 0.98);
    rect.setStrokeStyle(1, COLOR_STROKE, 0.9);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', () => this.close());

    addText(this, cx, cy, '聊到这儿（Esc）', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: '#dfeedd',
    }).setOrigin(0.5, 0.5);
  }

  private close(): void {
    this.scene.stop();
  }
}
