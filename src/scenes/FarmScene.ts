import Phaser from 'phaser';

import { bus } from '../bus';
import { FONT_FAMILY, INITIAL_MONEY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { time } from '../context';
import { CROPS, CROP_BY_ID } from '../data/crops';
import type { CropConfig } from '../data/crops';
import { getProgress, getStage, getYield, isSeasonFit } from '../systems/cropSystem';
import { isFinalDay } from '../systems/timeSystem';
import { createEmptyPlot } from '../types/game';
import type { CropStage, PlotState, SeasonId } from '../types/game';

// ---------------------------------------------------------------------------
// 网格与画布参数
// ---------------------------------------------------------------------------

const COLS = 14;
const ROWS = 9;
const TILE = 48;
const GRID_W = COLS * TILE;
const GRID_H = ROWS * TILE;

const ORIGIN_X = (VIEW_WIDTH - GRID_W) / 2;
const ORIGIN_Y = (VIEW_HEIGHT - GRID_H) / 2 + 16;

// 土壤与作物的颜色常量。集中在此处，便于后续替换为节气色彩系统。
const COLOR_SOIL_RAW = 0x6b5b3e;
const COLOR_SOIL_TILLED = 0x8a7350;
const COLOR_SOIL_WET = 0x5c4a30;
const COLOR_CURSOR = 0xffd54f;

const STAGE_COLOR: Record<CropStage, number> = {
  seed: 0x6b8e23,
  sprout: 0x7cb342,
  growing: 0x558b2f,
  mature: 0xf9a825,
  wilted: 0x795548,
};

const STAGE_LABEL: Record<CropStage, string> = {
  seed: '种子',
  sprout: '幼芽',
  growing: '生长中',
  mature: '可以收获了',
  wilted: '已枯萎',
};

/**
 * 主场景：地图、角色与地块交互。
 *
 * 注意本场景只做两件事 —— 把玩家操作翻译成事件、把事件渲染成画面。
 * 所有规则计算都在系统层，本文件不出现任何生长公式（架构约束）。
 */
export class FarmScene extends Phaser.Scene {
  private plotStates: PlotState[][] = [];
  private soilRects: Phaser.GameObjects.Rectangle[][] = [];
  private cropRects: Phaser.GameObjects.Rectangle[][] = [];

  private player!: Phaser.GameObjects.Container;
  private cursor!: Phaser.GameObjects.Rectangle;

  private col = Math.floor(COLS / 2);
  private row = Math.floor(ROWS / 2);
  private moving = false;

  private money = INITIAL_MONEY;

  /** 已上报过枯萎的地块，避免重复发布同一事件 */
  private readonly witherReported = new Set<string>();

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;

  constructor() {
    super('FarmScene');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#22301f');

    this.plotStates = Array.from({ length: ROWS }, () =>
      Array.from({ length: COLS }, () => createEmptyPlot()),
    );

    this.drawTitle();
    this.createGrid();
    this.createCursor();
    this.createPlayer();
    this.bindInput();

    // UIScene 与主场景并行运行，使 HUD 不随摄像机滚动（立项文档 5.2）
    this.scene.launch('UIScene');

    this.updateCursor();
    this.emitHudState();

    // 场景化引导：以场景内的可操作提示替代教程弹窗（交互设计决策 D1）
    const target = this.nearestUntilled();
    bus.emit('hint:shown', {
      hintId: 'first-till',
      x: target.col,
      y: target.row,
      day: time.currentDay,
    });
    bus.emit('ui:message', { text: '点击任意地块开始锄地', kind: 'info' });
  }

  update(): void {
    if (this.moving) return;

    const left = this.cursors.left.isDown || this.keyA.isDown;
    const right = this.cursors.right.isDown || this.keyD.isDown;
    const up = this.cursors.up.isDown || this.keyW.isDown;
    const down = this.cursors.down.isDown || this.keyS.isDown;
    if (!left && !right && !up && !down) return;

    const nextCol = Phaser.Math.Clamp(this.col + (right ? 1 : left ? -1 : 0), 0, COLS - 1);
    const nextRow = Phaser.Math.Clamp(this.row + (down ? 1 : up ? -1 : 0), 0, ROWS - 1);
    if (nextCol === this.col && nextRow === this.row) return;

    this.col = nextCol;
    this.row = nextRow;
    this.movePlayer();
  }

  // -------------------------------------------------------------------------
  // 绘制
  // -------------------------------------------------------------------------

  private drawTitle(): void {
    this.add
      .text(ORIGIN_X, ORIGIN_Y - 40, '山间小院', {
        fontFamily: FONT_FAMILY,
        fontSize: '20px',
        color: '#e8f5e9',
      })
      .setDepth(1);

    this.add
      .text(ORIGIN_X + 96, ORIGIN_Y - 34, '方向键 / WASD 移动 · 点击地块操作 · T 推进一日', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#9ccc9c',
      })
      .setDepth(1);
  }

  private createGrid(): void {
    for (let row = 0; row < ROWS; row += 1) {
      this.soilRects[row] = [];
      this.cropRects[row] = [];

      for (let col = 0; col < COLS; col += 1) {
        const x = this.cellX(col);
        const y = this.cellY(row);

        const soil = this.add.rectangle(x, y, TILE - 3, TILE - 3, COLOR_SOIL_RAW);
        soil.setStrokeStyle(1, 0x3d3222, 0.6);
        soil.setInteractive({ useHandCursor: true });
        soil.on('pointerdown', () => this.onPlotClicked(col, row));

        const crop = this.add.rectangle(x, y, TILE * 0.42, 8, 0xffffff);
        crop.setVisible(false);

        this.soilRects[row][col] = soil;
        this.cropRects[row][col] = crop;
      }
    }
  }

  private createCursor(): void {
    this.cursor = this.add.rectangle(0, 0, TILE - 2, TILE - 2);
    this.cursor.setStrokeStyle(2, COLOR_CURSOR, 0.9);
    this.cursor.setDepth(5);
  }

  private createPlayer(): void {
    const body = this.add.rectangle(0, 0, 20, 24, 0x2e7d32);
    const head = this.add.circle(0, -18, 10, 0xf5d6a8);
    const hat = this.add.rectangle(0, -25, 26, 5, 0x33691e);

    this.player = this.add.container(this.cellX(this.col), this.cellY(this.row), [
      body,
      head,
      hat,
    ]);
    this.player.setDepth(10);
  }

  // -------------------------------------------------------------------------
  // 输入
  // -------------------------------------------------------------------------

  private bindInput(): void {
    const kb = this.input.keyboard;
    if (!kb) return;

    this.cursors = kb.createCursorKeys();
    this.keyW = kb.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyS = kb.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    kb.on('keydown-SPACE', () => this.onPlotClicked(this.col, this.row));
    kb.on('keydown-T', () => this.advanceDay());

    // 网格之外的点击计为无效点击，供 H1 的误操作率指标使用（附录 D）
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.isInsideGrid(pointer.x, pointer.y)) {
        bus.emit('ui:mistap', { x: Math.round(pointer.x), y: Math.round(pointer.y) });
      }
    });
  }

  // -------------------------------------------------------------------------
  // 玩法动作 —— 只发布事件，不含任何采集调用
  // -------------------------------------------------------------------------

  private onPlotClicked(col: number, row: number): void {
    const plot = this.plotStates[row][col];
    const today = time.currentDay;

    // 1) 未锄地 → 锄地
    if (!plot.tilled) {
      plot.tilled = true;
      bus.emit('plot:acted', { x: col, y: row, action: 'till' });
      time.countAction();
      this.refreshPlot(col, row);
      this.emitHudState();
      return;
    }

    // 2) 已锄地且空地 → 播种（自动选择当前节气的适播作物）
    if (plot.cropId === null) {
      const season = time.currentSeason.id;
      const crop = this.pickCropForSeason(season);
      plot.cropId = crop.id;
      plot.plantedDay = today;
      plot.wateredDays = [];
      this.witherReported.delete(`${col},${row}`);

      bus.emit('crop:planted', {
        cropId: crop.id,
        x: col,
        y: row,
        day: today,
        seasonFit: isSeasonFit(crop, season),
      });
      time.countAction();
      this.refreshPlot(col, row);
      bus.emit('ui:message', { text: `播下了 ${crop.name}`, kind: 'success' });
      return;
    }

    const crop = CROP_BY_ID.get(plot.cropId);
    if (!crop || plot.plantedDay === null) return;

    const stage = getStage(crop, plot.plantedDay, plot.wateredDays, today);

    // 3) 成熟 → 收获
    if (stage === 'mature') {
      const amount = getYield();
      const income = crop.basePrice * amount;

      bus.emit('crop:harvested', { cropId: crop.id, yield: amount, day: today });
      time.countAction();

      this.money += income;
      plot.cropId = null;
      plot.plantedDay = null;
      plot.wateredDays = [];

      this.refreshPlot(col, row);
      bus.emit('money:changed', { money: this.money, delta: income });
      bus.emit('ui:message', { text: `收获 ${crop.name}，+${income} 文`, kind: 'success' });
      return;
    }

    // 4) 枯萎 → 清理，作物枯萎只损失种子成本，不设游戏结束（交互设计决策 D7）
    if (stage === 'wilted') {
      plot.cropId = null;
      plot.plantedDay = null;
      plot.wateredDays = [];
      this.witherReported.delete(`${col},${row}`);
      this.refreshPlot(col, row);
      bus.emit('ui:message', { text: `${crop.name} 枯了，地还在`, kind: 'warn' });
      return;
    }

    // 5) 其余情况 → 浇水（同一天重复浇水不重复计数）
    if (!plot.wateredDays.includes(today)) {
      plot.wateredDays.push(today);
      bus.emit('crop:watered', { x: col, y: row, day: today });
      time.countAction();
      this.refreshPlot(col, row);

      // 用浇水「之后」的阶段出文案：否则最后一次浇水把作物浇到成熟时，
      // 提示仍会写「生长中」，与实际画面不符。
      const stageAfter = getStage(crop, plot.plantedDay, plot.wateredDays, today);
      const text =
        stageAfter === 'mature'
          ? `${crop.name} 熟了，可以收获`
          : `给 ${crop.name} 浇了水（${STAGE_LABEL[stageAfter]}）`;
      bus.emit('ui:message', { text, kind: stageAfter === 'mature' ? 'success' : 'info' });
    } else {
      bus.emit('ui:message', { text: `${crop.name} 今天已经浇过了`, kind: 'info' });
    }
  }

  private advanceDay(): void {
    if (isFinalDay(time.currentDay)) {
      bus.emit('ui:message', { text: '已到秋分，本年结束', kind: 'warn' });
      return;
    }

    time.advanceDay();
    this.refreshAllPlots();
    this.reportWithering();

    bus.emit('ui:message', {
      text: `第 ${time.currentDay} 日 · ${time.currentSeason.name}`,
      kind: 'info',
    });

    if (isFinalDay(time.currentDay)) {
      bus.emit('ui:message', { text: '秋分到了 —— 丰收宴见', kind: 'success' });
    }
  }

  /** 推进一日后检查是否出现枯萎，只在状态首次翻转时上报 */
  private reportWithering(): void {
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const plot = this.plotStates[row][col];
        if (plot.cropId === null || plot.plantedDay === null) continue;

        const crop = CROP_BY_ID.get(plot.cropId);
        if (!crop) continue;

        const stage = getStage(crop, plot.plantedDay, plot.wateredDays, time.currentDay);
        const key = `${col},${row}`;
        if (stage === 'wilted' && !this.witherReported.has(key)) {
          this.witherReported.add(key);
          bus.emit('crop:wilted', {
            cropId: crop.id,
            daysSincePlanted: time.currentDay - plot.plantedDay,
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 渲染刷新
  // -------------------------------------------------------------------------

  private refreshPlot(col: number, row: number): void {
    const plot = this.plotStates[row][col];
    const soil = this.soilRects[row][col];

    if (!plot.tilled) {
      soil.setFillStyle(COLOR_SOIL_RAW);
    } else if (plot.wateredDays.includes(time.currentDay)) {
      soil.setFillStyle(COLOR_SOIL_WET);
    } else {
      soil.setFillStyle(COLOR_SOIL_TILLED);
    }

    this.renderCrop(col, row);
  }

  private refreshAllPlots(): void {
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        this.refreshPlot(col, row);
      }
    }
  }

  private renderCrop(col: number, row: number): void {
    const plot = this.plotStates[row][col];
    const rect = this.cropRects[row][col];

    if (plot.cropId === null || plot.plantedDay === null) {
      rect.setVisible(false);
      return;
    }

    const crop = CROP_BY_ID.get(plot.cropId);
    if (!crop) {
      rect.setVisible(false);
      return;
    }

    const today = time.currentDay;
    const stage = getStage(crop, plot.plantedDay, plot.wateredDays, today);
    const progress = getProgress(crop, plot.plantedDay, plot.wateredDays, today);

    const height = 8 + progress * (TILE * 0.55);
    const bottom = this.cellY(row) + TILE / 2 - 6;

    rect.setVisible(true);
    rect.setFillStyle(STAGE_COLOR[stage]);
    rect.setDisplaySize(TILE * 0.42, height);
    rect.setPosition(this.cellX(col), bottom - height / 2);
    rect.setAlpha(stage === 'wilted' ? 0.45 : 1);
  }

  private movePlayer(): void {
    this.moving = true;
    this.tweens.add({
      targets: this.player,
      x: this.cellX(this.col),
      y: this.cellY(this.row),
      duration: 110,
      onComplete: () => {
        this.moving = false;
      },
    });
    this.updateCursor();
  }

  private updateCursor(): void {
    this.cursor.setPosition(this.cellX(this.col), this.cellY(this.row));
  }

  private emitHudState(): void {
    bus.emit('money:changed', { money: this.money, delta: 0 });
  }

  // -------------------------------------------------------------------------
  // 工具
  // -------------------------------------------------------------------------

  private cellX(col: number): number {
    return ORIGIN_X + col * TILE + TILE / 2;
  }

  private cellY(row: number): number {
    return ORIGIN_Y + row * TILE + TILE / 2;
  }

  private isInsideGrid(x: number, y: number): boolean {
    return x >= ORIGIN_X && x <= ORIGIN_X + GRID_W && y >= ORIGIN_Y && y <= ORIGIN_Y + GRID_H;
  }

  private pickCropForSeason(season: SeasonId): CropConfig {
    return CROPS.find((crop) => crop.sowSeason === season) ?? CROPS[0];
  }

  private nearestUntilled(): { col: number; row: number } {
    return { col: Math.floor(COLS / 2), row: Math.floor(ROWS / 2) };
  }
}
