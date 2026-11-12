import type { EventBus } from '../bus';
import { questById, questForDay, type QuestTemplate } from '../data/quests';
import type { TimeSystem } from './timeSystem';

/**
 * 村民委托 / 告示板（A5）。
 *
 * 每日确定性刷出一条委托：某位邻居点名要一份东西，玩家凑齐交差后拿文钱与好感。
 * 委托只在**当天有效**，换日未交则过期，板上换成下一条（按天数取模轮换，不抽随机）。
 *
 * 职责划分：本系统只持有「今天是哪条委托、交了没有」的状态与确定性生成；
 * 扣背包、给钱、加好感等跨系统结算编排在 session.ts 的 `fulfillQuest`，
 * 与送礼 / 出货箱同口径。本模块不依赖 Phaser，可在 Node 下单测。
 */

/** 一条委托的运行时状态（模板 + 是否已交差） */
export interface QuestState {
  template: QuestTemplate;
  day: number;
  /** 今日是否已交差；交过之后当日不再重复领奖 */
  done: boolean;
}

export class QuestSystem {
  private current: QuestState | null = null;

  constructor(private readonly bus: EventBus, private readonly time: TimeSystem) {
    this.postForDay(time.currentDay, { announce: false });

    // 跨日即把上一条未完成委托判过期、刷出当日新委托。订阅 time:changed，
    // 与设施每日重置、出货箱隔夜结算同一订阅口，覆盖自动计时与手动「下一天」。
    bus.on('time:changed', (p) => {
      if (p.day !== this.current?.day) this.postForDay(p.day);
    });
  }

  /** 当前委托（无论是否已交差）；无委托时为 null */
  currentQuest(): QuestState | null {
    return this.current;
  }

  /** 尚未交差、可交付的委托；已交差或无委托返回 null */
  active(): QuestState | null {
    return this.current && !this.current.done ? this.current : null;
  }

  /** 把当前委托标记为已交差（结算编排成功后调用） */
  markFulfilled(): void {
    if (this.current) this.current.done = true;
  }

  /**
   * 为指定日期挂出委托。跨日时先把上一条未完成的判过期再刷新；
   * 同一天内重复调用不改变状态。
   */
  private postForDay(day: number, opts: { announce?: boolean } = {}): void {
    const announce = opts.announce ?? true;

    if (this.current && this.current.day === day) return;

    if (this.current && !this.current.done) {
      const prev = this.current;
      this.bus.emit('quest:expired', {
        questId: prev.template.id,
        npcId: prev.template.npcId,
        itemId: prev.template.itemId,
        qty: prev.template.qty,
        day: prev.day,
      });
    }

    const template = questForDay(day);
    this.current = { template, day, done: false };
    if (announce) {
      this.bus.emit('quest:posted', {
        questId: template.id,
        npcId: template.npcId,
        itemId: template.itemId,
        qty: template.qty,
        day,
        brief: template.brief,
        rewardMoney: template.rewardMoney,
        rewardRelation: template.rewardRelation,
      });
    }
  }

  /** 序列化当前委托（含完成标记）；无委托时不存字段 */
  toJSON(): { templateId: string; day: number; done: boolean } | null {
    if (!this.current) return null;
    return { templateId: this.current.template.id, day: this.current.day, done: this.current.done };
  }

  /**
   * 读档：模板编号 / 日期 / 完成标记逐项容错。存档日期与当天不一致时，
   * 视为已过期，按当天重新挂出委托，避免把昨天的任务带进今天。
   */
  load(data: { templateId?: string; day?: number; done?: boolean } | undefined, today = this.time.currentDay): void {
    this.current = null;
    if (data && typeof data.day === 'number' && data.day === today) {
      const template = questById(String(data.templateId));
      if (template) {
        this.current = { template, day: today, done: data.done === true };
        return;
      }
    }
    this.postForDay(today, { announce: false });
  }

  /** 清档重开：按当天重新挂出第一条委托 */
  reset(day = this.time.currentDay): void {
    this.current = null;
    this.postForDay(day, { announce: false });
  }
}
