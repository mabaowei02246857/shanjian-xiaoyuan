import { describe, expect, it } from 'vitest';

import { MAX_RELATION_LEVEL, NPCS, RELATION_THRESHOLDS, REQUIRED_FINAL_LEVEL } from '../src/data/npcs';
import { collect, makeWorld } from './helpers';

/**
 * 关系系统 —— 流程表任务 2.2 六模块之一，对应任务 4.2「好感五级与解锁内容」。
 *
 * 本文件有两类用例：一类验证阶段推进的阈值行为，
 * 另一类专门守护《游戏设定》里的那条设计主张 —— **阶段制替代好感点数制**，
 * 即点数不可被界面读出、只以阶段呈现。
 */

describe('关系数据表', () => {
  it('恰好三位角色，且三种定位互不重叠', () => {
    expect(NPCS).toHaveLength(3);
    expect(NPCS.map((n) => n.role).sort()).toEqual(['功能型', '情感型', '经济型'].sort());
  });

  it('每位角色都是六个阶段，且从 0 级连续编号', () => {
    for (const npc of NPCS) {
      expect(npc.stages).toHaveLength(MAX_RELATION_LEVEL + 1);
      expect(npc.stages.map((s) => s.level)).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it('每个阶段都解锁了具体内容，不是空描述', () => {
    for (const npc of NPCS) {
      for (const stage of npc.stages) {
        expect(stage.name.length, `${npc.name} 第 ${stage.level} 级阶段名`).toBeGreaterThan(0);
        expect(stage.unlock.length, `${npc.name} 第 ${stage.level} 级解锁内容`).toBeGreaterThan(0);
      }
    }
  });

  it('升阶阈值单调递增，且第 0 级阈值为 0', () => {
    expect(RELATION_THRESHOLDS).toHaveLength(MAX_RELATION_LEVEL + 1);
    expect(RELATION_THRESHOLDS[0]).toBe(0);
    for (let i = 1; i < RELATION_THRESHOLDS.length; i += 1) {
      expect(RELATION_THRESHOLDS[i]).toBeGreaterThan(RELATION_THRESHOLDS[i - 1]);
    }
  });
});

describe('RelationSystem —— 阶段推进', () => {
  it('开局三人都是陌生（0 级）', () => {
    const w = makeWorld();
    for (const npc of NPCS) {
      expect(w.relation.stageOf(npc.id)).toBe(0);
      expect(w.relation.stageNameOf(npc.id)).toBe('陌生');
    }
  });

  it('未跨阈值时不升阶，也不广播事件', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'relation:stageChanged');

    w.relation.gain('N01', RELATION_THRESHOLDS[1] - 1);
    expect(w.relation.stageOf('N01')).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('跨过阈值即升阶，并广播前后阶段与阶段名', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'relation:stageChanged');

    w.relation.gain('N01', RELATION_THRESHOLDS[1]);
    expect(w.relation.stageOf('N01')).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ npcId: 'N01', from: 0, to: 1, stageName: '点头之交' });
  });

  it('一次给足点数可以连跨多级，但只广播一次（玩家看不到中间过程）', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'relation:stageChanged');

    const result = w.relation.gain('N02', RELATION_THRESHOLDS[3]);
    expect(result.from).toBe(0);
    expect(result.to).toBe(3);
    expect(result.leveledUp).toBe(true);
    expect(events).toHaveLength(1);
  });

  it('阶段封顶在最高级，多余点数不会溢出到不存在的阶段', () => {
    const w = makeWorld();
    w.relation.gain('N03', 10_000);
    expect(w.relation.stageOf('N03')).toBe(MAX_RELATION_LEVEL);
    expect(() => w.relation.stageNameOf('N03')).not.toThrow();
    expect(w.relation.stageNameOf('N03')).toBe('知己');
  });

  it('未知角色编号直接抛错，不静默忽略', () => {
    const w = makeWorld();
    expect(() => w.relation.stageOf('N99')).toThrow();
    expect(() => w.relation.gain('N99', 10)).toThrow();
  });

  it('给 0 或非有限点数是无操作', () => {
    const w = makeWorld();
    const events = collect(w.bus, 'relation:stageChanged');
    w.relation.gain('N01', 0);
    w.relation.gain('N01', Number.NaN);
    expect(w.relation.stageOf('N01')).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('unlockOf 返回当前阶段解锁的内容', () => {
    const w = makeWorld();
    const first = w.relation.unlockOf('N01');
    w.relation.gain('N01', RELATION_THRESHOLDS[2]);
    expect(w.relation.unlockOf('N01')).not.toBe(first);
  });
});

