import Phaser from 'phaser';

import './style.css';
import { VIEW_HEIGHT, VIEW_WIDTH } from './config';
import { FarmScene } from './scenes/FarmScene';
import { ShopScene } from './scenes/ShopScene';
import { UIScene } from './scenes/UIScene';

/**
 * 入口：装配 Phaser 游戏实例。
 *
 * 场景注册顺序即渲染顺序 —— UIScene 在 FarmScene 之后注册，
 * 因此始终绘制在主场景之上；两者并行运行，互不切换。
 * ShopScene 最后注册，按需由 UIScene 启停，盖在 HUD 之上。
 */
const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: VIEW_WIDTH,
  height: VIEW_HEIGHT,
  backgroundColor: '#22301f',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [FarmScene, UIScene, ShopScene],
};

new Phaser.Game(config);
