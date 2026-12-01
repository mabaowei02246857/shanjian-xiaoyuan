import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { flags, inventory, relation } from '../context';
import { NPCS } from '../data/npcs';
import { judgeFestival } from '../systems/festivalSystem';
import { addText, applyModalScale } from './renderScale';
import { UI } from './ui/theme';

/**
 * 丰收宴结算 —— 秋分（第 40 日）后弹出的终局界面。
 *
 * 这是「成就感」的落点：把三项条件逐条摊开，达成打勾、未达成给出缺口，
 * 全过则宣布「丰收宴办成了」，否则给出「来年再续」的收尾。
 * 玩家 40 个游戏日的经营，在这里得到一个明确的、可回看的答复。
 *
 * 判定逻辑全部来自系统层 `judgeFestival`（纯函数），本场景只负责把它画出来。
 */

const PANEL = { w: 560, h: 380 };

export class FestivalScene extends Phaser.Scene {
  constructor() {
    super('FestivalScene');
  }

  create(): void {
    applyModalScale(this);
    // 星露谷式面板浮现：短淡入，避免直接硬弹出
    this.cameras.main.fadeIn(160, 0, 0, 0);

    // 遮罩吞掉点击，结算时游戏应处于「读结局」状态
    // 遮罩做宽：相机被 applyModalScale 整体右移过，只盖 0..960 会在宽屏上露出左边一条
    const mask = this.add
      .rectangle(-VIEW_WIDTH, 0, VIEW_WIDTH * 3, VIEW_HEIGHT, 0x000000, 0.72)
      .setOrigin(0, 0);
    mask.setInteractive();

    const cx = VIEW_WIDTH / 2;
    const cy = VIEW_HEIGHT / 2 - 10;

    // 统一面板框架：偏移投影 + 外圈深色描边
    this.add.rectangle(cx + 4, cy + 5, PANEL.w, PANEL.h, UI.colors.shadow, 0.4).setOrigin(0.5);
    const panel = this.add
      .rectangle(cx, cy, PANEL.w, PANEL.h, UI.colors.panel, 0.99)
      .setOrigin(0.5);
    panel.setStrokeStyle(2, UI.colors.stroke, 0.9);
    this.add
      .rectangle(cx, cy, PANEL.w + 8, PANEL.h + 8, 0x000000, 0)
      .setOrigin(0.5)
      .setStrokeStyle(2, UI.colors.ink, 1);

    const result = judgeFestival(inventory, relation, flags.waterwheel, NPCS.map((n) => n.id));

    // 标题
    addText(this, cx, cy - PANEL.h / 2 + 40, '秋分 · 丰收宴', {
      fontFamily: FONT_FAMILY,
      fontSize: '26px',
      color: UI.font.goldInk,
    }).setOrigin(0.5);

    const verdict = result.won ? '丰收宴，办成了。' : '今年，还差一点。';
    const verdictColor = result.won ? UI.font.greenInk : '#a74e3f';
    addText(this, cx, cy - PANEL.h / 2 + 78, verdict, {
      fontFamily: FONT_FAMILY,
      fontSize: '18px',
      color: verdictColor,
    }).setOrigin(0.5);

    // 三项条件逐条
    let y = cy - PANEL.h / 2 + 120;
    for (const req of result.requirements) {
      const mark = req.met ? '✓' : '✗';
      const markColor = req.met ? UI.font.greenInk : '#a74e3f';

      addText(this, cx - PANEL.w / 2 + 40, y, mark, {
        fontFamily: FONT_FAMILY,
        fontSize: '18px',
        color: markColor,
      });

      addText(this, cx - PANEL.w / 2 + 64, y, req.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: UI.font.text,
      });

      addText(this, cx + PANEL.w / 2 - 36, y, req.progress, {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: req.met ? UI.font.greenInk : UI.font.dim,
      }).setOrigin(1, 0);

      y += 34;
    }

    // 结局文案
    const ending = result.won
      ? '你攒下的庄稼、交下的朋友、修好的水车，\n都成了这场宴席的一部分。\n院子的灯亮了整夜。'
      : '庄稼还欠几分收成，邻里还差几句交心，\n水车也还没修好。\n不过没关系 —— 明年，芒种还会再来。';
    addText(this, cx, cy + 40, ending, {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: UI.font.text,
      align: 'center',
      lineSpacing: 8,
    }).setOrigin(0.5, 0);

    // 按钮：左「留在院子继续经营」（次，只关结算、不清档），右「重开」（主，清档再来一局）
    const btnW = 150;
    const btnH = 40;
    const gap = 16;
    const btnY = cy + PANEL.h / 2 - 40;
    const leftX = cx - (btnW + gap) / 2;
    const rightX = cx + (btnW + gap) / 2;

    const continueBtn = this.add.rectangle(leftX, btnY, btnW, btnH, UI.colors.panelSoft, 0.98);
    continueBtn.setStrokeStyle(1, UI.colors.stroke, 0.9);
    continueBtn.setInteractive({ useHandCursor: true });
    continueBtn.on('pointerdown', () => {
      bus.emit('festival:continue', {});
    });
    continueBtn.on('pointerover', () => continueBtn.setFillStyle(0xffffff, 1));
    continueBtn.on('pointerout', () => continueBtn.setFillStyle(UI.colors.panelSoft, 0.98));
    addText(this, leftX, btnY, '留在院子继续经营', {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: UI.font.text,
    }).setOrigin(0.5);

    const btn = this.add.rectangle(rightX, btnY, btnW, btnH, UI.colors.terracotta, 0.98);
    btn.setStrokeStyle(1, UI.colors.strokeGold, 0.9);
    btn.setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => {
      bus.emit('festival:restart', {});
    });
    btn.on('pointerover', () => btn.setFillStyle(0xc8734d, 1));
    btn.on('pointerout', () => btn.setFillStyle(UI.colors.terracotta, 0.98));

    addText(this, rightX, btnY, result.won ? '再办一场（重开）' : '明年再来（重开）', {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: UI.font.onDark,
    }).setOrigin(0.5);
  }
}
