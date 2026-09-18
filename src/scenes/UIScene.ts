import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, INITIAL_MONEY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { time } from '../context';
import { SEASONS, TOTAL_DAYS } from '../data/seasons';

/** 顶部信息栏高度 */
const BAR_HEIGHT = 46;

/**
 * 界面场景：HUD、时间条与提示信息。
 *
 * 与 FarmScene 并行运行 —— 这样界面元素不随摄像机滚动
 * （立项文档 5.2）。本场景同样不含任何业务规则，只订阅事件并渲染。
 */
export class UIScene extends Phaser.Scene {
  private seasonText!: Phaser.GameObjects.Text;
  private dayText!: Phaser.GameObjects.Text;
  private moneyText!: Phaser.GameObjects.Text;
  private messageText!: Phaser.GameObjects.Text;
  private messageTween?: Phaser.Tweens.Tween;
  private unsubscribers: Array<() => void> = [];

  constructor() {
    super('UIScene');
  }

  create(): void {
    this.scene.bringToTop();

    this.add.rectangle(0, 0, VIEW_WIDTH, BAR_HEIGHT, 0x111a12, 0.9).setOrigin(0, 0);

    this.seasonText = this.add.text(20, 14, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '17px',
      color: '#e8f5e9',
    });

    this.dayText = this.add.text(300, 16, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: '#9ccc9c',
    });

    this.moneyText = this.add
      .text(VIEW_WIDTH - 20, 15, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        color: '#ffd54f',
      })
      .setOrigin(1, 0);

    this.messageText = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT - 48, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#ffffff',
        backgroundColor: '#0d140bcc',
        padding: { x: 14, y: 7 },
      })
      .setOrigin(0.5, 0);

    // 文本为空时 Phaser 仍会绘制 backgroundColor，因此先隐藏，有消息时再显示
    this.messageText.setVisible(false);

    // 只订阅，不反向调用场景层 —— 层间通信全部经由事件总线
    this.unsubscribers.push(
      bus.on('time:changed', (p) => this.renderTime(p.day, p.seasonIndex)),
      bus.on('money:changed', (p) => this.renderMoney(p.money)),
      bus.on('ui:message', (p) => this.showMessage(p.text, p.kind)),
    );

    // UIScene 启动晚于 FarmScene 的首次广播，这里按当前时间补一次初始渲染
    this.renderTime(time.currentDay, time.currentSeasonIndex);
    this.renderMoney(INITIAL_MONEY);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribers) off();
      this.unsubscribers = [];
    });
  }

  private renderTime(day: number, seasonIndex: number): void {
    const season = SEASONS[seasonIndex];
    this.seasonText.setText(`${season.name} · ${season.palette}`);
    this.dayText.setText(`第 ${day} / ${TOTAL_DAYS} 日 · ${season.dateRange}`);
  }

  private renderMoney(money: number): void {
    this.moneyText.setText(`${money} 文`);
  }

  private showMessage(text: string, kind: 'info' | 'success' | 'warn'): void {
    const color = kind === 'success' ? '#a5d6a7' : kind === 'warn' ? '#ffcc80' : '#ffffff';

    this.messageText.setText(text);
    this.messageText.setColor(color);
    this.messageText.setAlpha(1);
    this.messageText.setVisible(true);

    this.messageTween?.remove();
    this.messageTween = this.tweens.add({
      targets: this.messageText,
      alpha: 0.3,
      delay: 2200,
      duration: 600,
    });
  }
}
