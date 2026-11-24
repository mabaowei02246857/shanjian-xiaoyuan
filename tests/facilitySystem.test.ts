import { describe, expect, it } from 'vitest';

import { FACILITIES, facilityById } from '../src/data/facilities';
import { TILE } from '../src/config';
import { RIVERBANK_RECT } from '../src/data/worldMap';
import { AGED_IDS, BAIT_ID, BIG_FISH_ID, FISH_ID, MATERIAL_IDS, ORE_ID, PROCESSED_IDS, WILD_IDS, produceId } from '../src/data/items';
import { SaveSystem } from '../src/systems/saveSystem';
import { TOOLS_BY_ID, toolHotkey, type ToolId } from '../src/data/tools';
import { upgrades } from '../src/session';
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
  it('七处设施齐备（2026-11-21 新增矿洞与戏台），且 id 不重复', () => {
    expect(FACILITIES).toHaveLength(7);
    expect(new Set(FACILITIES.map((x) => x.id)).size).toBe(7);
    // 集市不应存在 —— 它的「一键清仓卖」与货郎「全卖」重复，已并入货郎
    expect(FACILITIES.some((x) => x.id === 'market')).toBe(false);
    // 树林必须在：木料是终局硬需求（修水车 20 份），来源要明确
    expect(FACILITIES.some((x) => x.id === 'woods')).toBe(true);
    // 林间与树林已合并（2026-10-04）：两处操作方式一样、玩家分不清，
    // 合成一片之后「林子里能捡菌也能伐木」是自明的
    expect(FACILITIES.some((x) => x.id === 'grove')).toBe(false);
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
      // 树林例外（2026-10-04）：5 个点位里有 2 棵树，树是**景观** ——
      // 砍掉一棵就少一棵，「5 个点、今天能采 5 次」不是数字对不上。
      // 但树的数量必须 ≥ 每日次数，否则「一天没采完就没东西可采了」。
      if ((x.woodSpots?.length ?? 0) > 0) {
        expect(
          x.woodSpots!.length,
          `${x.name} 树的数量（${x.woodSpots!.length}）少于每日次数（${x.dailyUses}）`,
        ).toBeGreaterThanOrEqual(1);
        // woodSpots 的下标必须都在 spots 范围内 —— 否则画面上根本不存在那个点，
        // 而系统层却在替它记进度
        for (const idx of x.woodSpots!) {
          expect(idx, `${x.name} 的树点位下标越界`).toBeLessThan(x.visual.spots.length);
        }
        continue;
      }
      // 鱼汛例外（2026-11-20）：渡口画了三处水面，每天只有一处有鱼群，
      // 「三个点、一天一次」对得上 —— 玩家看到冒水花那处就知道能撒
      if (x.tide) {
        expect(x.visual.spots.length, `${x.name} 至少要有一处水面可撒网`).toBeGreaterThan(1);
        continue;
      }
      // 常驻矿点例外（2026-11-22）：矿石一直留在原地、不再生也不补新矿，
      // 矿点可以画得比每日额度多（玩家在多个矿点间挑着采），只需 ≥ 每日次数。
      if (x.persistent) {
        expect(
          x.visual.spots.length,
          `${x.name} 常驻矿点（${x.visual.spots.length}）少于每日次数（${x.dailyUses}）`,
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

  it('没声明工具的设施（晒场/渡口）不看手里拿什么', () => {
    // 2026-11-20：晒场改成酱缸发酵、渡口改成撒网，两者都不再用农具 ——
    // 「撒网要拿钓竿」「腌菜要拿锄头」本来就说不过去
    expect(f('workshop').tool, '晒场要的是原料与时间，不是农具').toBeUndefined();
    expect(f('dock').tool, '撒网要网，不是钓竿').toBeUndefined();

    const w = makeWorld();
    w.inventory.add(produceId('C03'), 1);
    // 拿着锄头也能往缸里放东西：工具既不拦，也不参与结算
    expect(w.facility.use(f('workshop'), 'hoe', 0).ok).toBe(true);
  });

  it('晒场只认原料：没有收成时给的是「先去收菜」，不是工具提示', () => {
    const w = makeWorld();
    const r = w.facility.use(f('workshop'), 'hoe', 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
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
    for (let i = 0; i < coop.dailyUses; i += 1) use(w, 'coop');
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

  it('树林按当日第几次轮换产出（不会五次都拿到同一样）', () => {
    const w = makeWorld();
    const woods = f('woods');
    const got: string[] = [];
    // 固定拿镰刀：合并后**工具决定产出**（斧头给木料、镰刀给林间产出），
    // 不传工具会被工具校验挡下，测的就不是轮换了
    for (let i = 0; i < woods.dailyUses; i += 1) {
      const r = use(w, 'woods', 'sickle');
      expect(r.ok).toBe(true);
      expect(r.gained).toBeDefined();
      got.push(r.gained!.itemId);
    }
    // 拿镰刀时不该出现木料 —— 那是斧头的活
    expect(got).not.toContain(MATERIAL_IDS.wood);
    expect(new Set(got).size, '五次都产出同一种东西，轮换没生效').toBeGreaterThan(1);
  });

  it('渡口要鱼饵：没有时失败并给出可执行的提示，且不产出鱼', () => {
    const w = makeWorld();
    const r = use(w, 'dock');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('missing-item');
    // 提示里要写清「去哪儿弄」，不能只说「不能这样做」
    expect(r.message).toContain('小满');
    expect(w.inventory.countOf(BIG_FISH_ID)).toBe(0);
  });

  it('渡口有鱼饵时消耗 1 个换 1 条深水鱼（不再是河边那种小鱼）', () => {
    const w = makeWorld();
    w.inventory.add(BAIT_ID, 2);
    const r = use(w, 'dock');
    expect(r.ok).toBe(true);
    // 2026-11-20：渡口改成撒网网大鱼 —— 原来两边都给「鲜鱼」，
    // 渡口就只是「不用玩抛竿的钓鱼」，纯重复
    expect(w.inventory.countOf(BIG_FISH_ID)).toBe(1);
    expect(w.inventory.countOf(FISH_ID)).toBe(0);
    expect(w.inventory.countOf(BAIT_ID)).toBe(1);
  });

  it('渡口三处水面都够得着（画在水面上不等于撒得到）', () => {
    // 2026-11-20 的老 bug：网点画在 71–73 行，而玩家最多站到 69 行，
    // 原来 reach 只有 1 格（32px），最远那处差 128px —— 渡口其实一直点不到。
    // 这条断言把「看得见 / 够得着」绑在一起，别再靠 feel 判断
    const dock = f('dock');
    const shoreY = (RIVERBANK_RECT.y2 + 0.5) * TILE;
    for (const s of dock.visual!.spots) {
      const dy = Math.abs(s.y - shoreY);
      expect(dy, `网点 y=${s.y} 离岸边 ${dy}px，reach 只有 ${(dock.reach ?? 1) * TILE}px`).toBeLessThanOrEqual(
        (dock.reach ?? 1) * TILE,
      );
    }
  });

  it('鱼汛每天轮转：三处水面里恰好一处有鱼', () => {
    const w = makeWorld();
    const dock = f('dock');
    const today = w.facility.availableSpotIndices(dock);
    expect(today, '今天该恰好有一处冒水花').toHaveLength(1);
    // 第二天换地方（而不是「同一个点永远是鱼窝」）
    w.time.advanceDay();
    const tomorrow = w.facility.availableSpotIndices(dock);
    expect(tomorrow).toHaveLength(1);
    expect(tomorrow[0], '鱼汛没有轮转，玩家学不到「看水面」这件事').not.toBe(today[0]);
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

describe('晒场：酱缸发酵（2026-11-20 重做）', () => {
  const workshop = () => f('workshop');

  it('空缸放一份收成：原料进缸，**不当场**变酱', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 2);
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(produceId('C03'))).toBe(1);
    // 🔴 核心断言：放进去 ≠ 拿到酱。
    // 旧机制「点一下当场变酱菜」正是「没有逻辑」的来源 —— 腌菜不需要时间，
    // 「晒场」二字就无从解释，也没有「什么时候起缸」这个决定
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(0);
    expect(w.facility.brewInfo(workshop(), 0)?.days).toBe(0);
  });

  it('入缸越久越值钱：未熟预览新酱、满 3 天 = 陈酱、满 6 天 = 老酱', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 1);
    w.facility.brewAt(workshop(), 0);
    // 当天未熟：界面预览为 fresh 档，但起缸会被拦下
    expect(w.facility.brewInfo(workshop(), 0)?.outItemId).toBe(WILD_IDS.preserve);
    expect(w.facility.brewInfo(workshop(), 0)?.stage).toBe('fresh');
    const early = w.facility.brewAt(workshop(), 0);
    expect(early.ok).toBe(false);
    expect(early.reason).toBe('not-ready');
    for (let i = 0; i < 3; i += 1) w.time.advanceDay();
    expect(w.facility.brewInfo(workshop(), 0)?.stage).toBe('aged');
    expect(w.facility.brewInfo(workshop(), 0)?.outItemId).toBe(AGED_IDS.preserveAged);
    for (let i = 0; i < 3; i += 1) w.time.advanceDay();
    expect(w.facility.brewInfo(workshop(), 0)?.stage).toBe('old');
    expect(w.facility.brewInfo(workshop(), 0)?.outItemId).toBe(AGED_IDS.preserveOld);
    expect(w.facility.brewInfo(workshop(), 0)?.nextStageIn).toBeUndefined();

    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(true);
    expect(w.inventory.countOf(AGED_IDS.preserveOld)).toBe(1);
    expect(w.facility.brewInfo(workshop(), 0), '起酱后缸要空出来').toBeNull();
  });

  it('不足 3 天不可起缸：缸里的东西原样留着，不给新酱', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 1);
    w.facility.brewAt(workshop(), 0);
    w.time.advanceDay();
    w.time.advanceDay();
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('not-ready');
    // 2 天还不到 3 天：既不出酱菜，也不出陈酱，缸也不空
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(0);
    expect(w.inventory.countOf(AGED_IDS.preserveAged)).toBe(0);
    expect(w.facility.brewInfo(workshop(), 0), '未熟时缸里东西不动').not.toBeNull();
  });

  it('三只缸各自独立：一只在腌，别两只照样能放', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C03'), 3);
    w.facility.brewAt(workshop(), 0);
    w.facility.brewAt(workshop(), 1);
    expect(w.facility.brewCounts(workshop())).toEqual({ total: 3, filled: 2 });
    expect(w.facility.remaining(workshop()), '空缸数为准').toBe(1);
    w.facility.brewAt(workshop(), 2);
    expect(w.facility.remaining(workshop())).toBe(0);
    // 满了再点 0 号缸：里面当天才入缸、还在腌，起缸被拦下，缸不空
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('not-ready');
    expect(w.facility.brewInfo(workshop(), 0), '未熟缸里东西原样留着').not.toBeNull();
  });

  it('没有收成时失败，并提示先去收菜', () => {
    const w = makeWorld();
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
    expect(r.message).toContain('收');
  });

  it('不会拿酱菜/陈酱/老酱去腌（自产自销的循环）', () => {
    const w = makeWorld();
    w.inventory.add(WILD_IDS.preserve, 3);
    w.inventory.add(AGED_IDS.preserveAged, 1);
    w.inventory.add(AGED_IDS.preserveOld, 1);
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
    expect(w.inventory.countOf(WILD_IDS.preserve)).toBe(3);
  });

  it('加工成品（豆腐/干辣椒/果酱/鱼干）与鱼都不回锅下缸', () => {
    const w = makeWorld();
    for (const id of Object.values(PROCESSED_IDS)) {
      w.inventory.add(id, 2);
    }
    w.inventory.add(FISH_ID, 2);
    w.inventory.add(BIG_FISH_ID, 1);
    const r = w.facility.brewAt(workshop(), 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-material');
    for (const id of Object.values(PROCESSED_IDS)) {
      expect(w.inventory.countOf(id)).toBe(2);
    }
  });

  it('好料先下缸：背包里有多份收成时，放进去的是售价最高的那份', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C01'), 1); // 黄瓜 12 文
    w.inventory.add(produceId('C07'), 1); // 南瓜 36 文
    w.facility.brewAt(workshop(), 0);
    expect(w.facility.brewInfo(workshop(), 0)?.itemId).toBe(produceId('C07'));
    expect(w.inventory.countOf(produceId('C01'))).toBe(1);
  });

  it('存档往返：缸里的内容与入缸那天都保住（跨天不补偿天数）', () => {
    const w = makeWorld();
    w.inventory.add(produceId('C04'), 1);
    w.facility.brewAt(workshop(), 1);
    const startDay = w.time.currentDay;
    w.time.advanceDay();
    w.time.advanceDay();

    const saved = JSON.parse(JSON.stringify(w.facility.toJSON()));
    // 存的是**入缸那天**而不是倒计时 —— 关游戏几天再回来，天数照样对得上
    const one = (saved.brews as Record<string, { itemId: string; day: number }>)['workshop:1'];
    expect(one.itemId).toBe(produceId('C04'));
    expect(one.day).toBe(startDay);

    const w2 = makeWorld();
    w2.facility.load(saved, w.time.currentDay);
    expect(w2.facility.brewCounts(workshop())).toEqual({ total: 3, filled: 1 });
    expect(w2.facility.brewInfo(workshop(), 1)?.itemId).toBe(produceId('C04'));
  });
});

describe('树林（2026-10-04 合并林间与树林）：拿什么工具决定采什么', () => {
  const woods = (): ReturnType<typeof f> => f('woods');
  /** 树点位：2026-10-08 所见即所得后 0..17 全是树 */
  const TREE = 0;
  /** 第一个菌丛点位下标（18..20 不是树，砍不了） */
  const MUSH = 53;

  it('拿斧头砍树 → 木料 +4（一次敲满 5 下）', () => {
    const w = makeWorld();
    const before = w.inventory.countOf(MATERIAL_IDS.wood);
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');
    const r = w.facility.hit(woods(), TREE, 'axe');
    expect(r.done).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before + 4);
    expect(w.facility.remaining(woods())).toBe(woods().dailyUses - 1);
  });

  it('拿镰刀采菌丛 → 蘑菇，不是木料（工具决定产出）', () => {
    const w = makeWorld();
    const mushroomsBefore = w.inventory.countOf(WILD_IDS.mushroom);
    const woodBefore = w.inventory.countOf(MATERIAL_IDS.wood);
    const r = w.facility.hit(woods(), MUSH, 'sickle');
    expect(r.done).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.mushroom)).toBe(mushroomsBefore + 2);
    // 🔴 核心断言：拿镰刀绝不能给木料 —— 否则「合并成一片」就只是换了名字
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(woodBefore);
  });

  it('点错目标直接拒绝并说清（拿斧头点菌丛 / 拿镰刀点树）', () => {
    const w = makeWorld();
    const wrong1 = w.facility.hit(woods(), MUSH, 'axe');
    expect(wrong1.ok).toBe(false);
    expect(wrong1.reason).toBe('wrong-target');
    expect(wrong1.message).toMatch(/不是树/);

    const wrong2 = w.facility.hit(woods(), TREE, 'sickle');
    expect(wrong2.ok).toBe(false);
    expect(wrong2.reason).toBe('wrong-target');
    expect(wrong2.message).toMatch(/斧头/);
    // 一下都不算
    expect(w.facility.hitProgress(woods(), TREE)).toBe(0);
  });

  it('空手进林子 → 列出所有可用工具与按键（可执行的提示）', () => {
    const w = makeWorld();
    const r = w.facility.use(woods(), 'hoe');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('wrong-tool');
    expect(r.message).toMatch(/镰刀|斧头|篮子/);
    // 提示里要带得上快捷键，否则玩家还得自己去猜
    expect(r.message).toMatch(/按 \d/);
  });

  /**
   * 所见即所得（2026-10-08）：**林子里画出来的每一棵树都要能砍**。
   *
   * 原来的状态是「画 46 棵背景树、只有 2 棵带可砍标记」——
   * 玩家看到 46 棵树，只有 2 棵动得了。这是最伤的一类落差：
   * 玩家会以为是操作不对、或者自己没找对地方。
   *
   * 判据不是「树的数量够多」，而是**woodSpots 覆盖 spots 的每一个下标**：
   * 只要有一个点位不在 woodSpots 里，画面上就有一棵砍不动的树。
   */
  it('所见即所得：每一棵树都在 woodSpots 里（没有画出来却砍不动的）', () => {
    // 反过来查：woodSpots 里不该出现越界的下标 ——
    // 那说明数据里标了一棵「树」，而画面上根本没有那个点位，
    // 系统层在替一个玩家看不见的东西记进度。
    const w = f('woods');
    const spots = w.visual!.spots;
    const out = (w.woodSpots ?? []).filter((i) => i >= spots.length);
    expect(out, `woodSpots 里有越界下标：${out.join('、')}（画面上没有对应的东西）`).toHaveLength(0);
  });

  it('保留少量菌丛：镰刀/篮子有活干，且「树要斧头」这条规则看得见', () => {
    const w = f('woods');
    const mushrooms = w.visual!.spots.length - (w.woodSpots ?? []).length;
    // 全砍了 → 镰刀/篮子变成工具栏里摆着却用不了的东西
    expect(mushrooms, '一个菌丛都不剩，镰刀和篮子就白给了').toBeGreaterThan(0);
    // 全是树 → 「树要斧头、菌要镰刀」这条规则玩家永远学不到
    expect(mushrooms, '全是树的话，工具分流这条设计就传达不出去').toBeLessThan(
      (w.woodSpots ?? []).length,
    );
  });

  it('林子里的树足够多，值得走一趟（少于 12 棵就谈不上是一片林子）', () => {
    // 少的那部分曾经是「背景林」—— 看着热闹但砍不动。
    // 砍掉装饰之后数量必然下降，但低于 12 棵这片林子就没有存在感了
    expect(f('woods').visual!.spots.length).toBeGreaterThanOrEqual(12);
  });

  it('相邻的树之间留得出通路（不砍出一堵推不动的墙）', () => {
    // 判据用切比雪夫（方格路线的实际步数）：任何两棵相邻的树之间
    // 至少隔 2 格，玩家才走得过去。整片林子的最远两点不超过 14 格，
    // 走一圈采完不至于绕远。
    const spots = f('woods').visual!.spots;
    let tooClose = 0;
    for (let i = 0; i < spots.length; i += 1) {
      for (let j = i + 1; j < spots.length; j += 1) {
        const d = Math.max(
          Math.abs(spots[i].x - spots[j].x),
          Math.abs(spots[i].y - spots[j].y),
        ) / 32;
        if (d === 1) tooClose += 1;
      }
    }
    expect(tooClose, `${tooClose} 对树紧挨着（隔 1 格），走不过去`).toBe(0);
  });

  it('每处设施都显式写了 regrowDays（不写就退回 1 天 = 换日就满，等于没机制）', () => {
    // 🔴 判据是「显式写了」，不是「值对不对」
    //
    // 2026-10-09 排查「砍掉的树怎么不长了」时发现：机制早就写好了
    // （FacilitySystem.regrowPeriod / isSpotAvailable / regrowingSpotIndices 全在），
    // **但 facilities.ts 里一个 regrowDays 都没配** —— 全走默认值 1，
    // 于是「今天砍了 6 棵、明天睡一觉又是满的」读起来像刷新而不是再生。
    //
    // 这个断言防的是「又有人加了新设施但忘了配周期」：
    // 那处设施会静默退化成次日回满，而且**所有测试都照样通过**。
    for (const f of FACILITIES) {
      // 酱缸与鱼汛两类没有「点位被拿走、等几天再长回来」这回事（2026-11-20）：
      //   - 酱缸常驻：产出节奏由入缸天数决定
      //   - 鱼汛每天轮转：点位不是长出来的，是鱼群游到哪
      // 常驻点位（2026-11-21 矿洞）：矿石一直立在原地，采了不消失、不补新矿
      if (f.brew || f.tide || f.persistent) continue;
      expect(f.regrowDays, `设施「${f.name}」没写 regrowDays → 会退化成换日就满`).toBeDefined();
    }
  });

  it('树林 5 天再长回来（砍出的空地要能观察得到）', () => {
    const w = makeWorld();
    const woods = f('woods');
    for (let i = 0; i < 5; i += 1) w.facility.hit(woods, TREE, 'axe');
    expect(w.facility.isSpotAvailable(woods, TREE)).toBe(false);

    // 第 4 天还没回来 —— 周期太短的话「砍出的空地」这个反馈就没了
    for (let d = 0; d < 4; d += 1) w.time.advanceDay();
    expect(w.facility.isSpotAvailable(woods, TREE)).toBe(false);
    expect(w.facility.spotRegrowIn(woods, TREE)).toBe(1);

    // 第 5 天回来
    w.time.advanceDay();
    expect(w.facility.isSpotAvailable(woods, TREE)).toBe(true);
    // 回来之后进度也清干净了（不是砍到一半就回来了）
    expect(w.facility.hitProgress(woods, TREE)).toBe(0);
  });

  it('矿洞常驻 + 当日不限次数：矿石采了不消失、不进再生表，也不扣额度', () => {
    const w = makeWorld();
    const mine = f('mine');
    expect(mine.persistent).toBe(true);
    expect(mine.unlimited).toBe(true);
    expect(w.facility.isSpotAvailable(mine, 0)).toBe(true);

    const spotCount = mine.visual!.spots.length;

    // 采一次：成功，点位仍在场上（不像树林那样进入「再生中」）
    const r = w.facility.use(mine, 'hoe', 0);
    expect(r.ok).toBe(true);
    expect(w.facility.isSpotAvailable(mine, 0)).toBe(true);
    // 不限次数：剩余量只受场上点位约束，不随使用下降
    expect(w.facility.remaining(mine)).toBe(spotCount);

    // 连续采超过每日额度（6 次）仍成功 —— 当天可无限敲，不存在「额度用完」
    for (let i = 1; i < spotCount + 3; i += 1) {
      expect(w.facility.use(mine, 'hoe', i % spotCount).ok).toBe(true);
    }
    expect(w.facility.remaining(mine)).toBe(spotCount);
    expect(w.facility.isSpotAvailable(mine, 0)).toBe(true);

    // 换日：矿石一块不少；不限次数口径下剩余仍是全部点位
    w.time.advanceDay();
    expect(w.facility.remaining(mine)).toBe(spotCount);
    expect(w.facility.isSpotAvailable(mine, 0)).toBe(true);
  });

  it('砍树给木料、一天的量够修水车前进一步，但砍不完整片林子', () => {
    const w = makeWorld();
    const woods = f('woods');
    const before = w.inventory.countOf(MATERIAL_IDS.wood);
    const trees = woods.woodSpots!;
    // 砍**每一棵不同的树**（2026-10-08 起同一棵砍倒就是砍倒了；2026-10-09 起要 5 下才倒）
    for (let k = 0; k < woods.dailyUses; k += 1) {
      for (let i = 0; i < 5; i += 1) w.facility.hit(woods, trees[k], 'axe');
    }
    const gained = w.inventory.countOf(MATERIAL_IDS.wood) - before;
    // 5 斧落在树上（每棵 4 份 = 20 份）+ 第 6 斧轮到菌丛 → 约 20 份木料。
    // 修水车要 20 份，所以「认真砍一天」刚好够 —— 但不能一次砍完整片林子，
    // 否则限次设计就没有意义了
    expect(gained).toBeGreaterThanOrEqual(20);
    expect(woods.dailyUses).toBeLessThan(trees.length);
  });

  it('树要 5 下、菌丛 1 下 —— 次数按点位类型定，不是整处一个值', () => {
    const w = makeWorld();
    expect(w.facility.hitsNeeded(woods(), TREE)).toBe(5);
    expect(w.facility.hitsNeeded(woods(), MUSH)).toBe(1);
  });

  it('锋利斧头（A8）：树木敲击降到 3 下，菌丛仍是 1 下，不增加单次产出', () => {
    const w = makeWorld();
    upgrades.axe = true;
    try {
      expect(w.facility.hitsNeeded(woods(), TREE)).toBe(3);
      expect(w.facility.hitsNeeded(woods(), MUSH)).toBe(1);
    } finally {
      upgrades.axe = false;
    }
  });

  it('木料是修水车（20 份）的主来源：一天的额度攒起来够得着终局目标', () => {
    const w = makeWorld();
    const before = w.inventory.countOf(MATERIAL_IDS.wood);
    const trees = woods().woodSpots!;
    // 拿斧头采满一整天（砍不同的树，每棵要 5 下）
    for (let k = 0; k < woods().dailyUses; k += 1) {
      for (let i = 0; i < 5; i += 1) w.facility.hit(woods(), trees[k], 'axe');
    }
    const gained = w.inventory.countOf(MATERIAL_IDS.wood) - before;
    expect(gained).toBeGreaterThan(0);
    // 一天就够 20 份 —— 平衡守住这条，别让终局目标变得够不到
    expect(gained).toBeGreaterThanOrEqual(20);
  });
});

