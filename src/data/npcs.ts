import type { SeasonId } from '../types/game';

/**
 * 角色配置表。
 *
 * 数据来源：立项文档《角色系统》与《游戏设定》第四章「剧情设定」。
 * 关键设计约束来自《游戏设定》：**用关系阶段制替代好感点数制**。
 * 也就是说，点数只是内部实现，对外呈现的始终是「阶段」这一离散概念 ——
 * 玩家看到的是「陈伯开始愿意多聊两句了」，而不是「好感 +5 / 20」。
 * 因此本表的每一级都带一段解锁对话与一项解锁功能，而不是一句数值描述。
 */

/** 三位非玩家角色的定位。三种定位互不重叠（流程表 4.1 的完成标准） */
export type NpcRole = '功能型' | '经济型' | '情感型';

/** 关系阶段的一级 */
export interface RelationStageConfig {
  /** 阶段序号，0 起 */
  level: number;
  /** 阶段名。玩家可见的永远是这一层，不是点数 */
  name: string;
  /** 该阶段解锁的对话与功能 */
  unlock: string;
}

export interface NpcConfig {
  id: string;
  name: string;
  role: NpcRole;
  /** 一句话定位 */
  summary: string;
  /** 常驻节气（用于「世界状态回声」，见《游戏设定》） */
  activeSeason: SeasonId;
  /** 六个阶段：0 级到 5 级 */
  stages: readonly RelationStageConfig[];
}

/** 六个阶段的公共框架，各角色只在「解锁内容」上不同 */
const LEVEL_NAMES = ['陌生', '点头之交', '熟识', '朋友', '挚友', '知己'] as const;

/** 升到第 n 级所需的累计互动点数（内部实现，不对外暴露） */
export const RELATION_THRESHOLDS: readonly number[] = [0, 20, 45, 75, 110, 150];

/** 最高阶段序号 */
export const MAX_RELATION_LEVEL = LEVEL_NAMES.length - 1;

/** 终局条件要求的阶段（立项文档：三人好感 ≥ 3 级） */
export const REQUIRED_FINAL_LEVEL = 3;

function stages(unlocks: readonly string[]): readonly RelationStageConfig[] {
  if (unlocks.length !== LEVEL_NAMES.length) {
    throw new Error(`阶段解锁内容必须是 ${LEVEL_NAMES.length} 项，实际 ${unlocks.length} 项`);
  }
  return LEVEL_NAMES.map((name, level) => ({ level, name, unlock: unlocks[level] }));
}

export const NPCS: readonly NpcConfig[] = [
  {
    id: 'N01',
    name: '陈伯',
    role: '功能型',
    summary: '教你农事的老把式，只谈节气与庄稼',
    activeSeason: 'mangzhong',
    stages: stages([
      '只在田埂上点头，不主动搭话',
      '会提醒你「该下种了」，但不说为什么',
      '愿意解释节气的道理，并让你用他的旧锄头',
      '主动告诉你哪块地适合种什么',
      '把压箱底的留种法教给你',
      '说「这院子，算是有人了」',
    ]),
  },
  {
    id: 'N02',
    name: '阿云',
    role: '经济型',
    summary: '村里的行商，高价收当天紧俏的菜',
    activeSeason: 'xiaoshu',
    stages: stages([
      '秤杆抬得比谁都高，一文本钱也不让',
      '肯按市价收你的菜，不多说一句',
      '告诉你哪种菜在哪个节气卖得上价',
      '高价收当天指定的紧俏菜，限量三份',
      '给你留了条往镇上卖的路子',
      '说「你家的菜，我替你留了最好的价」',
    ]),
  },
  {
    id: 'N03',
    name: '小满',
    role: '情感型',
    summary: '院外来串门的邻家小孩，只谈今天好玩的事',
    activeSeason: 'liqiu',
    stages: stages([
      '躲在门后偷看，你一看她就跑',
      '肯在院门口蹲一会儿，看你怎么浇水',
      '会跟你说她今天摘了什么野果',
      '把她的宝贝石头分你一颗，埋在你的田里',
      '在你忙不过来的时候，帮你浇一垄地',
      '说「你走了以后，这院子我替你看着」',
    ]),
  },
];

export const NPC_BY_ID: ReadonlyMap<string, NpcConfig> = new Map(NPCS.map((n) => [n.id, n]));

/** 取角色配置，取不到时抛错，避免拼错编号被静默忽略 */
export function requireNpc(id: string): NpcConfig {
  const found = NPC_BY_ID.get(id);
  if (!found) throw new Error(`未找到角色配置：${id}`);
  return found;
}
