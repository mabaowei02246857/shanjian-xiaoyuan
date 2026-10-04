import { describe, expect, it } from 'vitest';

import { FACILITIES, facilityById } from '../src/data/facilities';
import { BAIT_ID, FISH_ID, MATERIAL_IDS, WILD_IDS, produceId } from '../src/data/items';
import { TOOLS_BY_ID, toolHotkey, type ToolId } from '../src/data/tools';
import { makeWorld } from './helpers';

/**
 * 六处设施的结算 —— 对应「新添加的建筑要有具体的实际的用途」。
 *
 * 这一组用例守的是四件事：
 *   1. **每天限次真的拦得住**（无限产出会把经济系统直接压垮）；
 *   2. **换日真的重置**（否则「明天再来」是句空话）；
 *   3. **失败路径没有副作用**（点了不成功却扣了东西，是这类交互最招骂的地方）；
 *   4. **工具前置有效**（设施不是「工具规则之外的例外」）。
 */

const f = (id: string) => {
  const found = facilityById(id);
  if (!found) throw new Error(`没有这个设施：${id}`);
  return found;
};

/**
 * 拿着该设施需要的工具去用它。
 *
 * 绝大多数用例想测的是结算本身（产出、限次、失败无副作用），
 * 不该被工具前置挡在门外；因此这里统一带上正确的工具。
 * 专门验证工具校验的用例如在 `工具前置` 一组里显式传工具。
 */
const use = (w: ReturnType<typeof makeWorld>, id: string, tool?: ToolId) =>
  w.facility.use(f(id), tool ?? f(id).tool);

describe('设施表本身', () => {
  it('六处设施齐备（集市已删、2026-10-04 加树林），且 id 不重复', () => {
    expect(FACILITIES).toHaveLength(6);
    expect(new Set(FACILITIES.map((x) => x.id)).size).toBe(6);
    // 集市不应存在 —— 它的「一键清仓卖」与货郎「全卖」重复，已并入货郎
    expect(FACILITIES.some((x) => x.id === 'market')).toBe(false);
    // 树林必须在：木料是终局硬需求（修水车 20 份），来源要明确
    expect(FACILITIES.some((x) => x.id === 'grove')).toBe(true);
  });

  it('每处都至少有 1 次/日的机会，且都写了动词', () => {
    for (const x of FACILITIES) {
      expect(x.dailyUses, `${x.name} 没有可用次数`).toBeGreaterThan(0);
      expect(x.verb.length, `${x.name} 没写动词`).toBeGreaterThan(0);
      expect(x.radius).toBeGreaterThan(0);
    }
  });

  it('看得见的产出物个数等于每日次数（否则牌子和树上的果子对不上）', () => {
    // 牌子说「今日 3/3」而树上只挂 2 颗果子，是比没有产出物更糟的状态：
    // 玩家会以为是显示 bug，进而不再相信界面上任何数字
    for (const x of FACILITIES) {
      if (!x.visual) continue;
      // 树林例外（2026-10-04）：它画的是**整棵树**，砍掉一棵就少一棵 ——
      // 「5 棵树、今天能砍 3 棵」是正确且期望的，不是数字对不上。
      // 强制 5 == 3 反而会逼着人把树画成 3 棵，那才叫对不上。
      if (x.kind === 'grove') {
        expect(
          x.visual.spots.length,
          `${x.name} 的树少于每日次数（树比次数少 → 一天没砍完就没树可砍了）`,
        ).toBeGreaterThanOrEqual(x.dailyUses);
        continue;
      }
      expect(
        x.visual.spots.length,
        `${x.name} 画了 ${x.visual.spots.length} 个产出物，但每日 ${x.dailyUses} 次`,
      ).toBe(x.dailyUses);
    }
  });

  it('声明的工具都真实存在（拼错会让玩家永远做不了这件事）', () => {
    for (const x of FACILITIES) {
      if (!x.tool) continue;
      expect(TOOLS_BY_ID.has(x.tool), `${x.name} 指了不存在的工具 ${x.tool}`).toBe(true);
    }
  });
});

