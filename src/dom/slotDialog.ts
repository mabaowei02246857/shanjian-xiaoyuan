import { bus } from '../context';
import { UI_FONT_FAMILY, uiCss } from '../data/uiTokens';

/**
 * 时空创建 / 重命名 —— 通用 DOM 模态弹窗（2026-12-01，#312）。
 *
 * ## 为什么从 Phaser 场景键盘改成 DOM 输入框
 *
 * 此前新建局 / 二周目的名字靠 Phaser 场景键盘捕获：界面上没有真实输入框、没有光标，
 * 真机点击按钮后若焦点不在画布，键盘敲不进去，体感像「点了没反应、直接进局」；
 * 且二周目与全新开局是两个并列按钮，继承规则只压在一行小字里，玩家看不清会带走 /
 * 留下什么。本弹窗把二者合并：
 *
 * - 一个真实 HTML `<input>`（可点击聚焦、有光标、可删改）；
 * - 「二周目继承」作为弹窗内的一个可选项，勾选后在窗内列清带走 / 不带走的清单；
 * - 重命名复用同一个弹窗（只保留名字输入）。
 *
 * ## 分层口径（与 domMetricsPanel 同一套 DOM 试点约束）
 *
 * 弹窗**不持有任何游戏状态**：只收集名字与「是否二周目」，点确认后通过 `onConfirm`
 * 回调交回场景层，由场景层调会话层 `createNewSlot / createNewGamePlusSlot /
 * renameSlotById`；校验（空名 / 超长 / 槽满 / 改名成败）仍以后端口径为准，失败原因
 * 原样回显到弹窗内联错误区，不关弹窗。样式为运行时注入的 `<style>` 字符串，随 JS
 * 内联进 standalone 单文件离线版。
 */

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

/** 与会话层一致的名字上限 */
export const SLOT_NAME_MAX_LEN = 12;

/** 二周目「将带走」清单（口径同 session.ts createNewGamePlusSlot） */
const PLUS_KEEP = [
  '一半金钱（向下取整）',
  '背包里的全部种子',
  '已造的工具升级：大水壶 / 宽刃锄头 / 宽刃镰刀 / 锋利斧头',
];

/** 二周目「不带走」清单（其余全部回到新局初始态） */
const PLUS_DROP = [
  '地块与作物、动物、设施当日次数与再生状态',
  '图鉴成就、技能经验、剧情 / NPC 记忆、鱼图鉴',
  '宴席状态、好感关系、出货箱暂存、委托、食槽存量',
  '水车旗帜、背包扩容格数、非种子存货、角色位置',
];

const CSS = `
.sjy-slot-mask{position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.6);
  display:flex;align-items:center;justify-content:center;font-family:${UI_FONT_FAMILY.sans};}
.sjy-slot-panel{width:380px;max-width:92vw;max-height:92vh;overflow:auto;
  background:${C.paper};color:${C.ink};border:1px solid ${C.wood};
  box-shadow:0 12px 40px rgba(0,0,0,.45);padding:18px 20px 16px;box-sizing:border-box;}
.sjy-slot-title{font-size:18px;font-weight:700;font-family:${UI_FONT_FAMILY.serif};}
.sjy-slot-sub{font-size:12px;opacity:.72;margin-top:2px;}
.sjy-slot-field{margin-top:14px;}
.sjy-slot-label{display:block;font-size:13px;margin-bottom:6px;opacity:.85;}
.sjy-slot-input{width:100%;box-sizing:border-box;min-height:40px;padding:8px 12px;font:inherit;
  font-size:15px;color:${C.ink};background:${C.paper};border:1px solid ${C.wood};border-radius:6px;}
.sjy-slot-input:focus-visible{outline:2px solid ${C.gold};outline-offset:1px;border-color:${C.gold};}
.sjy-slot-plus{margin-top:14px;display:flex;align-items:flex-start;gap:10px;
  border:1px solid ${C.wood};border-radius:6px;padding:10px 12px;background:rgba(255,255,255,.25);}
.sjy-slot-plus input[type=checkbox]{width:18px;height:18px;margin-top:2px;accent-color:${C.bamboo};}
.sjy-slot-plus.is-disabled{opacity:.55;}
.sjy-slot-plus-main{flex:1;}
.sjy-slot-plus-name{font-size:14px;font-weight:700;color:${C.gold};}
.sjy-slot-plus-note{font-size:11px;opacity:.75;margin-top:2px;line-height:1.5;}
.sjy-slot-list{margin-top:10px;display:grid;gap:8px;}
.sjy-slot-list h4{margin:0 0 4px;font-size:12px;font-weight:700;}
.sjy-slot-list.keep h4{color:${C.bamboo};}
.sjy-slot-list.drop h4{color:${C.cinnabar};}
.sjy-slot-list ul{margin:0;padding-left:16px;font-size:12px;line-height:1.6;opacity:.85;}
.sjy-slot-error{min-height:18px;margin-top:10px;font-size:12px;color:${C.cinnabar};}
.sjy-slot-btns{display:flex;gap:10px;justify-content:flex-end;margin-top:16px;}
.sjy-slot-btn{font-family:${UI_FONT_FAMILY.sans};font-size:14px;cursor:pointer;
  min-height:40px;padding:8px 18px;border:1px solid ${C.wood};border-radius:6px;}
.sjy-slot-btn.primary{background:${C.bamboo};color:${C.paper};}
.sjy-slot-btn.primary:hover{filter:brightness(1.08);}
.sjy-slot-btn.ghost{background:transparent;color:${C.ink};}
.sjy-slot-btn:disabled{opacity:.5;cursor:not-allowed;}
`;

