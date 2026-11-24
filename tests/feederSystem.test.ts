import { describe, expect, it } from 'vitest';

import { MATERIAL_IDS, WILD_IDS } from '../src/data/items';
import { collect, makeWorld } from './helpers';

describe('B3 阶段 2 食槽系统', () => {
  it('草料 / 精饲料分别记数，非法喂养物与非正整数被拒绝', () => {
    const { feeder } = makeWorld();

    expect(feeder.add(MATERIAL_IDS.hay, 2).ok).toBe(true);
    expect(feeder.add(MATERIAL_IDS.feed, 1).ok).toBe(true);
    expect(feeder.countOf(MATERIAL_IDS.hay)).toBe(2);
    expect(feeder.countOf(MATERIAL_IDS.feed)).toBe(1);
    expect(feeder.total).toBe(3);

    expect(feeder.add(WILD_IDS.berry, 1).ok).toBe(false);
    expect(feeder.add(MATERIAL_IDS.hay, 0).ok).toBe(false);
    expect(feeder.add(MATERIAL_IDS.hay, -2).ok).toBe(false);
    expect(feeder.total).toBe(3);
  });

  it('取料先草料后精饲料；槽空返回 null', () => {
    const { feeder } = makeWorld();
    feeder.add(MATERIAL_IDS.hay, 1);
    feeder.add(MATERIAL_IDS.feed, 1);

    expect(feeder.nextFeedItem()).toBe(MATERIAL_IDS.hay);
    feeder.take(MATERIAL_IDS.hay);
    expect(feeder.nextFeedItem()).toBe(MATERIAL_IDS.feed);
    feeder.take(MATERIAL_IDS.feed);
    expect(feeder.nextFeedItem()).toBeNull();
  });

  it('take 仅在编号匹配且有存量时减一；错编号 / 不足返回 false', () => {
    const { feeder } = makeWorld();
    feeder.add(MATERIAL_IDS.hay, 1);

    expect(feeder.take(MATERIAL_IDS.feed)).toBe(false);
    expect(feeder.take(WILD_IDS.berry)).toBe(false);
    expect(feeder.countOf(MATERIAL_IDS.hay)).toBe(1);

    expect(feeder.take(MATERIAL_IDS.hay)).toBe(true);
    expect(feeder.take(MATERIAL_IDS.hay)).toBe(false);
  });

  it('入槽 / 取料都广播 feeder:changed，载荷带 hay / feed / total', () => {
    const { feeder, bus } = makeWorld();
    const changed = collect(bus, 'feeder:changed');

    feeder.add(MATERIAL_IDS.hay, 2);
    feeder.take(MATERIAL_IDS.hay);

    expect(changed).toHaveLength(2);
    expect(changed[0]).toMatchObject({ hay: 2, feed: 0, total: 2 });
    expect(changed[1]).toMatchObject({ hay: 1, feed: 0, total: 1 });
  });

  it('序列化 / 读档往返保留两种料量；非法条目回落 0', () => {
    const first = makeWorld();
    first.feeder.add(MATERIAL_IDS.hay, 3);
    first.feeder.add(MATERIAL_IDS.feed, 2);
    const snap = first.feeder.toJSON();

    const second = makeWorld();
    second.feeder.load(snap);
    expect(second.feeder.countOf(MATERIAL_IDS.hay)).toBe(3);
    expect(second.feeder.countOf(MATERIAL_IDS.feed)).toBe(2);
    expect(second.feeder.total).toBe(5);

    const third = makeWorld();
    third.feeder.load({ hay: -1, feed: 'x' } as unknown as { hay?: number; feed?: number });
    expect(third.feeder.total).toBe(0);
  });

  it('料隔夜保留：跨日不清空食槽', () => {
    const { feeder, time } = makeWorld();
    feeder.add(MATERIAL_IDS.hay, 2);
    time.advanceDayManually();
    expect(feeder.total).toBe(2);
  });

  it('reset 清空槽内存量', () => {
    const { feeder } = makeWorld();
    feeder.add(MATERIAL_IDS.feed, 4);
    feeder.reset();
    expect(feeder.total).toBe(0);
    expect(feeder.nextFeedItem()).toBeNull();
  });
});