describe('工具前置 —— 拿错工具就干不了活', () => {
  it('拿错工具会被拦下，并给出「按几号键换成哪一件」', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    const r = w.facility.use(orchard, 'hoe');

    expect(r.ok).toBe(false);
    expect(r.reason).toBe('wrong-tool');
    // 提示必须可执行：说清是哪一件、按哪个键 —— 「工具不对」四个字让人只能去猜
    expect(r.message).toContain('篮子');
    expect(r.message).toContain(String(toolHotkey('basket')));
    expect(w.inventory.countOf(WILD_IDS.berry), '被拒绝时不该产出').toBe(0);
    expect(w.facility.remaining(orchard), '被拒绝时不该消耗次数').toBe(orchard.dailyUses);
  });

  it('换成对的工具就能做', () => {
    const w = makeWorld();
    expect(use(w, 'orchard', 'basket').ok).toBe(true);
  });

  it('没声明工具的设施（晒场）空手也能用', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 1);
    expect(f('workshop').tool, '晒场要的是原料，不是农具').toBeUndefined();
    expect(w.facility.use(f('workshop')).ok).toBe(true);
  });

  it('工具校验排在材料校验之前（先说更靠前的那件事）', () => {
    const w = makeWorld();
    // 渡口既缺鱼饵又拿错工具 —— 应当报工具，因为换工具是玩家马上能做的一步
    const r = w.facility.use(f('dock'), 'hoe');
    expect(r.reason).toBe('wrong-tool');
  });
});

describe('每日限次与换日重置', () => {
  it('用满次数后拒绝，且不再产生任何变化', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    for (let i = 0; i < orchard.dailyUses; i += 1) {
      expect(use(w, 'orchard').ok, `第 ${i + 1} 次应当成功`).toBe(true);
    }
    const before = JSON.stringify(w.inventory.toJSON());

    const over = use(w, 'orchard');
    expect(over.ok).toBe(false);
    expect(over.reason).toBe('daily-limit');
    expect(JSON.stringify(w.inventory.toJSON()), '被拒绝时不该动背包').toBe(before);
    expect(w.facility.remaining(orchard)).toBe(0);
  });

  it('换日之后次数回满', () => {
    const w = makeWorld();
    const coop = f('coop');
    use(w, 'coop');
    use(w, 'coop');
    expect(w.facility.remaining(coop)).toBe(0);

    w.time.advanceDayManually();

    expect(w.facility.remaining(coop)).toBe(coop.dailyUses);
  });
});

describe('采集类：果园 / 鸡舍 / 林间 / 渡口', () => {
  it('果园采摘把山果放进背包', () => {
    const w = makeWorld();
    const r = use(w, 'orchard');
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.berry)).toBe(1);
  });

  it('林间按当日第几次轮换产出（不会四次都捡到同一样）', () => {
    const w = makeWorld();
    const woods = f('woods');
    const got: string[] = [];
    for (let i = 0; i < woods.dailyUses; i += 1) {
      const r = use(w, 'woods');
      expect(r.ok).toBe(true);
      expect(r.gained).toBeDefined();
      got.push(r.gained!.itemId);
    }
    expect(new Set(got).size, '四次都产出同一种东西，轮换没生效').toBeGreaterThan(1);
  });

  it('渡口要鱼饵：没有时失败并给出可执行的提示，且不产出鱼', () => {
    const w = makeWorld();
    const r = use(w, 'dock');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('missing-item');
    // 提示里要写清「去哪儿弄」，不能只说「不能这样做」
    expect(r.message).toContain('小满');
    expect(w.inventory.countOf(FISH_ID)).toBe(0);
  });

  it('渡口有鱼饵时消耗 1 个换 1 条鱼', () => {
    const w = makeWorld();
    w.inventory.add(BAIT_ID, 2);
    const r = use(w, 'dock');
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(FISH_ID)).toBe(1);
    expect(w.inventory.countOf(BAIT_ID)).toBe(1);
  });

  it('背包满时失败，且不算用掉当日那一次机会', () => {
    // 用果园来测（它没有前置消耗）。注意渡口测不出这个分支：
    // 它会先扣掉鱼饵、腾出一格再放鱼，所以永远满不了。
    const w = makeWorld();
    const ids = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08'].map(produceId);
    for (const id of ids) w.inventory.add(id, 1);
    expect(w.inventory.usedSlots).toBe(w.inventory.capacity);

    const orchard = f('orchard');
    const r = use(w, 'orchard');

    expect(r.ok).toBe(false);
    expect(r.reason).toBe('bag-full');
    expect(w.facility.remaining(orchard), '没成功就不该消耗次数').toBe(orchard.dailyUses);
  });
});

