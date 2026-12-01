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

/** 按节气解析当前应属篇章；节气未登记到任何一幕时回退首幕 */
export function actForSeason(seasonId: SeasonId): string {
  return STORY_ACTS.find((a) => a.seasons.includes(seasonId))?.id ?? FIRST_ACT_ID;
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

/**
 * 四幕节点骨架（完备化⑤）。第一幕「归院」四个节点由开局 / 首次农事 / 首次交谈触发；
 * 后三幕各补「开场过渡 + 收束」两个骨架节点，台词为旁白或邻里一句，不做对话分支。
 */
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
  {
    id: 'n5-waterwheel',
    act: 'act-2',
    title: '水车通水',
    text: '水车修好了，溪水顺着渠沟淌进田里，终于不用一趟趟挑水了。',
  },
  {
    id: 'n6-neighbor-hand',
    act: 'act-2',
    title: '邻里搭手',
    text: '陈伯路过渠边搭了把手：水道通了，这一茬庄稼就有指望了。',
  },
  {
    id: 'n7-familiar',
    act: 'act-3',
    title: '日渐熟络',
    text: '院子里进进出出都是熟人，送把菜、聊几句，日子慢慢热闹起来。',
  },
  {
    id: 'n8-autumn-prep',
    act: 'act-3',
    title: '筹备秋收',
    text: '秋风吹黄了田埂，晒场上空出地方，等着把一年的收成摊开。',
  },
  {
    id: 'n9-feast-invite',
    act: 'act-4',
    title: '丰宴相邀',
    text: '邻里约好秋分摆一桌丰收宴，各家端出自家最好的收成。',
  },
  {
    id: 'n10-harvest-feast',
    act: 'act-4',
    title: '丰收落定',
    text: '杯盏碰在一起，这一年的辛苦都落了地。小院的日子，才算真正扎下根来。',
  },
];

/** 按 id 查剧情节点 */
export function storyNodeById(id: string): StoryNodeDef | undefined {
  return STORY_NODES.find((n) => n.id === id);
}

/** 取某篇章的开场节点（篇章切换时播出过渡台词用）；无登记返回 undefined */
export function openingNodeOfAct(actId: string): StoryNodeDef | undefined {
  return STORY_NODES.find((n) => n.act === actId);
}

