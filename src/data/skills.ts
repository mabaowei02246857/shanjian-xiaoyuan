/**
 * 技能等级（B5）：耕种 / 觅食 / 钓鱼 / 社交四条成长线。
 *
 * 原型阶段只落地「经验累计 → 等级」的成长记录；升级解锁配方 / 提升效率的奖励
 * 暂不挂钩（避免改动既有经济与产出节奏），等级阈值与经验来源集中在本文件，
 * 后续要接解锁奖励时只改这里的表，不动系统层。
 *
 * 经验来源都对应有成本或有产出的动作，不给纯交谈 / 走路这类零成本动作发经验，
 * 防止站着反复点击刷等级（公平性护栏）。
 */

export type SkillId = 'farming' | 'foraging' | 'fishing' | 'social';

/** 四条技能线的中文标签，面板与播报直接取用 */
export const SKILL_LABEL: Readonly<Record<SkillId, string>> = {
  farming: '耕种',
  foraging: '觅食',
  fishing: '钓鱼',
  social: '社交',
};

/** 全部技能线（稳定顺序，面板遍历用） */
export const SKILL_IDS: readonly SkillId[] = ['farming', 'foraging', 'fishing', 'social'];

/**
 * 各等级所需累计经验阈值，下标即等级。LEVEL_THRESHOLDS[0] 恒为 0；
 * 经验 ≥ thresholds[level] 即达到 level。共 5 档（0~4 级），原型不做星露谷 10 级满表。
 */
export const LEVEL_THRESHOLDS: readonly number[] = [0, 10, 25, 45, 70];

/** 满级下标 */
export const MAX_SKILL_LEVEL = LEVEL_THRESHOLDS.length - 1;

/** 单个动作给出的经验值（按技能线分组） */
export const SKILL_XP: Readonly<Record<SkillId, Readonly<Record<string, number>>>> = {
  farming: {
    plant: 2, // 播种
    harvest: 4, // 收获
  },
  foraging: {
    gather: 2, // 野外采集 / 伐木 / 收蛋（orchard / coop / woods / grove）
    clearDebris: 1, // 除草 / 石块 / 枯枝
  },
  fishing: {
    reel: 4, // 钓到鲜鱼
    dock: 2, // 鱼池捞鱼
  },
  social: {
    gift: 2, // 送礼（耗一份物品）
    quest: 5, // 完成委托（耗物品 + 跑腿）
  },
};

/** 经验值 → 等级（纯函数）。非法 / 负经验回退 0 级 */
export function levelForXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 0;
  let level = 0;
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i += 1) {
    if (xp >= LEVEL_THRESHOLDS[i]) level = i;
  }
  return level;
}

/** 升到下一级还需多少经验；满级返回 0 */
export function xpToNext(level: number, xp: number): number {
  if (level >= MAX_SKILL_LEVEL) return 0;
  const next = LEVEL_THRESHOLDS[level + 1];
  return Math.max(0, next - xp);
}