let styleInjected = false;
function injectStyle(): void {
  if (styleInjected) return;
  const el = document.createElement('style');
  el.id = 'sjy-slot-dialog-style';
  el.textContent = CSS;
  document.head.appendChild(el);
  styleInjected = true;
}

/** 会话层 / 场景层提交回调的返回口径：ok=false 时带 reason 内联回显 */
export interface SlotSubmitResult {
  ok: boolean;
  reason?: string;
}

export interface CreateDialogOptions {
  /** 是否允许二周目继承（无母局存档时为 false，开关置灰） */
  canPlus: boolean;
  /** 二周目不可用时的补充说明 */
  plusDisabledHint?: string;
  /** 确认提交：name 已 trim；plus 为是否勾选二周目 */
  onConfirm: (name: string, plus: boolean) => SlotSubmitResult;
  /** 弹窗被取消（Esc / 遮罩 / 取消按钮） */
  onClose?: () => void;
}

export interface RenameDialogOptions {
  currentName: string;
  onConfirm: (name: string) => SlotSubmitResult;
  onClose?: () => void;
}

type DialogMode = 'create' | 'rename';

class DomSlotDialog {
  private mask: HTMLDivElement | null = null;
  private input: HTMLInputElement | null = null;
  private plusCheck: HTMLInputElement | null = null;
  private plusList: HTMLElement | null = null;
  private errorText: HTMLElement | null = null;
  private confirmBtn: HTMLButtonElement | null = null;
  private mode: DialogMode = 'create';
  private createOpts: CreateDialogOptions | null = null;
  private renameOpts: RenameDialogOptions | null = null;
  private submitted = false;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.close();
    }
  };

  isOpen(): boolean {
    return this.mask !== null;
  }

  openCreate(opts: CreateDialogOptions): void {
    this.mode = 'create';
    this.createOpts = opts;
    this.renameOpts = null;
    this.build();
  }

  openRename(opts: RenameDialogOptions): void {
    this.mode = 'rename';
    this.renameOpts = opts;
    this.createOpts = null;
    this.build();
  }

  close(): void {
    if (!this.mask) return;
    const onClose = this.mode === 'create' ? this.createOpts?.onClose : this.renameOpts?.onClose;
    this.mask.remove();
    this.mask = null;
    this.input = null;
    this.plusCheck = null;
    this.plusList = null;
    this.errorText = null;
    this.confirmBtn = null;
    this.createOpts = null;
    this.renameOpts = null;
    document.removeEventListener('keydown', this.onKey);
    // 恢复所属场景的 Phaser 输入派发
    bus.emit('slot-dialog:closed', {});
    // 仅「取消」才回调 onClose；提交成功后关闭不再视为取消
    if (!this.submitted) onClose?.();
    this.submitted = false;
  }

  /** 探针 / e2e 读取：弹窗当前可见文本（断言「真的画出来了」） */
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

  /** 探针 / e2e：当前输入框值 */
  inputValue(): string {
    return this.input?.value ?? '';
  }

  /** 探针 / e2e：二周目勾选态（仅 create 模式） */
  plusChecked(): boolean {
    return this.plusCheck?.checked ?? false;
  }

  // -------------------------------------------------------------------------
  // 骨架
  // -------------------------------------------------------------------------

  private build(): void {
    injectStyle();
    this.submitted = false;

    const mask = document.createElement('div');
    mask.className = 'sjy-slot-mask';
    mask.addEventListener('pointerdown', (e) => {
      if (e.target === mask) this.close();
    });

    const panel = document.createElement('div');
    panel.className = 'sjy-slot-panel';
    mask.appendChild(panel);

    const isCreate = this.mode === 'create';
    const title = document.createElement('div');
    title.className = 'sjy-slot-title';
    title.textContent = isCreate ? '创建新时空' : '重命名时空';
    const sub = document.createElement('div');
    sub.className = 'sjy-slot-sub';
    sub.textContent = isCreate ? '起个名字，选择是否带上二周目遗产' : '改一个好记的名字，不影响进度';
    panel.append(title, sub);

    // 名字输入
    const field = document.createElement('div');
    field.className = 'sjy-slot-field';
    const label = document.createElement('label');
    label.className = 'sjy-slot-label';
    label.textContent = '时空名字';
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.className = 'sjy-slot-input';
    this.input.maxLength = SLOT_NAME_MAX_LEN;
    this.input.placeholder = `最多 ${SLOT_NAME_MAX_LEN} 个字`;
    if (!isCreate && this.renameOpts) this.input.value = this.renameOpts.currentName;
    field.append(label, this.input);
    panel.append(field);

    if (isCreate) this.buildPlusOption(panel);

    this.errorText = document.createElement('div');
    this.errorText.className = 'sjy-slot-error';
    panel.append(this.errorText);

    // 按钮行
    const btns = document.createElement('div');
    btns.className = 'sjy-slot-btns';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'sjy-slot-btn ghost';
    cancel.textContent = '取消';
    cancel.addEventListener('pointerdown', (e) => e.stopPropagation());
    cancel.addEventListener('click', () => this.close());
    this.confirmBtn = document.createElement('button');
    this.confirmBtn.type = 'button';
    this.confirmBtn.className = 'sjy-slot-btn primary';
    this.confirmBtn.textContent = isCreate ? '创建' : '保存';
    this.confirmBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.confirmBtn.addEventListener('click', () => this.submit());
    btns.append(cancel, this.confirmBtn);
    panel.append(btns);

    document.body.appendChild(mask);
    this.mask = mask;
    document.addEventListener('keydown', this.onKey);
    // 通知所属场景冻结自己的 Phaser 输入派发，避免画布之上的点击被下层遮罩/槽行误命中
    bus.emit('slot-dialog:opened', {});

    // 聚焦输入框并选中已有名字（改名时便于直接覆盖）
    window.setTimeout(() => {
      this.input?.focus();
      if (!isCreate) this.input?.select();
    }, 30);
  }

  /** 二周目继承可选项（仅 create 模式） */
  private buildPlusOption(panel: HTMLElement): void {
    const canPlus = this.createOpts?.canPlus ?? false;
    const box = document.createElement('div');
    box.className = `sjy-slot-plus${canPlus ? '' : ' is-disabled'}`;

    this.plusCheck = document.createElement('input');
    this.plusCheck.type = 'checkbox';
    this.plusCheck.disabled = !canPlus;
    this.plusCheck.addEventListener('change', () => this.refreshPlusList());

    const main = document.createElement('div');
    main.className = 'sjy-slot-plus-main';
    const name = document.createElement('div');
    name.className = 'sjy-slot-plus-name';
    name.textContent = '🏅 二周目继承';
    const note = document.createElement('div');
    note.className = 'sjy-slot-plus-note';
    note.textContent = canPlus
      ? '以当前进度为母局，带一部分遗产开新时空；母局原样保留。'
      : (this.createOpts?.plusDisabledHint ?? '需要先有一个存档作为母局，才能开启二周目。');
    main.append(name, note);
    box.append(this.plusCheck, main);
    panel.append(box);

    this.plusList = document.createElement('div');
    this.plusList.className = 'sjy-slot-list';
    this.plusList.style.display = 'none';
    panel.append(this.plusList);
    this.refreshPlusList();
  }

  /** 勾选二周目时渲染带走 / 不带走清单；取消勾选收起 */
  private refreshPlusList(): void {
    if (!this.plusCheck || !this.plusList) return;
    const on = this.plusCheck.checked;
    this.plusList.style.display = on ? '' : 'none';
    if (!on) return;
    this.plusList.textContent = '';

    const keep = document.createElement('div');
    keep.className = 'keep';
    keep.append(listTitle('将带走'), listItems(PLUS_KEEP));
    const drop = document.createElement('div');
    drop.className = 'drop';
    drop.append(listTitle('不带走（回到新局初始态）'), listItems(PLUS_DROP));
    this.plusList.append(keep, drop);
  }

  // -------------------------------------------------------------------------
  // 提交
  // -------------------------------------------------------------------------

  private submit(): void {
    const name = (this.input?.value ?? '').trim();
    if (!name) {
      this.showError('给这个时空起个名字吧');
      return;
    }
    if (name.length > SLOT_NAME_MAX_LEN) {
      this.showError(`名字最多 ${SLOT_NAME_MAX_LEN} 个字`);
      return;
    }

    let result: SlotSubmitResult;
    if (this.mode === 'create') {
      const plus = this.plusCheck?.checked ?? false;
      result = this.createOpts?.onConfirm(name, plus) ?? { ok: false, reason: '未接入创建回调' };
    } else {
      result = this.renameOpts?.onConfirm(name) ?? { ok: false, reason: '未接入改名回调' };
    }

    if (result.ok) {
      this.submitted = true;
      this.close();
    } else {
      this.showError(result.reason ?? '操作未能完成');
    }
  }

  private showError(message: string): void {
    if (this.errorText) this.errorText.textContent = message;
  }
}

function listTitle(text: string): HTMLElement {
  const h = document.createElement('h4');
  h.textContent = text;
  return h;
}

function listItems(items: string[]): HTMLElement {
  const ul = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    ul.append(li);
  }
  return ul;
}

/** 全局单例：与 TitleScene / UIScene / 探针共享同一个弹窗实例 */
export const domSlotDialog = new DomSlotDialog();
