import { describe, expect, it } from 'vitest';

import { STORY_ACTS, STORY_NODES, actById, storyNodeById } from '../src/data/story';

describe('第一章剧情节点数据', () => {
  it('归院有四个节点（旧信 / 荒院 / 首次农事 / 陈伯登场）', () => {
    expect(STORY_NODES).toHaveLength(4);
    expect(STORY_NODES.map((n) => n.id)).toEqual(['n1-letter', 'n2-yard', 'n3-first-sow', 'n4-chenbo']);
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
});