describe('晒场：把收成加工成酱菜', () => {
  it('消耗一份收成产出一份酱菜', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 2);
    const r = use(w, 'workshop');
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(1);
    expect(w.inventory.countOf(produceId('C03'))).toBe(1);
  });

  it('背包里没有收成时失败，并提示先去收菜', () => {
    const w = makeWorld();
    const r = use(w, 'workshop');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
    expect(r.message).toContain('收');
  });

  it('不会拿酱菜去腌酱菜（自产自销的循环）', () => {
    const w = makeWorld();
    w.inventory.add(WILD_IDS.preserve, 3);
    const r = use(w, 'workshop');
    expect(r.ok).toBe(false);
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(3);
  });
});

describe('树林：砍树得木料（2026-10-04）', () => {
  it('拿着斧头砍树 → 木料 +4，且每日次数少一次', () => {
    const w = makeWorld();
    w.inventory.add(MATERIAL_IDS.wood, 0);
    const before = w.inventory.countOf(MATERIAL_IDS.wood);

    const r = use(w, 'grove', 'axe');
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before + 4);
    expect(w.facility.remaining(f('grove'))).toBe(f('grove').dailyUses - 1);
  });

  it('没拿斧头时拒绝，并告诉玩家按哪个键换', () => {
    const w = makeWorld();
    const r = use(w, 'grove', 'basket');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('wrong-tool');
    expect(r.message).toMatch(/斧头/);
  });

  it('斧头是木料的主来源：3 次 / 天 ≈ 12 份，攒两天够修水车', () => {
    const grove = f('grove');
    // 修水车要 20 份木料；两天砍满 6 棵 = 24 份 —— 留一点余量，不让玩家天天砍树
    expect(grove.dailyUses * 4 * 2).toBeGreaterThanOrEqual(20);
  });
});