describe('RelationSystem —— 终局条件', () => {
  it('开局不满足终局条件', () => {
    const w = makeWorld();
    expect(w.relation.meetsFinalCondition()).toBe(false);
  });

  it('只有两人达标不算满足', () => {
    const w = makeWorld();
    const enough = RELATION_THRESHOLDS[REQUIRED_FINAL_LEVEL];
    w.relation.gain('N01', enough);
    w.relation.gain('N02', enough);
    expect(w.relation.stageOf('N01')).toBeGreaterThanOrEqual(REQUIRED_FINAL_LEVEL);
    expect(w.relation.stageOf('N02')).toBeGreaterThanOrEqual(REQUIRED_FINAL_LEVEL);
    expect(w.relation.meetsFinalCondition()).toBe(false);
  });

  it('三人全部达标才满足（立项文档：三人好感 ≥ 3 级）', () => {
    const w = makeWorld();
    const enough = RELATION_THRESHOLDS[REQUIRED_FINAL_LEVEL];
    for (const npc of NPCS) w.relation.gain(npc.id, enough);
    expect(w.relation.meetsFinalCondition()).toBe(true);
  });
});

describe('RelationSystem —— 设计主张：阶段制替代好感点数制', () => {
  it('公开 API 里没有任何读取点数的入口', () => {
    const w = makeWorld();
    const proto = Object.getPrototypeOf(w.relation) as object;
    const methods = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');

    // 这条断言是设计约束的可执行版本：一旦有人加了 pointsOf() / scoreOf() 之类
    // 把点数暴露给界面层的方法，这个用例会立刻变红。
    const leaky = methods.filter((n) => /point|score|value|amount|exp/i.test(n));
    expect(leaky).toEqual([]);

    // 反向确认：该有的对外方法一个不少（避免上面的过滤式断言被「什么都不加」绕过）
    for (const name of ['stageOf', 'stageNameOf', 'unlockOf', 'gain', 'snapshot']) {
      expect(methods, `缺少 ${name}`).toContain(name);
    }
  });

  it('snapshot 只给出阶段，不含点数', () => {
    const w = makeWorld();
    w.relation.gain('N01', 30);
    const snap = w.relation.snapshot();

    expect(snap).toHaveLength(3);
    for (const entry of snap) {
      expect(Object.keys(entry).sort()).toEqual(['name', 'npcId', 'stage', 'stageName']);
    }
  });

  it('存档里存的是点数而非阶段 —— 这样将来调阈值时老存档的语义不会被曲解', () => {
    const w = makeWorld();
    w.relation.gain('N01', 30);

    const dumped = w.relation.toJSON();
    expect(dumped.N01).toBe(30);
    expect(dumped.N01).not.toBe(w.relation.stageOf('N01'));
  });
});

describe('RelationSystem —— 序列化', () => {
  it('存档往返保持阶段', () => {
    const w = makeWorld();
    w.relation.gain('N01', RELATION_THRESHOLDS[2]);
    w.relation.gain('N03', RELATION_THRESHOLDS[4]);

    const other = makeWorld();
    other.relation.load(w.relation.toJSON());
    expect(other.relation.stageOf('N01')).toBe(w.relation.stageOf('N01'));
    expect(other.relation.stageOf('N03')).toBe(w.relation.stageOf('N03'));
  });

  it('脏数据被归零，不让对话系统读到越界阶段', () => {
    const w = makeWorld();
    w.relation.load({ N01: -50, N02: Number.NaN, N03: 'x' as unknown as number });
    for (const npc of NPCS) expect(w.relation.stageOf(npc.id)).toBe(0);
  });

  it('缺失的角色被补成 0 而不是 undefined', () => {
    const w = makeWorld();
    w.relation.load({ N01: 100 });
    expect(w.relation.stageOf('N02')).toBe(0);
    expect(w.relation.stageOf('N03')).toBe(0);
  });

  it('reset 把三人清回陌生', () => {
    const w = makeWorld();
    for (const npc of NPCS) w.relation.gain(npc.id, 200);
    expect(w.relation.meetsFinalCondition()).toBe(true);

    w.relation.reset();
    for (const npc of NPCS) expect(w.relation.stageOf(npc.id)).toBe(0);
  });
});
