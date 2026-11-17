import type { SeasonId } from '../types/game';

/**
 * 剧情篇章骨架（v2 改造 N12 StoryState 的数据层）。
 *
 * 本文件只定义篇章结构与占位文案；四幕一页纸剧情、节点与一次性事件的具体
 * 台词 / 触发条件属于待设计冻结项，定稿后回填本表即可，系统层无需改动。
 */

/** 一篇剧情篇章 */
export interface StoryActDef {
  id: string;
  /** 篇章名（界面展示） */
  name: string;
  /** 覆盖的节气（占位；后续按剧情节奏调整） */
  seasons: SeasonId[];
  /** 一句话概述（占位文案） */
  summary: string;
}

/**
 * 四幕篇章骨架。
 * 对应方案 v2 的四幕结构：归院 → 通水 → 晒秋 → 丰宴。
 */
export const STORY_ACTS: readonly StoryActDef[] = [
  { id: 'act-1', name: '归院', seasons: ['mangzhong', 'xiazhi'], summary: '回到山间小院，安顿下来' },
  { id: 'act-2', name: '通水', seasons: ['xiaoshu', 'dashu'], summary: '修好水车，理顺农事' },
  { id: 'act-3', name: '晒秋', seasons: ['liqiu', 'chushu'], summary: '与邻里熟络，筹备秋收' },
  { id: 'act-4', name: '丰宴', seasons: ['bailu', 'qiufen'], summary: '秋分丰收宴，一年收成落定' },
];

/** 开局所在篇章 */
export const FIRST_ACT_ID: string = STORY_ACTS[0].id;

/** 按 id 查篇章；查不到返回 undefined（系统层据此拒绝非法篇章编号） */
export function actById(id: string): StoryActDef | undefined {
  return STORY_ACTS.find((a) => a.id === id);
}

/**
 * 一个剧情节点：一次性、有文案、有触发时机。
 *
 * 触发时机由场景层决定（开局 / 首次播种 / 首次与某人交谈……），
 * 节点本身只描述「说什么」，是否已触发由 StoryState 持久化。
 */
export interface StoryNodeDef {
  id: string;
  act: string;
  /** 节点名（内部定位与调试用） */
  title: string;
  /** 触发时展示的一句正文 */
  text: string;
}

/** 第一幕「归院」的四个节点（方案 8.2：旧信、荒院、首次农事、陈伯登场） */
export const STORY_NODES: readonly StoryNodeDef[] = [
  {
    id: 'n1-letter',
    act: 'act-1',
    title: '旧信',
    text: '信里只写了一句：院里那口水车，还等着人回来修。',
  },
  {
    id: 'n2-yard',
    act: 'act-1',
    title: '荒院',
    text: '院子荒了，草叶比人高。先把眼前这块地翻出来。',
  },
  {
    id: 'n3-first-sow',
    act: 'act-1',
    title: '首次农事',
    text: '种下去的东西，总会发芽的。',
  },
  {
    id: 'n4-chenbo',
    act: 'act-1',
    title: '陈伯登场',
    text: '陈伯：你回来了。水车还立在河边，等你有空去看看。',
  },
];

/** 按 id 查剧情节点 */
export function storyNodeById(id: string): StoryNodeDef | undefined {
  return STORY_NODES.find((n) => n.id === id);
}

