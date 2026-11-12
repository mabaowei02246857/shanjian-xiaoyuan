import type { EventBus } from '../bus';
import { FACILITIES, type Facility } from '../data/facilities';
import { FISH_ID, ITEM_BY_ID, MATERIAL_IDS, PROCESSED_IDS, WILD_IDS } from '../data/items';
import { daysUntilRegrown, hasRegrown } from '../data/regrow';
import { TOOLS_BY_ID, toolHotkey, type ToolId } from '../data/tools';
import type { ToolUpgrades } from './craftSystem';
import type { InventorySystem } from './inventorySystem';
import type { TimeSystem } from './timeSystem';

/**
 * 东侧六处设施的结算 —— 果园 / 鸡舍 / 晒场 / 林间 / 集市 / 渡口。
 *
 * 需求原话是「新添加的建筑要有具体的实际的用途，不能只是摆设」。这里落的就是那个用途：
 * 六处都能真的换来东西或钱，且**每天有次数上限** ——
 * 无上限的免费产出会把经济系统直接压垮，玩家也就不再需要种地了。
 *
 * 三条设计纪律：
 *   1. **每日限次**，次日（time:changed 换日）重置；
 *   2. **复用既有系统**：产出走 inventory.add、卖出走 economy.sell，
 *      不新建第二条交易或存储路径；
 *   3. **失败要给可执行的提示**（「需要鱼饵，去村里找小满买」），
 *      而不是一句「不能这样做」。
 *
 * 本模块不依赖 Phaser，可在 Node 下单测。
 */

/** 一次交互的结果，界面直接拿去显示，不必再拼文案 */
export interface FacilityUseResult {
  ok: boolean;
  /** 失败原因（成功时为 undefined） */
  reason?: string;
  /** 给玩家看的一句话 */
  message: string;
  /** 本次获得的物品 */
  gained?: { itemId: string; qty: number };
  /** 本次卖出的钱（集市） */
  earned?: number;
  /**
   * 本次拿走的是哪个点位（有的话）。
   * `hit()` 用它把「这个点位哪天被拿走的」记进再生表 ——
   * 结算发生在 gather/craft 深处，只有它能告诉我们动的是哪一个。
   */
  spotIndex?: number;
}

/** 存档用的一天快照 */
interface FacilitySave {
  day: number;
  used: Record<string, number>;
  /** 「某处设施第几个点位已经敲了几下」—— 砍树砍到一半也算进度，2026-10-04 */
  hits?: Record<string, number>;
  /**
   * 「某处设施第几个点位**第几天被拿走的**」，2026-10-08 新增。
   * 缺省 = 没有点位在等再生（旧档如此，读进来就是一整片完整的林子）。
   */
  regrow?: Record<string, number>;
}

/** 敲一下产出物的结果 */
export interface FacilityHitResult {
  /** 这一下有没有被接受（工具对、有次数、没点错） */
  ok: boolean;
  reason?: string;
  message: string;
  /** 这个点位总共要敲几下 */
  needed: number;
  /** 已经敲了几下 */
  hits: number;
  /** 这一下是否把它敲掉了（没敲掉时不结算产出） */
  done: boolean;
  gained?: { itemId: string; qty: number };
}

export class FacilitySystem {
  /** 当日各设施已用次数 */
  private used = new Map<string, number>();
  /** 「设施id:点位序号」→ 已敲几下。砍树砍一半要记住，见 hit() */
  private hitCounts = new Map<string, number>();
  /**
   * 「设施id:点位序号」→ **第几天被拿走的**（2026-10-08）。
   *
   * 这是「换日立刻全满」改成**真再生**的关键：被拿走的点位不再于次日
   * 无条件复活，而是要等满自己那处设施的再生周期（见 facilities.ts 的
   * regrowDays）。存的是**日期**而不是倒计时 —— 读档后不必做任何补偿，
   * 玩家关掉游戏几天再回来，该长回来的正好长回来。
   */
  private regrow = new Map<string, number>();
  /** 这份计数属于哪一天 —— 读档跨天时要作废 */
  private usedDay: number;