describe('敲击累积（2026-10-04）——「点一下按钮」与「砍树」的区别', () => {
  it('砍树要敲满 3 下才给木料，前两下不结算也不消耗每日次数', () => {
    const w = makeWorld();
    const grove = f('grove');
    const before = w.inventory.countOf(MATERIAL_IDS.wood);

    for (let i = 1; i < grove.hits!; i += 1) {
      const r = w.facility.hit(grove, 0, 'axe');
      expect(r.ok).toBe(true);
      expect(r.done).toBe(false);
      expect(r.hits).toBe(i);
      // 关键：**没敲满就不给东西**，否则「敲 3 下」和「点 3 次按钮」没区别
      expect(r.gained).toBeUndefined();
      expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before);
      // 也没消耗每日次数 —— 砍到一半松手不该白掉一整天的额度
      expect(w.facility.remaining(grove)).toBe(grove.dailyUses);
    }

    const last = w.facility.hit(grove, 0, 'axe');
    expect(last.ok).toBe(true);
    expect(last.done).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before + 4);
    expect(w.facility.remaining(grove)).toBe(grove.dailyUses - 1);
  });

  it('采果子一下就摘走（hits 缺省 = 1），不等第二下', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    const before = w.inventory.countOf(WILD_IDS.berry);

    const r = w.facility.hit(orchard, 0, 'basket');
    expect(r.ok).toBe(true);
    expect(r.done).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.berry)).toBe(before + 1);
  });

  it('进度记在**点位**上：同一棵没砍倒，不影响旁边那棵从头开始', () => {
    const w = makeWorld();
    const grove = f('grove');

    w.facility.hit(grove, 0, 'axe'); // 第 0 棵砍了 1 下
    expect(w.facility.hitProgress(grove, 0)).toBe(1);
    expect(w.facility.hitProgress(grove, 1)).toBe(0);

    // 砍满第 1 棵（3 下）
    w.facility.hit(grove, 1, 'axe');
    w.facility.hit(grove, 1, 'axe');
    const done = w.facility.hit(grove, 1, 'axe');
    expect(done.done).toBe(true);

    // 第 0 棵的进度仍在（第 1 下），没被旁边那棵的结算清掉
    expect(w.facility.hitProgress(grove, 0)).toBe(1);
  });

  it('拿错工具时一下都不算（不记进度）', () => {
    const w = makeWorld();
    const grove = f('grove');
    const r = w.facility.hit(grove, 0, 'basket');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('wrong-tool');
    expect(w.facility.hitProgress(grove, 0)).toBe(0);
    expect(w.facility.remaining(grove)).toBe(grove.dailyUses);
  });

  it('换日把砍到一半的进度清掉（树不会带着昨天的刀口回来）', () => {
    const w = makeWorld();
    const grove = f('grove');
    w.facility.hit(grove, 0, 'axe');
    w.facility.hit(grove, 0, 'axe');
    expect(w.facility.hitProgress(grove, 0)).toBe(2);

    w.time.advanceDay();
    expect(w.facility.hitProgress(grove, 0)).toBe(0);
  });

  it('每日次数用完后，那个点位不再响应', () => {
    const w = makeWorld();
    const coop = f('coop');
    for (let i = 0; i < coop.dailyUses; i += 1) w.facility.hit(coop, i, 'basket');
    expect(w.facility.remaining(coop)).toBe(0);

    const r = w.facility.hit(coop, 0, 'basket');
    expect(r.ok).toBe(false);
  });

  it('砍到一半的进度要存进档（刷新页面不该白砍两下）', () => {
    const w = makeWorld();
    const grove = f('grove');
    w.facility.hit(grove, 0, 'axe');
    w.facility.hit(grove, 0, 'axe');

    const w2 = makeWorld();
    w2.facility.load(JSON.parse(JSON.stringify(w.facility.toJSON())), w.time.currentDay);
    expect(w2.facility.hitProgress(grove, 0)).toBe(2);
  });
});

describe('按位置找设施', () => {
  it('站在设施判定半径内能找到它', () => {
    const w = makeWorld();
    const orchard = f('orchard');
    expect(w.facility.at(orchard.x, orchard.y)?.id).toBe('orchard');
  });

  it('远离所有设施时找不到', () => {
    const w = makeWorld();
    // 自家屋内，离所有设施都很远
    expect(w.facility.at(16, 30)).toBeUndefined();
  });
});

describe('存档往返', () => {
  it('存下的当日次数读回来还在', () => {
    const w = makeWorld();
    use(w, 'coop');
    use(w, 'coop');
    const saved = JSON.parse(JSON.stringify(w.facility.toJSON()));

    w.facility.reset(w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(2);

    w.facility.load(saved, w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(0);
  });

  it('存档属于上一天时按「今天还没用过」处理', () => {
    const w = makeWorld();
    const saved = { day: 1, used: { coop: 2 } };
    w.facility.load(saved, 5);
    expect(w.facility.remaining(f('coop'))).toBe(2);
  });
});
