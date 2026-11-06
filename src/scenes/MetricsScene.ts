import Phaser from 'phaser';

import { bus } from '../bus';
import { analytics } from '../context';
import { FONT_FAMILY, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { CATEGORY_LABELS } from '../data/analyticsSpec';
import { emitSessionStart } from '../session';
import { buildExport, computeMetrics, formatDuration, toCsv, type SessionMetrics } from '../systems/metricsSystem';
import { addText, applyModalScale } from './renderScale';

/**
 * 埋点指标面板 —— 流程表 5.6。
 *
 * 完成标准：「完成率、耗时、操作次数可实时查看」。
 * 这三个量的定义、换算与口径全部在 systems/metricsSystem.ts（纯函数、可单测），
 * 本场景只做一件事：每半秒把它们画到屏幕上。**面板里没有任何算术** ——
 * 一旦把公式写进界面，报告里的数字就与单测覆盖的那份逻辑分了叉。
 *
 * 面板是模态的：打开时广播 metrics:opened，FarmScene 冻结自己的输入。
 * 这一点在测试现场很要命 —— 主持人点「导出」时若顺带点到面板底下的地块，
 * 那一下会变成一条真实埋点，凭空污染正在采集的数据。
 *
 * 入口是 F10，不放进底部工具栏：被试不该看到它。
 * 指标面板是**给主持人看的仪表盘**，出现在被试的界面上会引入
 * 与任务无关的干扰（也会暴露「四张任务卡分别是什么」，直接毁掉任务三的测试）。
 */

// ---------------------------------------------------------------------------
// 布局
// ---------------------------------------------------------------------------

const PANEL = { x: 60, y: 24, w: 840, h: 566 };
const PAD = 16;
const CX = PANEL.x + PAD;
const CW = PANEL.w - PAD * 2;

const TITLE_Y = PANEL.y + 10;

/** 四张 KPI 卡 */
const KPI_Y = PANEL.y + 48;
const KPI_H = 64;
const KPI_GAP = 10;
const KPI_W = Math.floor((CW - KPI_GAP * 3) / 4);

/** 下半区两栏 */
const SEC_Y = KPI_Y + KPI_H + 10;
const SEC_H = 354;
const LEFT_W = 470;
const RIGHT_X = CX + LEFT_W + 18;
const RIGHT_W = CW - LEFT_W - 18;

/** 任务卡行 */
const TASK_ROW_TOP = SEC_Y + 34;
const TASK_ROW_H = 78;

/** 事件计数行 */
const EVENT_ROW_TOP = SEC_Y + 34;
const EVENT_ROW_H = 30;
const EVENT_ROWS = 6;

/** 按钮行 */
const BTN_Y = SEC_Y + SEC_H + 14;
const BTN_H = 34;

const COLOR_PANEL = 0x131c13;
const COLOR_SECTION = 0x1a2417;
const COLOR_ROW = 0x22301f;
const COLOR_ROW_DONE = 0x1e2f1c;
const COLOR_STROKE = 0x4a6347;
const COLOR_BAR = 0x5f9e5a;
const COLOR_BTN = 0x2c4229;
const COLOR_BTN_WARN = 0x5a2b26;

const TXT = '#e6f2e4';
const TXT_MUTED = '#8fa88c';
const TXT_ACCENT = '#ffd54f';
const TXT_DONE = '#8ce08c';
const TXT_PENDING = '#93a891';
const TXT_ERR = '#ff9d92';

/** 被试编号的可选值。课程设计的样本量就是 5，多留两个余量 */
const PARTICIPANTS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];

/** 刷新间隔。半秒足够「实时」，也不至于让文字每帧重建 */
const REFRESH_MS = 500;

interface TaskRow {
  bg: Phaser.GameObjects.Rectangle;
  index: Phaser.GameObjects.Text;
  title: Phaser.GameObjects.Text;
  status: Phaser.GameObjects.Text;
  cond: Phaser.GameObjects.Text;
  meta: Phaser.GameObjects.Text;
}

interface EventRow {
  bar: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  count: Phaser.GameObjects.Text;
}

export class MetricsScene extends Phaser.Scene {
  private kpi: Array<{ label: Phaser.GameObjects.Text; value: Phaser.GameObjects.Text; sub: Phaser.GameObjects.Text }> = [];
  private taskRows: TaskRow[] = [];
  private eventRows: EventRow[] = [];
  private categoryText!: Phaser.GameObjects.Text;
  private firstsText!: Phaser.GameObjects.Text;
  private participantText!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;
  private toastTimer?: Phaser.Time.TimerEvent;