  constructor(
    private readonly bus: EventBus,
    private readonly time: TimeSystem,
    private readonly inventory: InventorySystem,
    /** 工具升级状态由编排层持有（要随存档往返），这里只读引用；不传 = 全部未升级 */
    private readonly upgrades?: ToolUpgrades,
  ) {
    this.usedDay = time.currentDay;

    // 换日即重置**当日次数**（这是「今天还能做几次」的含义，必须每天清零）。
    // 但**点位不跟着清零** —— 它们的复活由 regrowDays 决定，
    // 清零会把「砍完的树睡一觉就长回来」这个老毛病原样带回来。
    // 订阅 time:changed 而不是在交互时比对日期：自动计时与手动「下一天」
    // 两条推进路径都会广播它，一处订阅覆盖两条路径
    bus.on('time:changed', (p) => {
      if (p.day !== this.usedDay) {
        this.usedDay = p.day;
        this.used.clear();
        this.hitCounts.clear();
      }
    });
  }

  // -------------------------------------------------------------------------
  // 点位再生（2026-10-08）
  // -------------------------------------------------------------------------

  /** 这处设施有多少个「看得见的产出物」点位 */
  private spotCount(f: Facility): number {
    return f.visual?.spots.length ?? f.dailyUses;
  }

  /** 再生周期：不写 = 1 天（次日回满，即原先的行为） */
  private regrowPeriod(f: Facility): number {
    return Math.max(1, f.regrowDays ?? 1);
  }

  private spotKey(f: Facility, i: number): string {
    return `${f.id}:${i}`;
  }

  /**
   * 第 i 个点位此刻在不在场上（在 = 可以采/砍）。
   * 没被拿走过、或已经等满再生周期的，都在。
   */
  isSpotAvailable(f: Facility, i: number): boolean {
    const clearedDay = this.regrow.get(this.spotKey(f, i));
    if (clearedDay === undefined) return true;
    return hasRegrown(clearedDay, this.regrowPeriod(f), this.time.currentDay);
  }

  /** 这个点位还要几个游戏日才回来（0 = 已经回来了） */
  spotRegrowIn(f: Facility, i: number): number {
    const clearedDay = this.regrow.get(this.spotKey(f, i));
    if (clearedDay === undefined) return 0;
    return daysUntilRegrown(clearedDay, this.regrowPeriod(f), this.time.currentDay);
  }

