import { describe, expect, it } from 'vitest';

import {
  STORY_ACTS,
  STORY_NODES,
  actById,
  actForSeason,
  openingNodeOfAct,
  storyNodeById,
} from '../src/data/story';

describe('剧情节点数据', () => {
  it('归院四个节点，后三幕各两个骨架节点', () => {
    expect(STORY_NODES).toHaveLength(10);
    expect(STORY_NODES.map((n) => n.id)).toEqual([
      'n1-letter',
      'n2-yard',
      'n3-first-sow',
      'n4-chenbo',
      'n5-waterwheel',
      'n6-neighbor-hand',
      'n7-familiar',
      'n8-autumn-prep',
      'n9-feast-invite',
      'n10-harvest-feast',
    ]);
    const byAct = (act: string) => STORY_NODES.filter((n) => n.act === act);
    expect(byAct('act-1')).toHaveLength(4);
    expect(byAct('act-2')).toHaveLength(2);
    expect(byAct('act-3')).toHaveLength(2);
    expect(byAct('act-4')).toHaveLength(2);
  });

  it('每个节点都归属合法篇章、有标题与正文', () => {
    for (const node of STORY_NODES) {
      expect(actById(node.act)).toBeDefined();
      expect(node.title.length).toBeGreaterThan(0);
      expect(node.text.length).toBeGreaterThan(0);
    }
  });

  it('节点 id 唯一，且按 id 能查回同一条', () => {
    const ids = STORY_NODES.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(storyNodeById(id)?.id).toBe(id);
    expect(storyNodeById('nope')).toBeUndefined();
  });

  it('四幕都覆盖芒种到秋分（方案 8.2）', () => {
    const seasons = STORY_ACTS.flatMap((a) => a.seasons);
    expect(seasons).toContain('mangzhong');
    expect(seasons).toContain('qiufen');
    expect(STORY_ACTS).toHaveLength(4);
  });

  it('按节气解析所属篇章，未登记节气回退首幕', () => {
    expect(actForSeason('mangzhong')).toBe('act-1');
    expect(actForSeason('xiazhi')).toBe('act-1');
    expect(actForSeason('xiaoshu')).toBe('act-2');
    expect(actForSeason('dashu')).toBe('act-2');
    expect(actForSeason('liqiu')).toBe('act-3');
    expect(actForSeason('chushu')).toBe('act-3');
    expect(actForSeason('bailu')).toBe('act-4');
    expect(actForSeason('qiufen')).toBe('act-4');
  });

  it('每幕开场节点是该幕在表内的第一个节点', () => {
    for (const act of STORY_ACTS) {
      const first = STORY_NODES.find((n) => n.act === act.id);
      expect(openingNodeOfAct(act.id)?.id).toBe(first?.id);
    }
    expect(openingNodeOfAct('nope')).toBeUndefined();
  });
});