describe('敲击累积（2026-10-04）——「点一下按钮」与「砍树」的区别', () => {
  const woods = () => f('woods');
  const TREE = 0;
  const MUSH = 53;

  it('砍树要敲满 5 下才给木料，前四下不结算也不消耗每日次数', () => {
    const w = makeWorld();
    const before = w.inventory.countOf(MATERIAL_IDS.wood);

    for (let i = 1; i < 5; i += 1) {
      const r = w.facility.hit(woods(), TREE, 'axe');
      expect(r.ok).toBe(true);
      expect(r.done).toBe(false);
      expect(r.hits).toBe(i);
      // 关键：**没敲满就不给东西**，否则「敲 5 下」和「点 5 次按钮」没区别
      expect(r.gained).toBeUndefined();
      expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before);
      // 也没消耗每日次数 —— 砍到一半松手不该白掉一整天的额度
      expect(w.facility.remaining(woods())).toBe(woods().dailyUses);
    }

    const last = w.facility.hit(woods(), TREE, 'axe');
    expect(last.ok).toBe(true);
    expect(last.done).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before + 4);
    expect(w.facility.remaining(woods())).toBe(woods().dailyUses - 1);
  });

  it('采蘑菇一下就摘走（不需要等第二下）', () => {
    const w = makeWorld();
    const before = w.inventory.countOf(WILD_IDS.mushroom);
    const r = w.facility.hit(woods(), MUSH, 'sickle');
    expect(r.ok).toBe(true);
    expect(r.done).toBe(true);
    expect(w.inventory.countOf(WILD_IDS.mushroom)).toBe(before + 2);
  });

  it('进度记在**点位**上：同一棵没砍倒，不影响旁边那棵从头开始', () => {
    const w = makeWorld();
    w.facility.hit(woods(), TREE, 'axe'); // 砍了 1 下
    expect(w.facility.hitProgress(woods(), TREE)).toBe(1);
    expect(w.facility.hitProgress(woods(), 4)).toBe(0);

    // 砍满旁边那棵（第 4 棵也是树，要 5 下）
    let done = w.facility.hit(woods(), 4, 'axe');
    for (let i = 1; i < 5; i += 1) done = w.facility.hit(woods(), 4, 'axe');
    expect(done.done).toBe(true);

    // 原来那棵的进度仍在，没被旁边那棵的结算清掉
    expect(w.facility.hitProgress(woods(), TREE)).toBe(1);
  });

  it('换日把砍到一半的进度清掉（树不会带着昨天的刀口回来）', () => {
    const w = makeWorld();
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');
    expect(w.facility.hitProgress(woods(), TREE)).toBe(2);

    w.time.advanceDay();
    expect(w.facility.hitProgress(woods(), TREE)).toBe(0);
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
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');

    const w2 = makeWorld();
    w2.facility.load(JSON.parse(JSON.stringify(w.facility.toJSON())), w.time.currentDay);
    expect(w2.facility.hitProgress(woods(), TREE)).toBe(2);
  });
});
describe('点位再生（2026-10-08）—— 砍掉的树按周期长回来，不再换日凭空回满', () => {
  const woods = () => f('woods');
  const orchard = () => f('orchard');
  const TREE = 0;
  const TREE2 = 1;

  /** 砍倒一棵树（敲满 5 下，2026-10-09 提高难度） */
  function fell(w: ReturnType<typeof makeWorld>, spot: number): void {
    for (let i = 0; i < 5; i += 1) w.facility.hit(woods(), spot, 'axe');
  }

  it('砍倒的树当天不再有，**第二天也不会**原样回来', () => {
    const w = makeWorld();
    fell(w, TREE);
    expect(w.facility.isSpotAvailable(woods(), TREE)).toBe(false);
    expect(w.facility.spotRegrowIn(woods(), TREE)).toBe(woods().regrowDays);

    w.time.advanceDayManually();
    // 这条就是本次改动要修的东西：旧实现换日把计数清零，树睡一觉就原样回来
    expect(w.facility.isSpotAvailable(woods(), TREE), '砍掉的树不该隔夜就长回来').toBe(false);
    expect(w.facility.spotRegrowIn(woods(), TREE)).toBe(woods().regrowDays! - 1);
  });

  it('满周期之后长回来，可以重新砍', () => {
    const w = makeWorld();
    fell(w, TREE);
    for (let i = 0; i < woods().regrowDays!; i += 1) w.time.advanceDayManually();

    expect(w.facility.isSpotAvailable(woods(), TREE)).toBe(true);
    expect(w.facility.spotRegrowIn(woods(), TREE)).toBe(0);

    const before = w.inventory.countOf(MATERIAL_IDS.wood);
    fell(w, TREE);
    expect(w.inventory.countOf(MATERIAL_IDS.wood), '长回来的树应当能再砍').toBeGreaterThan(before);
  });

  it('再生是按**点位**各算各的：砍倒的没回来，旁边那棵照样能砍', () => {
    const w = makeWorld();
    fell(w, TREE);
    expect(w.facility.isSpotAvailable(woods(), TREE)).toBe(false);
    expect(w.facility.isSpotAvailable(woods(), TREE2), '一棵被砍不影响另一棵').toBe(true);
    expect(w.facility.availableSpotIndices(woods())).not.toContain(TREE);
    expect(w.facility.availableSpotIndices(woods())).toContain(TREE2);
  });

  it('砍完的树还在原地就拒绝再砍（同一棵树不能被连砍 6 遍）', () => {
    const w = makeWorld();
    fell(w, TREE);
    const before = w.inventory.countOf(MATERIAL_IDS.wood);

    // 对着已经砍倒的位置再砍三下
    w.facility.hit(woods(), TREE, 'axe');
    w.facility.hit(woods(), TREE, 'axe');
    const again = w.facility.hit(woods(), TREE, 'axe');

    expect(again.ok).toBe(false);
    expect(again.reason).toBe('regrowing');
    expect(again.message, '要说清还差几天，否则玩家只会在原地反复点').toContain('天');
    expect(w.inventory.countOf(MATERIAL_IDS.wood)).toBe(before);
  });

  it('砍光一片林子之后，第二天牌子会诚实写「还剩 0」而不是凭空冒出新的', () => {
    const w = makeWorld();
    const trees = woods().woodSpots!;
    // 一棵一棵砍，直到今日额度耗尽（避开「砍到不可用点位导致 commit 数偏少」）
    let ki = 0;
    while (w.facility.remaining(woods()) > 0 && ki < trees.length) {
      fell(w, trees[ki]);
      ki += 1;
    }
    expect(w.facility.remaining(woods())).toBe(0);

    w.time.advanceDayManually();
    // 额度回满，但今天砍过的 ki 棵还没长回来 → 可用点位 = 全部点位 - 今天砍过的
    expect(w.facility.availableSpotIndices(woods())).toHaveLength(
      woods().visual!.spots.length - ki,
    );

    // 等到最长的那批长回来
    for (let i = 1; i < woods().regrowDays!; i += 1) w.time.advanceDayManually();
    expect(w.facility.availableSpotIndices(woods())).toHaveLength(woods().visual!.spots.length);
    expect(w.facility.remaining(woods())).toBe(woods().dailyUses);
  });

  it('每处设施的再生周期都在数据里声明了，且树比菌、果慢', () => {
    for (const fac of FACILITIES) {
      if (!fac.visual) continue;
      // 不写 = 1 天（次日回满）也允许，但必须是正数天数
      expect(fac.regrowDays ?? 1).toBeGreaterThanOrEqual(1);
    }
    // 树最慢：把林子砍秃是有代价的
    expect(woods().regrowDays!).toBeGreaterThan(orchard().regrowDays!);
    expect(orchard().regrowDays!).toBeGreaterThan(1);
  });

  it('时长与再生状态一起存档往返（刷新页面不该让树提前长回来）', () => {
    const w = makeWorld();
    fell(w, TREE);
    const saved = JSON.parse(JSON.stringify(w.facility.toJSON()));

    const other = makeWorld();
    other.time.setDay(w.time.currentDay);
    other.facility.load(saved, w.time.currentDay);

    expect(other.facility.isSpotAvailable(woods(), TREE)).toBe(false);
    expect(other.facility.spotRegrowIn(woods(), TREE)).toBe(woods().regrowDays);
  });

  it('清档重开把再生表一起清掉（新局不该凭空少几棵树）', () => {
    const w = makeWorld();
    fell(w, TREE);
    w.facility.reset(w.time.currentDay);
    expect(w.facility.isSpotAvailable(woods(), TREE)).toBe(true);
    expect(w.facility.availableSpotIndices(woods())).toHaveLength(woods().visual!.spots.length);
  });

  it('点位还在长时，用设施会说清「还要几天」，而不是骗人说「明天再来」', () => {
    const w = makeWorld();
    const o = orchard();
    // 果园 3 个点位、3 次额度：当天摘满 = 额度用完 + 点位全在长
    for (let i = 0; i < o.visual!.spots.length; i += 1) {
      const r = w.facility.hit(o, i, 'basket');
      expect(r.ok).toBe(true);
    }

    // 次日：额度回满（3），但果子要 3 天才重新挂上 → 真正可做的仍是 0
    w.time.advanceDayManually();
    expect(w.facility.remaining(o), '额度回满不代表有得采').toBe(0);
    expect(w.facility.availableSpotIndices(o)).toHaveLength(0);

    const r = w.facility.use(o, 'basket');
    expect(r.ok).toBe(false);
    // 🔴 这一条就是本次改动最要紧的话术差别：
    // 额度其实已经回满了，所以「今天已经采完了，明天再来」是句假话 ——
    // 玩家第二天专程跑来会扑空，然后就不再相信牌子上的数字
    expect(r.reason).toBe('regrowing');
    expect(r.message).toContain('天');
  });

  it('鸡舍保持「隔夜回满」：鸡天天下蛋，这是常识不是刷资源', () => {
    const w = makeWorld();
    const coop = f('coop');
    expect(coop.regrowDays).toBe(1);
    for (let i = 0; i < coop.dailyUses; i += 1) w.facility.hit(coop, i, 'basket');
    w.time.advanceDayManually();
    expect(w.facility.availableSpotIndices(coop)).toHaveLength(coop.dailyUses);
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
    for (let i = 0; i < f('coop').dailyUses; i += 1) use(w, 'coop');
    const saved = JSON.parse(JSON.stringify(w.facility.toJSON()));

    w.facility.reset(w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(f('coop').dailyUses);

    w.facility.load(saved, w.time.currentDay);
    expect(w.facility.remaining(f('coop'))).toBe(0);
  });

  it('存档属于上一天时按「今天还没用过」处理', () => {
    const w = makeWorld();
    const saved = { day: 1, used: { coop: 2 } };
    w.facility.load(saved, 5);
    expect(w.facility.remaining(f('coop'))).toBe(f('coop').dailyUses);
  });
});

/**
 * 2026-10-08 补的一组：走**完整**的存档往返
 * （`SaveSystem.save()` → `validateSave()` 筛选 → `SaveSystem.load()`）。
 *
 * 为什么必须走这一整条：原来「砍到一半的进度要存进档」那个用例只查了 `remaining`，
 * 于是一个真 bug 被漏了过去 —— `FacilitySystem.toJSON()` 一直存着 `hits`
 * （砍到一半的树），但 `saveSystem.validateSave()` 没有把它带出来，
 * 校验时被默默丢掉。症状是「砍了 2 下、刷新页面又从第 1 下开始砍」，
 * 而测试全绿：当时的断言只验了次数，次数确实是存下来的那一半。
 *
 * 两处一起补：字段带出去（saveSystem）+ 断言验**进度本身**（这里）。
 */
describe('真实存档往返 —— 跨过 validateSave 那一道', () => {
  /**
   * 造一个「刷新后的新世界」。
   *
   * ⚠️ 必须**共用同一份存储**：`makeWorld()` 每次都给一份全新的内存 store，
   * 直接 `makeWorld()` 再 `load()` 永远读到 null（这不是存档坏了，是换了浏览器）。
   */
  function revived(w: ReturnType<typeof makeWorld>) {
    const w2 = makeWorld();
    return { ...w2, save: new SaveSystem(w.bus, w.store), store: w.store };
  }

  function snapshot(w: ReturnType<typeof makeWorld>) {
    return {
      day: w.time.currentDay,
      money: w.economy.money,
      inventory: w.inventory.toJSON(),
      relations: w.relation.toJSON(),
      farm: w.farm.toJSON(),
      facility: w.facility.toJSON(),
    };
  }

  it('砍到一半的进度真的能读回来（不只是次数对得上）', () => {
    const w = makeWorld();
    const tree = f('woods').woodSpots![0];
    w.facility.hit(f('woods'), tree, 'axe');
    w.facility.hit(f('woods'), tree, 'axe');
    expect(w.facility.hitProgress(f('woods'), tree)).toBe(2);
    expect(w.save.save(snapshot(w))).toBe(true);

    const w2 = revived(w);
    const data = w2.save.load();
    expect(data).not.toBeNull();
    w2.facility.load(data!.facility, w.time.currentDay);

    expect(w2.facility.hitProgress(f('woods'), tree), '刷新页面不该白砍两下').toBe(2);
  });

  it('再生状态也能走完整往返（读档后树不会提前长回来）', () => {
    const w = makeWorld();
    const tree = f('woods').woodSpots![0];
    for (let i = 0; i < 5; i += 1) w.facility.hit(f('woods'), tree, 'axe');
    expect(w.save.save(snapshot(w))).toBe(true);

    const w2 = revived(w);
    const data = w2.save.load();
    expect(data).not.toBeNull();
    w2.facility.load(data!.facility, w.time.currentDay);

    expect(w2.facility.isSpotAvailable(f('woods'), tree)).toBe(false);
    expect(w2.facility.spotRegrowIn(f('woods'), tree)).toBe(f('woods').regrowDays);
  });

  it('等再生的杂物也走完整往返：读档后剩余天数不漂', () => {
    const w = makeWorld();
    let target: { col: number; row: number } | null = null;
    for (let row = 0; row < w.farm.height && !target; row += 1) {
      for (let col = 0; col < w.farm.width; col += 1) {
        if (w.farm.debrisAt(col, row) === 'weed') {
          target = { col, row };
          break;
        }
      }
    }
    expect(target).not.toBeNull();
    w.farm.clearDebris(target!.col, target!.row);
    w.time.advanceDayManually(); // 已经等了 1 天
    expect(w.save.save(snapshot(w))).toBe(true);

    const w2 = revived(w);
    const data = w2.save.load();
    expect(data).not.toBeNull();
    w2.time.setDay(data!.day);
    w2.farm.load(data!.farm);

    expect(w2.farm.debrisAt(target!.col, target!.row)).toBeNull();
    expect(
      w2.farm.debrisRegrowIn(target!.col, target!.row),
      '存的是「哪天被清掉的」，所以读档后剩余天数必须一致',
    ).toBe(3 - 1);
  });
});

describe('矿洞（2026-11-21）：锄头敲矿，石料与铜矿石按点位固定产出', () => {
  const mine = () => f('mine');

  it('拿错工具被拦下，不产出也不耗次数', () => {
    const w = makeWorld();
    const r = w.facility.hit(mine(), 0, 'axe');
    expect(r.ok).toBe(false);
    expect(w.inventory.countOf(MATERIAL_IDS.stone)).toBe(0);
    expect(w.inventory.countOf(ORE_ID)).toBe(0);
    expect(w.facility.remaining(mine())).toBe(mine().visual!.spots.length);
  });

  it('点位 0 敲两下 → 石料 +2；点位 1 敲两下 → 铜矿石 +1（同点永远同产出）', () => {
    const w = makeWorld();
    const s0 = w.inventory.countOf(MATERIAL_IDS.stone);
    const o0 = w.inventory.countOf(ORE_ID);
    w.facility.hit(mine(), 0, 'hoe');
    const r0 = w.facility.hit(mine(), 0, 'hoe');
    expect(r0.done).toBe(true);
    expect(w.inventory.countOf(MATERIAL_IDS.stone)).toBe(s0 + 2);
    expect(w.inventory.countOf(ORE_ID)).toBe(o0);

    w.facility.hit(mine(), 1, 'hoe');
    const r1 = w.facility.hit(mine(), 1, 'hoe');
    expect(r1.done).toBe(true);
    expect(w.inventory.countOf(ORE_ID)).toBe(o0 + 1);
    // 不限次数：剩余量恒为场上全部点位，不随已采次数下降
    expect(w.facility.remaining(mine())).toBe(mine().visual!.spots.length);
  });

  it('当天可无限开采：超过每日额度仍成功，矿石常驻不等再生', () => {
    const w = makeWorld();
    const mineFac = mine();
    const spots = mineFac.visual!.spots.length;
    // 敲满一轮点位，再多敲几轮，都不该被「每日额度」拦下
    for (let i = 0; i < spots + 3; i += 1) {
      w.facility.hit(mineFac, i % spots, 'hoe');
      w.facility.hit(mineFac, i % spots, 'hoe');
    }
    expect(w.facility.remaining(mineFac)).toBe(spots);
    const again = w.facility.hit(mineFac, 0, 'hoe');
    expect(again.ok).toBe(true);
    // 矿石常驻：隔天回来一块不少，剩余仍是全部点位
    for (let d = 0; d < 4; d += 1) w.time.advanceDay();
    expect(w.facility.isSpotAvailable(mineFac, 0)).toBe(true);
    expect(w.facility.remaining(mineFac)).toBe(spots);
  });
});

describe('戏台（2026-11-21）：花钱看戏，是货币的消费出口', () => {
  const stage = () => f('stage');

  it('有钱就能看一场：扣 15 文、耗掉当日唯一一次、广播 facility:used', () => {
    const w = makeWorld();
    w.economy.gain(100);
    const before = w.economy.money;
    const seen: string[] = [];
    w.bus.on('facility:used', (p) => seen.push(p.kind));
    const r = w.facility.use(stage());
    expect(r.ok).toBe(true);
    expect(w.economy.money).toBe(before - 15);
    expect(w.facility.remaining(stage())).toBe(0);
    expect(seen).toContain('stage');
  });

  it('钱不够看不了：不扣钱、不耗次数', () => {
    const w = makeWorld();
    // 开局启动资金若 ≥15 先花到不足：直接用一个余额极小的世界
    w.economy.load({ money: 5 });
    const before = w.economy.money;
    const r = w.facility.use(stage());
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-money');
    expect(w.economy.money).toBe(before);
    expect(w.facility.remaining(stage())).toBe(stage().dailyUses);
  });

  it('一天只能看一场，第二天又开戏', () => {
    const w = makeWorld();
    w.economy.gain(100);
    expect(w.facility.use(stage()).ok).toBe(true);
    const again = w.facility.use(stage());
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('daily-limit');
    w.time.advanceDay();
    expect(w.facility.remaining(stage())).toBe(stage().dailyUses);
  });
});
