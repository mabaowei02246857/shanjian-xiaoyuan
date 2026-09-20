import { describe, expect, it } from 'vitest';

import { NPC_LINES, lineOf } from '../src/data/lines';
import { MAX_RELATION_LEVEL, NPCS, RELATION_THRESHOLDS } from '../src/data/npcs';

/**
 * 对话台词表的数据测试。
 *
 * 这类测试看着琐碎，抓的是「写漏一句」「台词里混进数值」这种
 * 只有跑到第 5 级才会暴露的问题 —— 而到那时往往已经在演示现场了。
 * 模块加载时也有一道校验（见 lines.ts 末尾），这里再钉一层是因为
 * 静态检查能覆盖到「文案风格」这类模块加载期判不了的东西。
 */
describe('对话台词表', () => {
  it('每位角色都有完整的台词，句数与阶段数一致', () => {
    for (const npc of NPCS) {
      const lines = NPC_LINES[npc.id];
      expect(lines, `${npc.name} 缺少台词`).toBeDefined();
      expect(lines).toHaveLength(MAX_RELATION_LEVEL + 1);
      expect(lines).toHaveLength(npc.stages.length);
    }
  });

  it('台词都不为空，且都不是占位符', () => {
    for (const npc of NPCS) {
      for (const [i, line] of NPC_LINES[npc.id].entries()) {
        expect(line.trim().length, `${npc.name} 第 ${i} 句为空`).toBeGreaterThan(4);
        expect(line, `${npc.name} 第 ${i} 句还留着占位符`).not.toMatch(/TODO|待补|XXX/i);
      }
    }
  });

  it('台词里不出现好感数值 —— 这是「阶段制替代点数制」的硬约束', () => {
    // 《游戏设定》明确：对外只呈现阶段，不呈现点数。
    // 一旦有台词写成「好感 +5」「亲密度 20」，整个设计就退回刷数值了。
    const banned = /好感|亲密度|友谊值|点数|\+\s*\d+/;
    for (const npc of NPCS) {
      for (const [i, line] of NPC_LINES[npc.id].entries()) {
        expect(banned.test(line), `${npc.name} 第 ${i} 句出现了数值化表述：${line}`).toBe(false);
      }
    }
  });

  it('阶段越靠后，台词的语气应当越亲近（用句长做粗判）', () => {
    // 陌生时多是动作与短句，熟悉之后才有长句 —— 这是刻意的写法。
    // 用「最后一句不比第一句短」做一条宽松的下界，防止写反。
    for (const npc of NPCS) {
      const lines = NPC_LINES[npc.id];
      expect(
        lines[lines.length - 1].length,
        `${npc.name} 的最后一句比第一句还短，语气可能写反了`,
      ).toBeGreaterThan(lines[0].length);
    }
  });

  it('lineOf 对合法阶段返回对应台词', () => {
    for (const npc of NPCS) {
      for (let stage = 0; stage <= MAX_RELATION_LEVEL; stage += 1) {
        expect(lineOf(npc.id, stage)).toBe(NPC_LINES[npc.id][stage]);
      }
    }
  });

  it('lineOf 对越界阶段回退到最后一句，而不是抛错或返回 undefined', () => {
    // 台词缺失不该让游戏崩掉；「说到最后一句」在语义上也比报错合理
    const npc = NPCS[0];
    const last = NPC_LINES[npc.id][MAX_RELATION_LEVEL];
    expect(lineOf(npc.id, 99)).toBe(last);
    expect(lineOf(npc.id, -3)).toBe(NPC_LINES[npc.id][0]);
  });

  it('未知角色不会抛错，而是给出一句兜底台词', () => {
    expect(lineOf('N99', 0)).toContain('看了你一眼');
  });

  it('首级阈值与「每次交谈 5 点」配合出的交谈次数是合理的', () => {
    // 阈值表与台词都是内容侧的东西，容易被单方面改动。
    // 这条把两者的关系显式写出来：首级约 4 次交谈，不至于聊一次就跳级。
    const firstThreshold = RELATION_THRESHOLDS[1];
    expect(firstThreshold / 5).toBeGreaterThanOrEqual(3);
    expect(firstThreshold / 5).toBeLessThanOrEqual(6);
  });
});