  /** 此刻在场上、可以采的点位序号 */
  availableSpotIndices(f: Facility): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.spotCount(f); i += 1) {
      if (this.isSpotAvailable(f, i)) out.push(i);
    }
    return out;
  }

  /** 此刻**不在**场上、正在长的点位序号（界面用它保持这些对象隐藏） */
  regrowingSpotIndices(f: Facility): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.spotCount(f); i += 1) {
      if (!this.isSpotAvailable(f, i)) out.push(i);
    }
    return out;
  }

  /**
   * 今天还剩几次。
   *
   * 取两个上限的较小者：
   *   - **当日额度** `dailyUses`（今天最多做几次）；
   *   - **场上还有几个点位**（砍完的树没长回来，今天就是没得砍）。
   *
   * 这正是「真再生」带来的变化：砍光整片林子之后，第二天牌子会诚实地
   * 写「今日 0/6」，而不是凭空又冒出 6 棵 —— 玩家据此知道**要等**。
   */
  remaining(f: Facility): number {
    const byQuota = Math.max(0, f.dailyUses - (this.used.get(f.id) ?? 0));
    const bySpots = this.availableSpotIndices(f).length;
    return Math.max(0, Math.min(byQuota, bySpots));
  }

  /** 玩家所在格附近可交互的设施（取切比雪夫距离最近的一处） */
  at(x: number, y: number): Facility | undefined {
    let best: Facility | undefined;
    let bestD = Infinity;
    for (const f of FACILITIES) {
      const d = Math.max(Math.abs(f.x - x), Math.abs(f.y - y));
      if (d <= f.radius && d < bestD) {
        best = f;
        bestD = d;
      }
    }
    return best;
  }

  /** 今天的全部设施状态（界面与测试读它） */
  status(): Array<{ id: string; name: string; remaining: number; dailyUses: number; verb: string }> {
    return FACILITIES.map((f) => ({
      id: f.id,
      name: f.name,
      remaining: this.remaining(f),
      dailyUses: f.dailyUses,
      verb: f.verb,
    }));
  }

  /**
   * 使用一处设施。
   *
   * 所有失败路径都返回 ok=false 且**不产生任何副作用** ——
   * 「点一下扣了东西却没给结果」是这类交互最容易被骂的地方，
   * 因此校验全部前置，结算放到最后。
   *
   * @param heldTool 当前手持的工具。由场景层传入而不是让系统自己去问 ——
   *                 「玩家手里拿着什么」是场景状态，系统层不该依赖它。
   *                 不传 = 不做工具校验（只在测试里这样用）。
   * @param spotIndex 本次动的是哪个点位（`hit()` 传入）。传入时会在结算成功后
   *                  把该点位记进再生表 —— 这是「砍掉的树什么时候回来」的依据。
   */
  use(f: Facility, heldTool?: ToolId, spotIndex?: number): FacilityUseResult {
    /**
     * 「场上还有没有东西可动」要排在「今天还有没有额度」**之前**（2026-10-08）。
     *
     * 顺序反过来会骗人：砍光一片林子之后，次日额度确实回满了（6/6），
     * 但树一棵都还没长回来 —— 这时若先说「今天已经采完了，明天再来」，
     * 玩家第二天专程跑来照样扑空。**额度回满 ≠ 有得采**，
     * 所以「还在长」这件事必须优先说，并且要说清还差几天。
     */
    if (f.visual && this.availableSpotIndices(f).length === 0) {
      const wait = this.longestRegrowWait(f);
      return {
        ok: false,
        reason: 'regrowing',
        message: `${f.name}被${f.verb}空了 —— 大约 ${wait} 天后重新长起来`,
      };
    }

    if (this.remaining(f) <= 0) {
      return { ok: false, reason: 'daily-limit', message: `${f.name}今天已经${f.verb}过了，明天再来` };
    }

    // 工具前置。与地块操作同一套模型：工具不对，活就干不了，
    // 且提示必须**可执行**（告诉玩家按哪个键换成哪一件），
    // 而不是一句「工具不对」让人自己去猜
    const toolCheck = this.checkTool(f, heldTool);
    if (!toolCheck.ok) return toolCheck;

    // 前置物品（渡口要鱼饵）
    if (f.requires && !this.inventory.has(f.requires.itemId, 1)) {
      return {
        ok: false,
        reason: 'missing-item',
        message: `${f.name}要${f.requires.name} —— 去村里找小满买（5 文一包），或自己用纤维搓`,
      };
    }

    switch (f.action) {
      case 'gather':
        return this.gather(f, heldTool, spotIndex);
      case 'craft':
        return this.craft(f, spotIndex);
      default:
        return { ok: false, reason: 'unknown-action', message: `${f.name}暂时没有可做的事` };
    }
  }

  /** 这处设施里等得最久的那个点位还要几天（用于「大约 N 天后长起来」） */
  private longestRegrowWait(f: Facility): number {
    let max = 0;
    for (const i of this.regrowingSpotIndices(f)) max = Math.max(max, this.spotRegrowIn(f, i));
    return max || this.regrowPeriod(f);
  }

  /**
   * 工具前置校验（2026-10-04 支持多工具）。
   *
   * 合并林间与树林之后，树林**没有单一门槛工具**了：拿镰刀能捡菌、拿斧头能伐木。
   * `tool` 是单值（其余设施仍旧用它），`tools` 是多值 —— 两者都在这张表里声明，
   * 系统层只认「持有没有其中之一」，具体能干什么由 gather() 按工具分流。
   *
   * 失败提示必须**可执行**：列出所有可用的工具与对应按键。
   */
  private checkTool(f: Facility, heldTool?: ToolId): FacilityUseResult {
    const allowed = f.tools ?? (f.tool ? [f.tool] : undefined);
    if (!allowed || allowed.length === 0) {
      return { ok: true, message: '' };
    }
    if (heldTool && allowed.includes(heldTool)) {
      return { ok: true, message: '' };
    }
    const names = allowed.map((t) => `${TOOLS_BY_ID.get(t)?.name ?? t}（按 ${toolHotkey(t)}）`);
    return {
      ok: false,
      reason: 'wrong-tool',
      message: `${f.name}要用${names.join(' 或 ')}`,
    };
  }

  /** 采 / 收 / 拾：产出由**动的是哪一个点位**决定，同工具内轮换 */
  private gather(f: Facility, heldTool?: ToolId, spotIndex?: number): FacilityUseResult {
    const yields = f.yields ?? [];
    if (yields.length === 0) {
      return { ok: false, reason: 'no-yield', message: `${f.name}今天没有可收的东西` };
    }

    // 拿什么工具决定采到什么（合并后的树林）：先把与手中工具不符的产出滤掉，
    // 例如拿斧头就只看得到木料相关的那几项。
    // 这样「斧头 = 木料、镰刀/篮子 = 林间产出」这条规则对玩家是稳定的。
    const holds = (y: { itemId: string }): boolean =>
      !heldTool ||
      (heldTool === 'axe' && y.itemId === MATERIAL_IDS.wood) ||
      (heldTool !== 'axe' && y.itemId !== MATERIAL_IDS.wood);

    const usable = yields.filter(holds);
    const pool = usable.length > 0 ? usable : yields;

    /**
     * 🔴 产出的下标取自**动的是哪个点位**，而不是「今天第几次」。
     *
     * 2026-10-08 修正。原来是 `pool[usedToday % pool.length]`，于是产出
     * 只跟「今天采了几次」有关、跟**采的是哪个东西**完全无关 ——
     * 后果是：站在同一棵树前连砍 6 遍，六遍都会被接受并各给一份木料。
     * 在「点位换日全满」的旧模型下这一点看不出来（反正第二天全回来），
     * 但引入真再生之后它就露出来了：砍倒的树还在原地，却能被反复砍。
     *
     * 改成按点位下标之后，「同一棵树砍倒就是砍倒了」这件事才成立，
     * 而采同一个点位也永远得到同样的东西（第 19 号点永远是 2 份蘑菇）——
     * 对玩家来说这才读得通：**产出是那个东西的属性，不是计数的奇偶**。
     */
    const idx =
      spotIndex !== undefined && spotIndex >= 0
        ? spotIndex
        : // 没有点位的设施（理论上没有：有 visual 的才走 gather）按次数轮换兜底
          (this.used.get(f.id) ?? 0);
    const picked = pool[idx % pool.length];

    if (f.requires) this.inventory.remove(f.requires.itemId, 1);
    const res = this.inventory.add(picked.itemId, picked.qty);
    if (!res.ok) {
      // 背包满：把刚扣掉的鱼饵还回去，不让玩家两头落空
      if (f.requires) this.inventory.add(f.requires.itemId, 1);
      return { ok: false, reason: 'bag-full', message: '背包放不下了 —— 去货郎那儿卖掉一些' };
    }

    this.commit(f, spotIndex);
    const name = ITEM_BY_ID.get(picked.itemId)?.name ?? picked.itemId;
    const tail = f.requires ? `（用了 1 个${f.requires.name}）` : '';
    return {
      ok: true,
      message: `${f.name}${f.verb}：${name} ×${picked.qty}${tail}`,
      gained: { itemId: picked.itemId, qty: picked.qty },
    };
  }

  /** 晒场：一份收成 → 一份酱菜 */
  private craft(f: Facility, spotIndex?: number): FacilityUseResult {
    const rule = f.craft;
    if (!rule) {
      return { ok: false, reason: 'no-rule', message: `${f.name}暂时没有可做的事` };
    }

    // 原料只认未加工的收成：加工成品（酱菜与 A2 豆制品/干货/果酱/鱼干）与鲜鱼不算，
    // 否则会出现成品二次回锅、自产自销的循环
    const processed = new Set<string>([WILD_IDS.preserve, ...Object.values(PROCESSED_IDS)]);
    const raw = this.inventory
      .produces()
      .find((s) => !processed.has(s.itemId) && s.itemId !== FISH_ID);
    if (!raw) {
      return { ok: false, reason: 'no-material', message: `${f.name}要有收成才能腌制 —— 先去收点菜` };
    }

    this.inventory.remove(raw.itemId, 1);
    const res = this.inventory.add(rule.outItemId, rule.outQty);
    if (!res.ok) {
      this.inventory.add(raw.itemId, 1);
      return { ok: false, reason: 'bag-full', message: '背包放不下了 —— 去货郎那儿卖掉一些' };
    }

    this.commit(f, spotIndex);
    const rawName = ITEM_BY_ID.get(raw.itemId)?.name ?? raw.itemId;
    const outName = ITEM_BY_ID.get(rule.outItemId)?.name ?? rule.outItemId;
    return {
      ok: true,
      message: `${f.name}${f.verb}：1 份${rawName} → ${outName} ×${rule.outQty}`,
      gained: { itemId: rule.outItemId, qty: rule.outQty },
    };
  }

  /**
   * 敲一个具体的产出物（2026-10-04）。
   *
   * 替代原来的「按空格 → 次数 −1」：那时不存在「我在对哪个东西下手」这件事，
   * 采果子、收蛋、砍树长得一模一样，都是按一下空格数字变了。
   * 现在玩家**左键点那个东西**，每点一下记一次，敲满 `f.hits` 下它才消失。
   *
   * 敲到一半的进度记在 `hitCounts` 里，**不消耗每日次数** ——
   * 砍了 2 下松手，第二天回来还剩 1 下，这不是设计，是避免玩家因为
   * 一次失误白掉一整天的额度。
   *
   * 失败路径与 use() 一样：不产生任何副作用，且给出可执行的提示。
   */
  hit(f: Facility, spotIndex: number, heldTool?: ToolId): FacilityHitResult {
    const needed = this.hitsNeeded(f, spotIndex);
    const key = `${f.id}:${spotIndex}`;

    // 拿斧头但点的是菌丛（反之亦然）→ 明确说这个点不对，
    // 而不是让玩家敲三下才发现拿错了东西
    const tree = (f.woodSpots ?? []).includes(spotIndex);
    if ((f.woodSpots?.length ?? 0) > 0) {
      if (heldTool === 'axe' && !tree) {
        return {
          ok: false,
          reason: 'wrong-target',
          message: '那不是树 —— 拿镰刀或篮子才能采',
          needed,
          hits: this.hitCounts.get(key) ?? 0,
          done: false,
        };
      }
      if (heldTool && heldTool !== 'axe' && tree) {
        return {
          ok: false,
          reason: 'wrong-target',
          message: '树要用斧头砍（按 7 换）',
          needed,
          hits: this.hitCounts.get(key) ?? 0,
          done: false,
        };
      }
    }

    // 先看今天还有没有次数。这条排在「这个点位在不在」之前：
    // 次数用完时「明天再来」是对的，而若先说「它还在长」，玩家会以为
    // 干等下去就能继续砍 —— 其实是今天没额度了
    if (this.remaining(f) <= 0) {
      return {
        ok: false,
        reason: 'daily-limit',
        message: `${f.name}今天已经${f.verb}完了，明天再来`,
        needed,
        hits: this.hitCounts.get(key) ?? 0,
        done: false,
      };
    }

    // 这个点位还在长（2026-10-08）。和「今天次数用完」是两件不同的事，
    // 所以说的话也不同 —— 它要说清**还差几天**，否则玩家只会在原地反复点。
    // 旧行为是换日无条件复活，这条分支其实是在替掉那个行为。
    if (!this.isSpotAvailable(f, spotIndex)) {
      const wait = this.spotRegrowIn(f, spotIndex);
      return {
        ok: false,
        reason: 'regrowing',
        message: `这里还要 ${wait} 天才长回来`,
        needed,
        hits: 0,
        done: false,
      };
    }

    if (f.tool && f.tool !== heldTool) {
      const name = TOOLS_BY_ID.get(f.tool)?.name ?? f.tool;
      return {
        ok: false,
        reason: 'wrong-tool',
        message: `${f.name}${f.verb}要拿着${name} —— 按 ${toolHotkey(f.tool)} 换过来`,
        needed,
        hits: this.hitCounts.get(key) ?? 0,
        done: false,
      };
    }

    const hits = (this.hitCounts.get(key) ?? 0) + 1;

    // 还没敲满：只有「咚」一下的反馈，不结算
    if (hits < needed) {
      this.hitCounts.set(key, hits);
      this.bus.emit('facility:struck', { facilityId: f.id, spotIndex, hits, needed });
      return {
        ok: true,
        message: '',
        needed,
        hits,
        done: false,
      };
    }

    // 敲满了 → 走一次正常结算。
    // 把点位序号一并传下去：结算成功时要**记下这个具体点位是哪天被拿走的**，
    // 否则「哪个点位在再生」就无从知道（那正是老实现换日全满的原因）
    const r = this.use(f, heldTool, spotIndex);
    if (!r.ok) {
      // use() 失败（例如背包满）→ 这一下不算数，退回敲满前的进度
      this.hitCounts.set(key, needed - 1);
      return { ok: false, reason: r.reason, message: r.message, needed, hits: needed - 1, done: false };
    }
    this.hitCounts.set(key, 0);
    this.bus.emit('facility:struck', { facilityId: f.id, spotIndex, hits: needed, needed });
    return {
      ok: true,
      message: r.message,
      needed,
      hits: needed,
      done: true,
      gained: r.gained,
    };
  }

  /**
   * 这个点位要敲几下（2026-10-04：按点位类型定，不是整处设施一个值）。
   *
   * 合并后的树林里「树敲 3 下、菌丛 1 下」—— 用一个 `hits` 表达不了，
   * 所以从 woodSpots 推。`f.hits` 仍然保留为「整处统一几次」的写法，
   * 单一类型点位的设施仍旧用它。
   */
  hitsNeeded(f: Facility, spotIndex: number): number {
    if ((f.woodSpots?.length ?? 0) > 0) {
      // 树 5 下才倒（2026-10-09 提高难度：防止连点把林子瞬间砍空），菌丛仍是 1 下；
      // 锋利斧头（A8）把树木敲击降到 3 下 —— 只省力气，不增加单次木料产出
      if ((f.woodSpots ?? []).includes(spotIndex)) {
        return this.upgrades?.axe ? 3 : 5;
      }
      return 1;
    }
    return f.hits ?? 1;
  }

  /** 这个点位已经敲到第几下（界面用它画进度） */
  hitProgress(f: Facility, spotIndex: number): number {
    return this.hitCounts.get(`${f.id}:${spotIndex}`) ?? 0;
  }

  /**
   * 记一次使用并广播（埋点靠监听这一个事件，玩法代码里不出现采集调用）。
   *
   * @param spotIndex 动的是哪个点位。给了就**记下拿走的日期**，
   *                  该点位从此进入再生周期（见 isSpotAvailable）
   */
  private commit(f: Facility, spotIndex?: number): void {
    // 菌丛（树林里非 woodSpots 的点位）不占每日额度（2026-10-09）：
    // 用户反馈「明明还有蘑菇却采不了」——根因是砍树把 dailyUses 额度耗光，
    // 蘑菇视觉上还在却点不动。菌丛是「捡」的，看见就能捡；采完照常进再生表。
    const isMushroom =
      (f.woodSpots?.length ?? 0) > 0 &&
      spotIndex !== undefined &&
      !f.woodSpots!.includes(spotIndex);
    const n = (this.used.get(f.id) ?? 0) + (isMushroom ? 0 : 1);
    this.used.set(f.id, n);
    if (spotIndex !== undefined && spotIndex >= 0) {
      this.regrow.set(this.spotKey(f, spotIndex), this.usedDay);
    }
    this.bus.emit('facility:used', { facilityId: f.id, kind: f.kind, used: n, day: this.usedDay });
  }

  /**
   * 清空计数（清档重开用）。
   *
   * **连再生表一起清**：重开一局就是把世界恢复成没人动过的样子，
   * 留着上一次游玩的「哪棵树被砍过」会让新局里凭空少几棵树。
   */
  reset(day = this.time.currentDay): void {
    this.used.clear();
    this.hitCounts.clear();
    this.regrow.clear();
    this.usedDay = day;
  }

  toJSON(): FacilitySave {
    return {
      day: this.usedDay,
      used: Object.fromEntries(this.used),
      hits: Object.fromEntries(this.hitCounts),
      regrow: Object.fromEntries(this.regrow),
    };
  }

  /**
   * 读档。跨天（或旧档没有这段）一律按「今天还没用过」处理。
   *
   * 再生表**不看日期**：它记的是「第几天被拿走的」，本身就是跨天的，
   * 因此无论存档是哪一天的，读回来都对 —— 这正是存日期而不是存倒计时的好处。
   */
  load(data: FacilitySave | undefined, today = this.time.currentDay): void {
    this.used.clear();
    this.hitCounts.clear();
    this.regrow.clear();
    this.usedDay = today;
    if (!data) return;

    // 再生表先恢复：它不受「存档是不是今天的」影响
    for (const [k, day] of Object.entries(data.regrow ?? {})) {
      if (Number.isFinite(day) && day > 0) this.regrow.set(k, day);
    }

    if (data.day !== today) return;
    for (const [id, n] of Object.entries(data.used ?? {})) {
      if (Number.isFinite(n) && n > 0) this.used.set(id, n);
    }
    for (const [k, n] of Object.entries(data.hits ?? {})) {
      if (Number.isFinite(n) && n > 0) this.hitCounts.set(k, n);
    }
  }
}
