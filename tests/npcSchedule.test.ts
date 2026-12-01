import { describe, expect, it } from 'vitest';

import { NPC_SCHEDULE, type ScheduleSlot } from '../src/data/npcSchedule';
import type { EventBus } from '../src/bus';
import { NpcScheduleSystem, periodOfProgress, resolveSlot, slotMatches } from '../src/systems/npcScheduleSystem';

const bus = { on: () => () => {}, emit: () => {} } as unknown as EventBus;
const sys = new NpcScheduleSystem(bus);

const ctx = (over: Partial<{ weather: 'sunny' | 'rain' | 'cloudy'; progress: number; act: string }> = {}) => ({
  day: 3,
  weather: over.weather ?? ('sunny' as const),
  act: over.act ?? 'act-1',
  progress: over.progress ?? 0.5,
});

describe('NPC 日程：时段三分', () => {
  it('前 1/3 为早、中段为午、后 1/3 为晚', () => {
    expect(periodOfProgress(0)).toBe('morning');
    expect(periodOfProgress(0.32)).toBe('morning');
    expect(periodOfProgress(1 / 3)).toBe('noon');
    expect(periodOfProgress(0.6)).toBe('noon');
    expect(periodOfProgress(2 / 3)).toBe('evening');
    expect(periodOfProgress(1)).toBe('evening');
  });

  it('越界进度按 0..1 夹取，不抛错', () => {
    expect(periodOfProgress(-1)).toBe('morning');
    expect(periodOfProgress(2)).toBe('evening');
  });
});

describe('NPC 日程：地点随条件变化', () => {
  it('陈伯中午在村口，早晚在家', () => {
    expect(sys.locationOf('N01', ctx({ progress: 0.2 }))).toBe('n1');
    expect(sys.locationOf('N01', ctx({ progress: 0.5 }))).toBe('village');
    expect(sys.locationOf('N01', ctx({ progress: 0.9 }))).toBe('n1');
  });

  it('阿云雨天收摊回家，晴天在村口', () => {
    expect(sys.locationOf('N02', ctx({ weather: 'rain' }))).toBe('n2');
    expect(sys.locationOf('N02', ctx({ weather: 'sunny' }))).toBe('village');
    expect(sys.locationOf('N02', ctx({ weather: 'cloudy' }))).toBe('village');
  });

  it('小满傍晚跑到院子门口，其余时间在家', () => {
    expect(sys.locationOf('N03', ctx({ progress: 0.85 }))).toBe('yard');
    expect(sys.locationOf('N03', ctx({ progress: 0.5 }))).toBe('n3');
  });

  it('阿云上午备货、傍晚收摊都在家，只有中午在外摆摊', () => {
    expect(sys.locationOf('N02', ctx({ progress: 0.1 }))).toBe('n2');
    expect(sys.locationOf('N02', ctx({ progress: 0.9 }))).toBe('n2');
    expect(sys.locationOf('N02', ctx({ progress: 0.5 }))).toBe('village');
  });

  it('小满上午与中午都在家，仅傍晚外出', () => {
    expect(sys.locationOf('N03', ctx({ progress: 0.1 }))).toBe('n3');
    expect(sys.locationOf('N03', ctx({ progress: 0.5 }))).toBe('n3');
  });

  it('未登记的 NPC 返回 null', () => {
    expect(sys.locationOf('N99', ctx())).toBeNull();
  });
});

describe('NPC 日程：匹配语义', () => {
  it('带条件的槽位优先于无条件槽位（与书写顺序无关）', () => {
    const slots: ScheduleSlot[] = [{ locationId: 'n1' }, { locationId: 'village', period: 'noon' }];
    expect(resolveSlot(slots, ctx({ progress: 0.5 })!)?.locationId).toBe('village');
    expect(resolveSlot(slots, ctx({ progress: 0.1 })!)?.locationId).toBe('n1');
  });

  it('条件都不满足且没有无条件槽位时返回 null', () => {
    const slots: ScheduleSlot[] = [{ locationId: 'river', weather: 'rain' }];
    expect(resolveSlot(slots, ctx({ weather: 'sunny' })!)).toBeNull();
  });

  it('篇章条件参与匹配', () => {
    const slot: ScheduleSlot = { locationId: 'river', act: 'act-2' };
    expect(slotMatches(slot, ctx({ act: 'act-1' }))).toBe(false);
    expect(slotMatches(slot, ctx({ act: 'act-2' }))).toBe(true);
  });

  it('三人都有排班，且都以无条件槽位兜底', () => {
    for (const id of ['N01', 'N02', 'N03']) {
      const slots = NPC_SCHEDULE[id];
      expect(slots.length).toBeGreaterThanOrEqual(2);
      expect(slots.some((s) => !s.period && !s.weather && !s.act)).toBe(true);
    }
  });

  it('同一上下文重复解析结果一致（纯派生，不累积状态）', () => {
    const c = ctx({ progress: 0.5, weather: 'rain' });
    expect(sys.locationOf('N02', c)).toBe(sys.locationOf('N02', c));
  });
});
