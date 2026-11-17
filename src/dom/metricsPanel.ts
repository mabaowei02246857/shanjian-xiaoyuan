import { bus } from '../bus';
import { analytics } from '../context';
import { CATEGORY_LABELS } from '../data/analyticsSpec';
import { UI_FONT_FAMILY, uiCss } from '../data/uiTokens';
import { emitSessionStart } from '../session';
import {
  buildExport,
  computeMetrics,
  formatDuration,
  toCsv,
  type SessionMetrics,
} from '../systems/metricsSystem';

/**
 * 埋点指标面板 —— **DOM/CSS 覆盖层试点**（v2 改造，准备文档约束 C）。
 *
 * 由原 Phaser 场景 `scenes/MetricsScene.ts` 迁移而来，用来验证四件事：
 *
 * 1. **事件同步**：开关仍广播 `metrics:opened/closed`，FarmScene 照原样冻结/恢复
 *    输入 —— 对下层而言，这个面板是 Phaser 画的还是 DOM 画的没有任何区别。
 * 2. **状态不镜像**：面板**不持有任何游戏状态**。每半秒调用系统层纯函数
 *    `computeMetrics(analytics.all(), now)` 现算现渲染，口径与单测、探针、导出
 *    完全一致。唯一留在面板里的 `participantIndex` 是「当前查看哪个被试」的
 *    界面本地状态，不属于游戏世界。
 * 3. **单文件打包**：样式是运行时注入的 `<style>` 字符串，不引任何框架、
 *    不产生额外 chunk，`build:standalone` 的单文件离线版同样可用。
 * 4. **字体内联**：本版用系统字体回退栈（`uiTokens.UI_FONT_FAMILY`），
 *    中文字形子集化 + base64 `@font-face` 内联是独立工序（准备文档约束 B），
 *    不在本次试点范围。
 *
 * 面板是模态的、被试不可见的**主持人仪表盘**，入口 F10（UIScene 统一分发）。
 * 选它做首个 DOM 试点正因为它不在玩家主链路：迁移不触碰任何玩家侧 e2e 断言。
 */

const APP_VERSION = '0.1.0';
const PARTICIPANTS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
const REFRESH_MS = 500;
const EVENT_ROWS = 6;

const C = {
  paper: uiCss('paper'),
  ink: uiCss('ink'),
  indigo: uiCss('indigo'),
  bamboo: uiCss('bamboo'),
  cinnabar: uiCss('cinnabar'),
  gold: uiCss('gold'),
  wood: uiCss('wood'),
  water: uiCss('water'),
};

/** 运行时注入一次样式。字符串常量，随 JS 一起内联进单文件版 */
const CSS = `
.sjy-metrics-mask{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.6);
  display:flex;align-items:center;justify-content:center;font-family:${UI_FONT_FAMILY.sans};}
.sjy-metrics-panel{width:840px;max-width:94vw;max-height:92vh;overflow:auto;
  background:${C.paper};color:${C.ink};border:1px solid ${C.wood};
  box-shadow:0 12px 40px rgba(0,0,0,.45);padding:16px 20px 14px;box-sizing:border-box;}
.sjy-metrics-head{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;}
.sjy-metrics-title{font-size:20px;font-weight:700;font-family:${UI_FONT_FAMILY.serif};}
.sjy-metrics-sub{font-size:12px;opacity:.72;}
.sjy-metrics-pp{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:13px;}
.sjy-metrics-pp b{color:${C.cinnabar};font-size:16px;min-width:28px;text-align:center;}
.sjy-metrics-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px;}
.sjy-kpi{background:${C.indigo};color:${C.paper};padding:10px 12px;border:1px solid ${C.wood};}
.sjy-kpi .l{font-size:12px;opacity:.8;}
.sjy-kpi .v{font-size:22px;font-weight:700;line-height:1.3;}
.sjy-kpi .s{font-size:11px;opacity:.75;}
.sjy-metrics-cols{display:grid;grid-template-columns:1.35fr 1fr;gap:16px;margin-top:14px;}
.sjy-sec h3{margin:0 0 8px;font-size:14px;font-family:${UI_FONT_FAMILY.serif};
  border-bottom:1px solid ${C.wood};padding-bottom:5px;}
.sjy-task{border:1px solid ${C.wood};padding:8px 10px;margin-bottom:8px;background:rgba(255,255,255,.28);}
.sjy-task.done{background:rgba(101,122,79,.18);border-color:${C.bamboo};}
.sjy-task .r1{display:flex;gap:10px;font-size:14px;}
.sjy-task .r1 .st{margin-left:auto;font-size:12px;white-space:nowrap;}
.sjy-task.done .r1 .st{color:${C.bamboo};font-weight:700;}
.sjy-task .r2,.sjy-task .r3{font-size:11px;opacity:.78;margin-top:3px;}
.sjy-ev{display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:6px;}
.sjy-ev .n{flex:1;}
.sjy-ev .c{opacity:.75;min-width:26px;text-align:right;}
.sjy-ev .bar{height:5px;background:${C.water};min-width:2px;}
.sjy-cat{font-size:11px;opacity:.78;border-top:1px solid ${C.wood};padding-top:8px;margin-top:8px;}
.sjy-firsts{font-size:12px;line-height:1.7;white-space:pre-line;}
.sjy-metrics-btns{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:16px;}
.sjy-btn{font-family:${UI_FONT_FAMILY.sans};font-size:13px;cursor:pointer;
  min-height:34px;padding:6px 16px;border:1px solid ${C.wood};
  background:${C.bamboo};color:${C.paper};}
.sjy-btn:hover{filter:brightness(1.08);}
.sjy-btn.warn{background:${C.cinnabar};}
.sjy-btn.ghost{background:transparent;color:${C.ink};}
.sjy-metrics-toast{font-size:12px;color:${C.cinnabar};min-height:16px;}
.sjy-metrics-foot{margin-top:10px;font-size:11px;opacity:.7;line-height:1.6;}
.sjy-metrics-pp button{min-width:26px;min-height:26px;padding:0 6px;font-size:14px;}
`;