  private participantIndex = 0;

  constructor() {
    super('MetricsScene');
  }

  create(): void {
    applyModalScale(this);
    this.scene.bringToTop();
    // 星露谷式面板浮现：短淡入，避免直接硬弹出
    this.cameras.main.fadeIn(160, 0, 0, 0);

    // 遮罩兼点击吞噬层：面板之外的点击不该落到下层
    // 遮罩做宽：相机被 applyModalScale 整体右移过，只盖 0..960 会在宽屏上露出左边一条
    const mask = this.add
      .rectangle(-VIEW_WIDTH, 0, VIEW_WIDTH * 3, VIEW_HEIGHT, 0x000000, 0.6)
      .setOrigin(0, 0);
    mask.setInteractive();
    // 点遮罩即关闭，与大多数仪表盘同构；也给「F10 忘了」留一条退路
    mask.on('pointerdown', () => this.close());

    const panel = this.add.rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, COLOR_PANEL, 0.98).setOrigin(0, 0);
    panel.setStrokeStyle(1, COLOR_STROKE, 0.9);
    panel.setInteractive();

    this.createHeader();
    this.createKpi();
    this.createTaskSection();
    this.createEventSection();
    this.createButtons();

    this.refresh();

    // 半秒一刷：现场主持人看的是「现在进行到哪一步」，
    // 一秒钟以上的延迟会让他怀疑是不是卡住了
    this.time.addEvent({ delay: REFRESH_MS, loop: true, callback: () => this.refresh() });

    // 打开即锁住下层场景的输入，关掉再放开
    bus.emit('metrics:opened', {});

