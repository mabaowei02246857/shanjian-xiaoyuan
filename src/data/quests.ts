import { WILD_IDS, produceId } from './items';

/**
 * 村民委托（A5）—— 告示板上的限时小任务。
 *
 * 借鉴星露谷告示板 / 村民需求：某位邻居点名要一份（或几份）东西，
 * 玩家凑齐后交差，拿到一笔报酬与一点好感。与送礼的区别：送礼是日常示好，
 * 委托是「对方明确开口要的货」，报酬以钱为主、好感为辅。
 *
 * 生成口径：**确定性可复现**。不使用随机数 —— 第几天就取模板列表里的第几条
 * （按天数取模轮换），同一天读档 / 重开刷出的委托完全一致，便于单测与复现。
 *
 * 本文件只描述「有哪些委托、各自要什么、给多少」，结算逻辑在 systems/questSystem.ts
 * 与 session.ts 编排层。
 */

export interface QuestTemplate {
  /** 委托稳定编号 */
  id: string;
  /** 委托发布的邻居 */
  npcId: string;
  /** 需要交付的物品编号（基础条目，品质派生条目不抵） */
  itemId: string;
  /** 需要份数 */
  qty: number;
  /** 交付后给付的文钱（牌价之上加一点跑腿溢价） */
  rewardMoney: number;
  /** 交付后增加的好感点数 */
  rewardRelation: number;
  /** 告示板上展示的一句话 */
  brief: string;
}

/**
 * 委托模板表。报酬取「牌价 + 小额跑腿溢价」，好感 3（小满作为情感型 +4）；
 * 每日只刷一条，避免委托收益压过种地的相对收益。
 */
export const QUEST_TEMPLATES: readonly QuestTemplate[] = [
  {
    id: 'q-corn',
    npcId: 'N01',
    itemId: produceId('C04'),
    qty: 1,
    rewardMoney: 36,
    rewardRelation: 3,
    brief: '陈伯想留一棒玉米做种，能不能给他带一棒来？',
  },
  {
    id: 'q-soy',
    npcId: 'N02',
    itemId: produceId('C03'),
    qty: 1,
    rewardMoney: 24,
    rewardRelation: 3,
    brief: '阿云收一批黄豆上货，有货就送来吧。',
  },
  {
    id: 'q-berry',
    npcId: 'N03',
    itemId: WILD_IDS.berry,
    qty: 1,
    rewardMoney: 16,
    rewardRelation: 4,
    brief: '小满想吃酸甜的山果，摘一颗给她好不好？',
  },
  {
    id: 'q-pumpkin',
    npcId: 'N01',
    itemId: produceId('C07'),
    qty: 1,
    rewardMoney: 45,
    rewardRelation: 3,
    brief: '陈伯惦记着一块好南瓜，熟了给他留一个。',
  },
  {
    id: 'q-chili',
    npcId: 'N02',
    itemId: produceId('C06'),
    qty: 1,
    rewardMoney: 30,
    rewardRelation: 3,
    brief: '阿云要些辣椒配菜，有就送来。',
  },
  {
    id: 'q-mushroom',
    npcId: 'N03',
    itemId: WILD_IDS.mushroom,
    qty: 1,
    rewardMoney: 18,
    rewardRelation: 4,
    brief: '小满想看看林子里的蘑菇，拾一朵给她吧。',
  },
];

/**
 * 第 day 天刷出哪条委托。确定性轮换：同一天恒定，读档 / 重开结果一致。
 * day 从 1 起数；非法日期回退第一条，不让脏日期把生成打穿。
 */
export function questForDay(day: number): QuestTemplate {
  const n = QUEST_TEMPLATES.length;
  const idx = Number.isInteger(day) && day > 0 ? (day - 1) % n : 0;
  return QUEST_TEMPLATES[idx];
}

/** 按编号取模板 */
export function questById(id: string): QuestTemplate | undefined {
  return QUEST_TEMPLATES.find((q) => q.id === id);
}
