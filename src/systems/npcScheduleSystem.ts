import type { EventBus } from '../bus';
import { scheduleSlotsOf, type SchedulePeriod, type ScheduleSlot } from '../data/npcSchedule';
import type { WeatherType } from '../data/weather';

/**
 * NPC 日程系统（v2 改造 N12 NpcSchedule）。
 *
 * 日程是日期 / 天气 / 篇章的纯派生结果，不另存持久状态：读档后按当天上下文
 * 重算即可，与天气系统同一口径。本模块只做「给定上下文，NPC 当前在哪」的解析。
 *
 * 匹配规则：**带条件的槽位优先**（时段 / 天气 / 篇章任一登记即需匹配），
 * 全部条件槽位都不满足时才落到无条件槽位；仍无匹配则视为当天不出现。
 */

/** 解析日程所需的世界上下文 */
export interface ScheduleContext {
  day: number;
  weather: WeatherType;
  /** 当前篇章 id（剧情前置条件用） */
  act: string;
  /** 当天进度 0..1（HUD 的时间条同源），用于早/中/晚三分 */
  progress?: number;
}

/** 一天三段：进度前 1/3 为早，随后为中，最后 1/3 为晚 */
export function periodOfProgress(progress: number): SchedulePeriod {
  const p = Math.max(0, Math.min(1, progress));
  if (p < 1 / 3) return 'morning';
  if (p < 2 / 3) return 'noon';
  return 'evening';
}

/** 某槽位在给定上下文下是否成立 */
export function slotMatches(slot: ScheduleSlot, ctx: ScheduleContext): boolean {
  if (slot.period && slot.period !== periodOfProgress(ctx.progress ?? 0.5)) return false;
  if (slot.weather && slot.weather !== ctx.weather) return false;
  if (slot.act && slot.act !== ctx.act) return false;
  return true;
}

/**
 * 解析当前应采用的槽位：先试带条件的，再退回无条件槽位；都不成立返回 null。
 * 表内顺序即「同优先级内的偏好」，不改变匹配语义。
 */
export function resolveSlot(slots: readonly ScheduleSlot[], ctx: ScheduleContext): ScheduleSlot | null {
  const conditional = slots.filter((s) => s.period || s.weather || s.act);
  for (const s of conditional) if (slotMatches(s, ctx)) return s;
  return slots.find((s) => !s.period && !s.weather && !s.act) ?? null;
}

export class NpcScheduleSystem {
  /** bus 预留：日程条件接入后，区域变化时将广播 npc:locationChanged */
  constructor(_bus: EventBus) {}

  /** 指定 NPC 当前所在区域 id；当天不出现返回 null */
  locationOf(npcId: string, ctx: ScheduleContext): string | null {
    return resolveSlot(scheduleSlotsOf(npcId), ctx)?.locationId ?? null;
  }


  /** 某 NPC 的全部日程候选（人物簿 / 调试读取用） */
  slotsOf(npcId: string): readonly ScheduleSlot[] {
    return scheduleSlotsOf(npcId);
  }

  /** 日程为纯派生，不持久化；占位空实现以对齐系统接口 */
  toJSON(): undefined {
    return undefined;
  }

  /** 占位：派生状态无需恢复 */
  load(): void {}

  /** 占位：派生状态无需重置 */
  reset(): void {}
}