    // 场景停掉时一定要把输入还回去 —— 否则关掉面板后角色再也走不动，
    // 而这在测试现场看起来就是「游戏坏了」
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => bus.emit('metrics:closed', {}));

    // ESC 关闭。F10 由 UIScene 统一分发（本场景不活跃时收不到键盘）
    this.input.keyboard?.on('keydown-ESC', () => this.close());
  }

  // -------------------------------------------------------------------------
  // 静态骨架
  // -------------------------------------------------------------------------

  private createHeader(): void {
    addText(this, CX, TITLE_Y, '埋点指标面板', {
      fontFamily: FONT_FAMILY,
      fontSize: '17px',
      color: TXT,
    });
    addText(this, CX + 148, TITLE_Y + 4, '流程表 5.6 · 完成率 / 耗时 / 操作次数', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: TXT_MUTED,
    });

    // 被试编号选择器：左上右下的 ‹ › 两个按钮 + 中间的值
    addText(this, 748, TITLE_Y + 4, '被试', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: TXT_MUTED,
    }).setOrigin(0, 0);

    this.participantText = addText(this, 830, TITLE_Y + 1, PARTICIPANTS[0], {
      fontFamily: FONT_FAMILY,
      fontSize: '15px',
      color: TXT_ACCENT,
    }).setOrigin(0.5, 0);

    this.makeButton(794, TITLE_Y + 10, 26, 26, '‹', COLOR_BTN, () => this.stepParticipant(-1));
    this.makeButton(866, TITLE_Y + 10, 26, 26, '›', COLOR_BTN, () => this.stepParticipant(1));
  }

  private createKpi(): void {
    const titles = ['会话时长', '完成率', '操作步数', '首次播种耗时'];
    for (let i = 0; i < titles.length; i += 1) {
      const x = CX + i * (KPI_W + KPI_GAP);
      const bg = this.add.rectangle(x, KPI_Y, KPI_W, KPI_H, COLOR_SECTION, 1).setOrigin(0, 0);
      bg.setStrokeStyle(1, COLOR_STROKE, 0.6);

      const label = addText(this, x + 12, KPI_Y + 8, titles[i], {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: TXT_MUTED,
      });
      const value = addText(this, x + 12, KPI_Y + 25, '—', {
        fontFamily: FONT_FAMILY,
        fontSize: '21px',
        color: TXT,
      });
      const sub = addText(this, x + 12, KPI_Y + 50, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: TXT_MUTED,
      });
      this.kpi.push({ label, value, sub });
    }
  }

  private createTaskSection(): void {
    const bg = this.add.rectangle(CX, SEC_Y, LEFT_W, SEC_H, COLOR_SECTION, 0.7).setOrigin(0, 0);
    bg.setStrokeStyle(1, COLOR_STROKE, 0.5);

    addText(this, CX + 12, SEC_Y + 9, '任务卡进度（立项文档附录 B）', {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: TXT,
    });

    for (let i = 0; i < 4; i += 1) {
      const y = TASK_ROW_TOP + i * TASK_ROW_H;
      const rowBg = this.add.rectangle(CX + 10, y, LEFT_W - 20, TASK_ROW_H - 8, COLOR_ROW, 0.85).setOrigin(0, 0);
      rowBg.setStrokeStyle(1, COLOR_STROKE, 0.35);

      const index = addText(this, CX + 20, y + 9, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: TXT,
      });
      const title = addText(this, CX + 66, y + 9, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: TXT,
      });
      const status = addText(this, CX + LEFT_W - 24, y + 10, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: TXT_PENDING,
      }).setOrigin(1, 0);
      const cond = addText(this, CX + 20, y + 30, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: TXT_MUTED,
      });
      const meta = addText(this, CX + 20, y + 50, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: TXT_MUTED,
      });

      this.taskRows.push({ bg: rowBg, index, title, status, cond, meta });
    }
  }

  private createEventSection(): void {
    const bg = this.add.rectangle(RIGHT_X, SEC_Y, RIGHT_W, SEC_H, COLOR_SECTION, 0.7).setOrigin(0, 0);
    bg.setStrokeStyle(1, COLOR_STROKE, 0.5);

    addText(this, RIGHT_X + 12, SEC_Y + 9, `事件计数（前 ${EVENT_ROWS}）`, {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: TXT,
    });

    for (let i = 0; i < EVENT_ROWS; i += 1) {
      const y = EVENT_ROW_TOP + i * EVENT_ROW_H;
      const bar = this.add.rectangle(RIGHT_X + 12, y + 19, 0, 5, COLOR_BAR, 1).setOrigin(0, 0);
      const label = addText(this, RIGHT_X + 12, y + 2, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: TXT,
      });
      const count = addText(this, RIGHT_X + RIGHT_W - 12, y + 2, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: TXT_MUTED,
      }).setOrigin(1, 0);
      this.eventRows.push({ bar, label, count });
    }

    this.add
      .rectangle(RIGHT_X + 12, EVENT_ROW_TOP + EVENT_ROWS * EVENT_ROW_H + 6, RIGHT_W - 24, 1, COLOR_STROKE, 0.5)
      .setOrigin(0, 0);

    this.categoryText = addText(this, RIGHT_X + 12, EVENT_ROW_TOP + EVENT_ROWS * EVENT_ROW_H + 16, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: TXT_MUTED,
    });
    addText(this, RIGHT_X + 12, EVENT_ROW_TOP + EVENT_ROWS * EVENT_ROW_H + 40, '关键动作首次出现（相对开局）', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: TXT_MUTED,
    });
    this.firstsText = addText(this, RIGHT_X + 12, EVENT_ROW_TOP + EVENT_ROWS * EVENT_ROW_H + 58, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: TXT,
    });
  }

  private createButtons(): void {
    const defs: Array<{ label: string; w: number; danger?: boolean; onClick: () => void }> = [
      { label: '导出 JSON', w: 126, onClick: () => this.exportData('json') },
      { label: '导出 CSV', w: 122, onClick: () => this.exportData('csv') },
      { label: '复制 CSV', w: 116, onClick: () => this.copyCsv() },
      { label: '清空数据', w: 116, danger: true, onClick: () => this.clearAll() },
      { label: '关闭面板', w: 116, onClick: () => this.close() },
    ];

    let x = CX;
    for (const def of defs) {
      this.makeButton(
        x + def.w / 2,
        BTN_Y + BTN_H / 2,
        def.w,
        BTN_H,
        def.label,
        def.danger ? COLOR_BTN_WARN : COLOR_BTN,
        def.onClick,
      );
      x += def.w + 10;
    }

    this.toastText = addText(this, x + 4, BTN_Y + BTN_H / 2, '', {
      fontFamily: FONT_FAMILY,
      fontSize: '12px',
      color: TXT_ACCENT,
    }).setOrigin(0, 0.5);

    addText(this, CX, BTN_Y + BTN_H + 12, '数据存于浏览器本地存储 · 换被试前请先「清空数据」· 按 F10 或 ESC 关闭 · 面板开着时游戏输入已冻结', {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: TXT_MUTED,
    });
  }

  private makeButton(
    centerX: number,
    centerY: number,
    w: number,
    h: number,
    label: string,
    color: number,
    onClick: () => void,
  ): Phaser.GameObjects.Rectangle {
    const rect = this.add.rectangle(centerX, centerY, w, h, color, 1);
    rect.setStrokeStyle(1, COLOR_STROKE, 0.8);
    rect.setInteractive({ useHandCursor: true });
    rect.on('pointerdown', onClick);
    rect.on('pointerover', () => rect.setFillStyle(color, 1).setAlpha(0.82));
    rect.on('pointerout', () => rect.setAlpha(1));

    addText(this, centerX, centerY, label, {
      fontFamily: FONT_FAMILY,
      fontSize: '13px',
      color: TXT,
    }).setOrigin(0.5, 0.5);

    return rect;
  }

  // -------------------------------------------------------------------------
  // 刷新
  // -------------------------------------------------------------------------

  private refresh(): void {
    const m = computeMetrics(analytics.all(), Date.now());
    this.renderKpi(m);
    this.renderTasks(m);
    this.renderEvents(m);
  }

  private renderKpi(m: SessionMetrics): void {
    const [elapsed, completion, steps, planting] = this.kpi;

    elapsed.value.setText(formatDuration(m.elapsedMs));
    elapsed.sub.setText(`共 ${m.total} 条记录`);

    completion.value.setText(`${m.doneCount} / ${m.tasks.length}`);
    completion.value.setColor(m.doneCount === m.tasks.length && m.tasks.length > 0 ? TXT_DONE : TXT);
    completion.sub.setText(`完成率 ${(m.completionRate * 100).toFixed(0)}%`);

    steps.value.setText(`${m.steps}`);
    steps.sub.setText(`无效输入 ${m.errors}（${(m.errorRate * 100).toFixed(1)}%）`);

    // 这一格是 H1 的核心指标。未达成时显示「—」而不是 0，
    // 免得主持人把「还没播种」读成「0 秒就种完了」
    planting.value.setText(formatDuration(m.firstPlantMs));
    planting.value.setColor(m.firstPlantMs === null ? TXT_MUTED : TXT_ACCENT);
    planting.sub.setText(m.firstPlantMs === null ? '尚未播种' : `场景提示 ${m.hints} 次`);
  }

  private renderTasks(m: SessionMetrics): void {
    m.tasks.forEach((task, i) => {
      const row = this.taskRows[i];
      if (!row) return;
      row.index.setText(task.order);
      row.title.setText(task.short);

      if (task.done) {
        row.status.setText(`已完成 · ${formatDuration(task.durationMs)}`);
        row.status.setColor(TXT_DONE);
        row.bg.setFillStyle(COLOR_ROW_DONE, 0.9);
      } else {
        row.status.setText('未完成');
        row.status.setColor(TXT_PENDING);
        row.bg.setFillStyle(COLOR_ROW, 0.85);
      }

      row.cond.setText(`条件：${task.conditions.map((c) => `${c.label}${c.done ? ' ✓' : ' ·'}`).join('　')}`);

      // 误点/被拒分开列：前者是「点空了」，后者是「点了但不允许」，
      // 二者的改进方向完全不同，合成一个「错误数」就看不出来了
      const parts = [`操作 ${task.steps} 步`, `无效点击 ${task.mistaps}`];
      if (task.rejects > 0) parts.push(`被拒 ${task.rejects}`);
      row.meta.setText(parts.join(' · '));
    });
  }

  private renderEvents(m: SessionMetrics): void {
    const top = m.counts.slice(0, EVENT_ROWS);
    const max = top.length > 0 ? top[0].count : 1;

    for (let i = 0; i < EVENT_ROWS; i += 1) {
      const row = this.eventRows[i];
      const item = top[i];
      if (!item) {
        row.label.setText('');
        row.count.setText('');
        row.bar.setSize(0, 5);
        continue;
      }
      row.label.setText(item.label);
      row.count.setText(`${item.count}`);
      // 条形长度按最大值归一 —— 绝对值没有意义（每次会话长度不同），
      // 一眼看出「哪个事件占了大头」才是这张图要回答的问题
      row.bar.setSize(Math.max(2, ((RIGHT_W - 24) * item.count) / Math.max(1, max)), 5);
    }

    const c = m.byCategory;
    this.categoryText.setText(
      `${CATEGORY_LABELS.action} ${c.action} · ${CATEGORY_LABELS.state} ${c.state} · ` +
        `${CATEGORY_LABELS.error} ${c.error} · ${CATEGORY_LABELS.meta} ${c.meta}`,
    );

    // 首次出现只列已经发生过的，避免一片「—」把真正有用的信息挤掉
    const happened = m.firsts.filter((f) => f.atMs !== null);
    if (happened.length === 0) {
      this.firstsText.setText('尚无动作记录');
      return;
    }
    const lines: string[] = [];
    for (let i = 0; i < happened.length; i += 2) {
      lines.push(happened.slice(i, i + 2).map((f) => `${f.label} ${formatDuration(f.atMs)}`).join('　'));
    }
    this.firstsText.setText(lines.slice(0, 3).join('\n'));
  }

  // -------------------------------------------------------------------------
  // 动作
  // -------------------------------------------------------------------------

  private stepParticipant(delta: number): void {
    const n = PARTICIPANTS.length;
    this.participantIndex = (this.participantIndex + delta + n) % n;
    this.participantText.setText(PARTICIPANTS[this.participantIndex]);
  }

  /** 当前被试编号。导出的文件名与 meta 都带上它 */
  private get participant(): string {
    return PARTICIPANTS[this.participantIndex];
  }

  private exportData(kind: 'json' | 'csv'): void {
    const records = [...analytics.all()];
    if (records.length === 0) {
      this.toast('还没有数据可导出', TXT_ERR);
      return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const base = `sjy-${this.participant}-${stamp}`;
    const text =
      kind === 'json'
        ? buildExport(records, { participant: this.participant, exportedAt: new Date().toISOString(), appVersion: APP_VERSION }, Date.now())
        : toCsv(records, Date.now());

    const ok = downloadFile(`${base}.${kind}`, text, kind === 'json' ? 'application/json' : 'text/csv');
    this.toast(ok ? `已导出 ${records.length} 条` : '导出被浏览器拦下了', ok ? TXT_DONE : TXT_ERR);
  }

  private async copyCsv(): Promise<void> {
    const records = [...analytics.all()];
    if (records.length === 0) {
      this.toast('还没有数据可复制', TXT_ERR);
      return;
    }
    const ok = await copyText(toCsv(records, Date.now()));
    this.toast(ok ? `已复制 ${records.length} 条` : '复制失败，请改用导出', ok ? TXT_DONE : TXT_ERR);
  }

  /**
   * 清空数据 —— 换被试之前的那一下。
   *
   * 清完必须重新落一次 `session:start`，否则新被试的零点无处可寻，
   * computeMetrics 会退到「第一条记录」当起点，而第一条记录天然晚于开局，
   * 于是「首次播种耗时」被系统性低估。这个偏差小到不容易被发现，
   * 但正好落在 H1 要比较的那个量上。
   */
  private clearAll(): void {
    analytics.clear();
    emitSessionStart(bus, false);
    this.refresh();
    this.toast('已清空，零点已重置', TXT_DONE);
  }

  private toast(message: string, color = TXT_ACCENT): void {
    this.toastText.setText(message);
    this.toastText.setColor(color);
    this.toastTimer?.remove();
    this.toastTimer = this.time.delayedCall(2600, () => this.toastText.setText(''));
  }

  private close(): void {
    this.scene.stop();
  }
}

// ---------------------------------------------------------------------------
// 浏览器侧的小工具
// ---------------------------------------------------------------------------

/** 与 package.json 的 version 保持一致 —— 导出文件里要能追溯到是哪一版跑出来的 */
const APP_VERSION = '0.1.0';

/**
 * 触发一次文件下载。
 *
 * 用 Blob + 一个临时 <a>，不起服务器、不依赖任何库 ——
 * 单文件版（file://）下同样有效，而可用性测试现场跑的可能正是单文件版。
 *
 * @returns 是否真的触发了下载（Blob 不可用时为 false）
 */
function downloadFile(filename: string, text: string, mime: string): boolean {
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
    // 立刻 revoke 会让部分浏览器来不及下载，延后一秒
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * 复制到剪贴板。
 * `navigator.clipboard` 在非安全上下文（http 局域网 IP、file://）往往不可用，
 * 而测试现场恰恰常跑在这两种情形下 —— 因此必须带 execCommand 兜底，
 * 否则「复制」按钮会变成一个悄无声息的摆设。
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 落到下面的兜底
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