let styleInjected = false;
function injectStyle(): void {
  if (styleInjected) return;
  const el = document.createElement('style');
  el.id = 'sjy-metrics-style';
  el.textContent = CSS;
  document.head.appendChild(el);
  styleInjected = true;
}

class DomMetricsPanel {
  private mask: HTMLDivElement | null = null;
  private kpiValues: Array<{ v: HTMLElement; s: HTMLElement }> = [];
  private taskBox: HTMLElement | null = null;
  private eventBox: HTMLElement | null = null;
  private catText: HTMLElement | null = null;
  private firstsText: HTMLElement | null = null;
  private participantText: HTMLElement | null = null;
  private toastText: HTMLElement | null = null;
  private participantIndex = 0;
  private timer: number | null = null;
  private toastTimer: number | null = null;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.close();
  };

  isOpen(): boolean {
    return this.mask !== null;
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  open(): void {
    if (this.mask) return;
    injectStyle();
    this.build();
    this.refresh();
    this.timer = window.setInterval(() => this.refresh(), REFRESH_MS);
    document.addEventListener('keydown', this.onKey);
    // 打开即锁住下层输入（FarmScene 订阅此事件冻结自己）
    bus.emit('metrics:opened', {});
  }

  close(): void {
    if (!this.mask) return;
    this.mask.remove();
    this.mask = null;
    this.kpiValues = [];
    this.taskBox = null;
    this.eventBox = null;
    this.catText = null;
    this.firstsText = null;
    this.participantText = null;
    this.toastText = null;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    document.removeEventListener('keydown', this.onKey);
    bus.emit('metrics:closed', {});
  }

  /** 供探针/冒烟读取：面板当前渲染出的全部可见文本（断言「真的画出来了」） */
  texts(): string[] {
    if (!this.mask) return [];
    const out: string[] = [];
    const walk = (el: Element): void => {
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = node.textContent?.trim() ?? '';
          if (t) out.push(t);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          walk(node as Element);
        }
      }
    };
    walk(this.mask);
    return out;
  }

  // -------------------------------------------------------------------------
  // 骨架
  // -------------------------------------------------------------------------

  private build(): void {
    const mask = document.createElement('div');
    mask.className = 'sjy-metrics-mask';
    mask.addEventListener('pointerdown', (e) => {
      if (e.target === mask) this.close();
    });
    const panel = document.createElement('div');
    panel.className = 'sjy-metrics-panel';
    mask.appendChild(panel);

    // 头部：标题 + 副标题 + 被试选择器
    const head = el('div', 'sjy-metrics-head');
    head.append(
      el('span', 'sjy-metrics-title', '埋点指标面板'),
      el('span', 'sjy-metrics-sub', '流程表 5.6 · 完成率 / 耗时 / 操作次数'),
    );
    const pp = el('div', 'sjy-metrics-pp');
    pp.append(el('span', '', '被试'));
    const prev = button('‹', 'ghost', () => this.stepParticipant(-1));
    this.participantText = el('b', '', PARTICIPANTS[this.participantIndex]);
    const next = button('›', 'ghost', () => this.stepParticipant(1));
    pp.append(prev, this.participantText, next);
    head.append(pp);
    panel.append(head);

    // 四张 KPI 卡
    const kpis = el('div', 'sjy-metrics-kpis');
    for (const title of ['会话时长', '完成率', '操作步数', '首次播种耗时']) {
      const card = el('div', 'sjy-kpi');
      const v = el('div', 'v', '—');
      const s = el('div', 's', '');
      card.append(el('div', 'l', title), v, s);
      kpis.append(card);
      this.kpiValues.push({ v, s });
    }
    panel.append(kpis);

    // 两栏：任务卡进度 + 事件计数
    const cols = el('div', 'sjy-metrics-cols');
    const left = el('div', 'sjy-sec');
    left.append(el('h3', '', '任务卡进度（立项文档附录 B）'));
    this.taskBox = el('div', '');
    left.append(this.taskBox);
    const right = el('div', 'sjy-sec');
    right.append(el('h3', '', `事件计数（前 ${EVENT_ROWS}）`));
    this.eventBox = el('div', '');
    this.catText = el('div', 'sjy-cat', '');
    right.append(this.eventBox, this.catText, el('div', 'sjy-cat', '关键动作首次出现（相对开局）'));
    this.firstsText = el('div', 'sjy-firsts', '');
    right.append(this.firstsText);
    cols.append(left, right);
    panel.append(cols);

    // 按钮行
    const btns = el('div', 'sjy-metrics-btns');
    btns.append(
      button('导出 JSON', '', () => this.exportData('json')),
      button('导出 CSV', '', () => this.exportData('csv')),
      button('复制 CSV', '', () => void this.copyCsv()),
      button('清空数据', 'warn', () => this.clearAll()),
      button('关闭面板', 'ghost', () => this.close()),
    );
    this.toastText = el('span', 'sjy-metrics-toast', '');
    btns.append(this.toastText);
    panel.append(btns);

    panel.append(
      el(
        'div',
        'sjy-metrics-foot',
        '数据存于浏览器本地存储 · 换被试前请先「清空数据」· 按 F10 或 ESC 关闭 · 面板开着时游戏输入已冻结',
      ),
    );

    document.body.appendChild(mask);
    this.mask = mask;
  }

  // -------------------------------------------------------------------------
  // 刷新（数据全部现算，不镜像）
  // -------------------------------------------------------------------------

  private refresh(): void {
    const m = computeMetrics(analytics.all(), Date.now());
    this.renderKpi(m);
    this.renderTasks(m);
    this.renderEvents(m);
  }

  private renderKpi(m: SessionMetrics): void {
    const [elapsed, completion, steps, planting] = this.kpiValues;
    if (!elapsed || !completion || !steps || !planting) return;

    elapsed.v.textContent = formatDuration(m.elapsedMs);
    elapsed.s.textContent = `共 ${m.total} 条记录`;

    completion.v.textContent = `${m.doneCount} / ${m.tasks.length}`;
    completion.v.style.color = m.doneCount === m.tasks.length && m.tasks.length > 0 ? C.gold : '';
    completion.s.textContent = `完成率 ${(m.completionRate * 100).toFixed(0)}%`;

    steps.v.textContent = `${m.steps}`;
    steps.s.textContent = `无效输入 ${m.errors}（${(m.errorRate * 100).toFixed(1)}%）`;

    // 未播种显示「—」而不是 0，免得读成「0 秒就种完了」
    planting.v.textContent = formatDuration(m.firstPlantMs);
    planting.v.style.color = m.firstPlantMs === null ? '' : C.gold;
    planting.s.textContent = m.firstPlantMs === null ? '尚未播种' : `场景提示 ${m.hints} 次`;
  }

  private renderTasks(m: SessionMetrics): void {
    if (!this.taskBox) return;
    this.taskBox.textContent = '';
    for (const task of m.tasks) {
      const row = el('div', `sjy-task${task.done ? ' done' : ''}`);
      const r1 = el('div', 'r1');
      r1.append(
        el('span', '', task.order),
        el('span', '', task.short),
        el('span', 'st', task.done ? `已完成 · ${formatDuration(task.durationMs)}` : '未完成'),
      );
      const r2 = el('div', 'r2', `条件：${task.conditions.map((c) => `${c.label}${c.done ? ' ✓' : ' ·'}`).join('　')}`);
      const parts = [`操作 ${task.steps} 步`, `无效点击 ${task.mistaps}`];
      if (task.rejects > 0) parts.push(`被拒 ${task.rejects}`);
      const r3 = el('div', 'r3', parts.join(' · '));
      row.append(r1, r2, r3);
      this.taskBox.append(row);
    }
  }

  private renderEvents(m: SessionMetrics): void {
    if (!this.eventBox) return;
    this.eventBox.textContent = '';
    const top = m.counts.slice(0, EVENT_ROWS);
    const max = top.length > 0 ? top[0].count : 1;
    for (const item of top) {
      const row = el('div', 'sjy-ev');
      const bar = el('span', 'bar');
      bar.style.width = `${Math.max(2, (120 * item.count) / Math.max(1, max))}px`;
      row.append(el('span', 'n', item.label), bar, el('span', 'c', `${item.count}`));
      this.eventBox.append(row);
    }
    const c = m.byCategory;
    if (this.catText) {
      this.catText.textContent =
        `${CATEGORY_LABELS.action} ${c.action} · ${CATEGORY_LABELS.state} ${c.state} · ` +
        `${CATEGORY_LABELS.error} ${c.error} · ${CATEGORY_LABELS.meta} ${c.meta}`;
    }
    const happened = m.firsts.filter((f) => f.atMs !== null);
    if (!this.firstsText) return;
    if (happened.length === 0) {
      this.firstsText.textContent = '尚无动作记录';
      return;
    }
    const lines: string[] = [];
    for (let i = 0; i < happened.length; i += 2) {
      lines.push(happened.slice(i, i + 2).map((f) => `${f.label} ${formatDuration(f.atMs)}`).join('　'));
    }
    this.firstsText.textContent = lines.slice(0, 3).join('\n');
  }

  // -------------------------------------------------------------------------
  // 动作
  // -------------------------------------------------------------------------

  private stepParticipant(delta: number): void {
    const n = PARTICIPANTS.length;
    this.participantIndex = (this.participantIndex + delta + n) % n;
    if (this.participantText) this.participantText.textContent = PARTICIPANTS[this.participantIndex];
  }

  private get participant(): string {
    return PARTICIPANTS[this.participantIndex];
  }

  private exportData(kind: 'json' | 'csv'): void {
    const records = [...analytics.all()];
    if (records.length === 0) {
      this.toast('还没有数据可导出');
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const base = `sjy-${this.participant}-${stamp}`;
    const text =
      kind === 'json'
        ? buildExport(records, { participant: this.participant, exportedAt: new Date().toISOString(), appVersion: APP_VERSION }, Date.now())
        : toCsv(records, Date.now());
    const ok = downloadFile(`${base}.${kind}`, text, kind === 'json' ? 'application/json' : 'text/csv');
    this.toast(ok ? `已导出 ${records.length} 条` : '导出被浏览器拦下了');
  }

  private async copyCsv(): Promise<void> {
    const records = [...analytics.all()];
    if (records.length === 0) {
      this.toast('还没有数据可复制');
      return;
    }
    const ok = await copyText(toCsv(records, Date.now()));
    this.toast(ok ? `已复制 ${records.length} 条` : '复制失败，请改用导出');
  }

  /** 清空数据（换被试前）。清完必须重落 session:start，否则新零点无处可寻 */
  private clearAll(): void {
    analytics.clear();
    emitSessionStart(bus, false);
    this.refresh();
    this.toast('已清空，零点已重置');
  }

  private toast(message: string): void {
    if (!this.toastText) return;
    this.toastText.textContent = message;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.toastText) this.toastText.textContent = '';
    }, 2600);
  }
}

// ---------------------------------------------------------------------------
// DOM 小工具
// ---------------------------------------------------------------------------

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, variant: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `sjy-btn${variant ? ` ${variant}` : ''}`;
  b.textContent = label;
  b.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** 触发一次文件下载（Blob + 临时 <a>，file:// 单文件版同样有效） */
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
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** 复制到剪贴板；非安全上下文（file:// / http 局域网）回退 execCommand */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 落到兜底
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

/** 全局单例：与 UIScene / 探针共享同一个面板实例 */
export const domMetricsPanel = new DomMetricsPanel();
