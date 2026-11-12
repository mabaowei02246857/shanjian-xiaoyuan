import type { EventBus } from '../bus';
import {
  LEVEL_THRESHOLDS,
  levelForXp,
  MAX_SKILL_LEVEL,
  SKILL_IDS,
  SKILL_LABEL,
  SKILL_XP,
  type SkillId,
} from '../data/skills';

/** 单条技能线的进度快照（供统计 / 面板读取） */
export interface SkillProgress {
  skill: SkillId;
  label: string;
  xp: number;
  level: number;
  /** 距下一级还差的经验；满级为 0 */
  toNext: number;
  maxed: boolean;
}

/** 存档片段：四条技能线各自的累计经验 */
export type SkillSave = Record<SkillId, number>;

/** 设施类别 → 技能线。workshop（晒场加工）不计入任何技能，加工不是采集 */
const FACILITY_SKILL: Record<string, SkillId> = {
  orchard: 'foraging',
  coop: 'foraging',
  woods: 'foraging',
  grove: 'foraging',
  dock: 'fishing',
};

/**
 * 技能系统（B5）。
 *
 * 监听既有玩法事件累计四条技能线经验，等级由经验纯函数派生（见 data/skills.ts）。
 * 自身只维护经验累计与升级判定、跨档时广播 `skill:leveledUp`；技能面板 / 升级 toast
 * 归界面板块。经验随存档往返，读档恢复不重复弹升级提示。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */
export class SkillSystem {
  private readonly xp: Record<SkillId, number> = {
    farming: 0,
    foraging: 0,
    fishing: 0,
    social: 0,
  };

  constructor(private readonly bus: EventBus) {
    bus.on('crop:planted', () => this.addXp('farming', SKILL_XP.farming.plant));
    bus.on('crop:harvested', () => this.addXp('farming', SKILL_XP.farming.harvest));

    bus.on('facility:used', (p) => {
      const skill = FACILITY_SKILL[p.kind];
      if (skill === 'foraging') this.addXp('foraging', SKILL_XP.foraging.gather);
      else if (skill === 'fishing') this.addXp('fishing', SKILL_XP.fishing.dock);
    });
    bus.on('debris:cleared', () => this.addXp('foraging', SKILL_XP.foraging.clearDebris));

    bus.on('fishing:reel', () => this.addXp('fishing', SKILL_XP.fishing.reel));

    bus.on('npc:gifted', () => this.addXp('social', SKILL_XP.social.gift));
    bus.on('quest:fulfilled', () => this.addXp('social', SKILL_XP.social.quest));
  }

  /** 某条技能线当前累计经验 */
  xpOf(skill: SkillId): number {
    return this.xp[skill];
  }

  /** 某条技能线当前等级 */
  levelOf(skill: SkillId): number {
    return levelForXp(this.xp[skill]);
  }

  /** 四条技能线进度快照（按 SKILL_IDS 顺序） */
  progress(): SkillProgress[] {
    return SKILL_IDS.map((skill) => {
      const xp = this.xp[skill];
      const level = levelForXp(xp);
      const maxed = level >= MAX_SKILL_LEVEL;
      const next = maxed ? 0 : Math.max(0, LEVEL_THRESHOLDS[level + 1] - xp);
      return { skill, label: SKILL_LABEL[skill], xp, level, toNext: next, maxed };
    });
  }

  /** 存档片段 */
  toJSON(): SkillSave {
    return { ...this.xp };
  }

  /** 读档恢复；非法 / 负值容错归零。恢复后不重复弹升级提示 */
  load(data: Record<string, number> | undefined): void {
    for (const skill of SKILL_IDS) {
      const v = data?.[skill];
      this.xp[skill] =
        typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
    }
  }

  /** 新开局 / 切时空：清空全部经验 */
  clear(): void {
    for (const skill of SKILL_IDS) this.xp[skill] = 0;
  }

  // ---- 内部 ----

  private addXp(skill: SkillId, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const before = this.levelOf(skill);
    this.xp[skill] += Math.floor(amount);
    const after = this.levelOf(skill);
    if (after > before) {
      this.bus.emit('skill:leveledUp', {
        skill,
        from: before,
        to: after,
        level: after,
        xp: this.xp[skill],
      });
    }
  }
}
