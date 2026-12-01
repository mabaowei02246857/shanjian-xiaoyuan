import type { WeatherType } from './weather';
import type { RegionId } from './worldMap';

/**
 * NPC 日程骨架（v2 改造 N12 NpcSchedule 的数据层）。
 *
 * 日程按「地点 + 时段 + 天气 + 剧情篇章前置」解析；本文件先给每位 NPC 的
 * 候选地点与条件占位字段，具体排班表待内容定稿后回填。条件匹配规则留在
 * systems/npcScheduleSystem.ts，可在 Node 下单测。
 */

/** 一天中的时段占位 */
export type SchedulePeriod = 'morning' | 'noon' | 'evening';

/** 一条日程候选 */
export interface ScheduleSlot {
  /** 所在区域 id（复用现有七区划分） */
  locationId: RegionId;
  /** 时段条件；undefined = 不限时段 */
  period?: SchedulePeriod;
  /** 天气条件；undefined = 不限天气 */
  weather?: WeatherType;
  /** 剧情前置篇章 id；undefined = 不限篇章 */
  act?: string;
}

/**
 * 每位 NPC 的日程候选表。
 *
 * 解析规则（systems/npcScheduleSystem.ts）：**带条件的槽位优先**，全部不满足时
 * 才落到无条件槽位；因此表里的书写顺序不影响结果，只表达「什么时候在哪」。
 */
export const NPC_SCHEDULE: Readonly<Record<string, readonly ScheduleSlot[]>> = {
  // 陈伯：上午在家收拾旧农具，中午在村口晒太阳，傍晚回屋
  N01: [
    { locationId: 'village', period: 'noon' },
    { locationId: 'n1', period: 'morning' },
    { locationId: 'n1', period: 'evening' },
    { locationId: 'n1' },
  ],
  // 阿云：晴天中午在村口摆摊，上午备货、傍晚收摊；雨天一律在家
  N02: [
    { locationId: 'n2', weather: 'rain' },
    { locationId: 'village', period: 'noon' },
    { locationId: 'n2', period: 'morning' },
    { locationId: 'n2', period: 'evening' },
    { locationId: 'village' },
  ],
  // 小满：傍晚跑到你家院子门口玩，其余时间在家
  N03: [
    { locationId: 'yard', period: 'evening' },
    { locationId: 'n3' },
  ],
};

/** 取某 NPC 的日程候选；无登记返回空数组 */
export function scheduleSlotsOf(npcId: string): readonly ScheduleSlot[] {
  return NPC_SCHEDULE[npcId] ?? [];
}
