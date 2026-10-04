import type { EventBus } from '../bus';
import { FACILITIES, type Facility } from '../data/facilities';
import { ITEM_BY_ID, WILD_IDS } from '../data/items';
import { TOOLS_BY_ID, toolHotkey, type ToolId } from '../data/tools';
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
}

/** 存档用的一天快照 */
interface FacilitySave {
  day: number;
  used: Record<string, number>;
  /** 「某处设施第几个点位已经敲了几下」—— 砍树砍到一半也算进度，2026-10-04 */
  hits?: Record<string, number>;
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
  /** 这份计数属于哪一天 —— 读档跨天时要作废 */
  private usedDay: number;

  constructor(
    private readonly bus: EventBus,
    private readonly time: TimeSystem,
    private readonly inventory: InventorySystem,
  ) {
    this.usedDay = time.currentDay;

    // 换日即重置。订阅 time:changed 而不是在交互时比对日期：
    // 自动计时与手动「下一天」两条推进路径都会广播它，一处订阅覆盖两条路径
    bus.on('time:changed', (p) => {
      if (p.day !== this.usedDay) {
        this.usedDay = p.day;
        this.used.clear();
        this.hitCounts.clear();
      }
    });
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

  /** 今天还剩几次 */
  remaining(f: Facility): number {
    return Math.max(0, f.dailyUses - (this.used.get(f.id) ?? 0));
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
   */
  use(f: Facility, heldTool?: ToolId): FacilityUseResult {
    if (this.remaining(f) <= 0) {
      return { ok: false, reason: 'daily-limit', message: `${f.name}今天已经${f.verb}过了，明天再来` };
    }

    // 工具前置。与地块操作同一套模型：工具不对，活就干不了，
    // 且提示必须**可执行**（告诉玩家按哪个键换成哪一件），
    // 而不是一句「工具不对」让人自己去猜
    if (f.tool && f.tool !== heldTool) {
      const name = TOOLS_BY_ID.get(f.tool)?.name ?? f.tool;
      return {
        ok: false,
        reason: 'wrong-tool',
        message: `${f.name}${f.verb}要拿着${name} —— 按 ${toolHotkey(f.tool)} 换过来`,
      };
    }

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
        return this.gather(f);
      case 'craft':
        return this.craft(f);
      default:
        return { ok: false, reason: 'unknown-action', message: `${f.name}暂时没有可做的事` };
    }
  }

  /** 采 / 收 / 拾：按当日第几次轮换产出，避免同一处反复点出一样的东西 */
  private gather(f: Facility): FacilityUseResult {
    const yields = f.yields ?? [];
    if (yields.length === 0) {
      return { ok: false, reason: 'no-yield', message: `${f.name}今天没有可收的东西` };
    }
    const idx = (this.used.get(f.id) ?? 0) % yields.length;
    const picked = yields[idx];

    if (f.requires) this.inventory.remove(f.requires.itemId, 1);
    const res = this.inventory.add(picked.itemId, picked.qty);
    if (!res.ok) {
      // 背包满：把刚扣掉的鱼饵还回去，不让玩家两头落空
      if (f.requires) this.inventory.add(f.requires.itemId, 1);
      return { ok: false, reason: 'bag-full', message: '背包放不下了 —— 去货郎那儿卖掉一些' };
    }

    this.commit(f);
    const name = ITEM_BY_ID.get(picked.itemId)?.name ?? picked.itemId;
    const tail = f.requires ? `（用了 1 个${f.requires.name}）` : '';
    return {
      ok: true,
      message: `${f.name}${f.verb}：${name} ×${picked.qty}${tail}`,
      gained: { itemId: picked.itemId, qty: picked.qty },
    };
  }

  /** 晒场：一份收成 → 一份酱菜 */
  private craft(f: Facility): FacilityUseResult {
    const rule = f.craft;
    if (!rule) {
      return { ok: false, reason: 'no-rule', message: `${f.name}暂时没有可做的事` };
    }

    // 原料只认「作物收成」：酱菜本身与鲜鱼不算，否则会出现自产自销的循环
    const raw = this.inventory
      .produces()
      .find((s) => s.itemId !== WILD_IDS.preserve && s.itemId !== 'produce:fish');
    if (!raw) {
      return { ok: false, reason: 'no-material', message: `${f.name}要有收成才能腌制 —— 先去收点菜` };
    }

    this.inventory.remove(raw.itemId, 1);
    const res = this.inventory.add(rule.outItemId, rule.outQty);
    if (!res.ok) {
      this.inventory.add(raw.itemId, 1);
      return { ok: false, reason: 'bag-full', message: '背包放不下了 —— 去货郎那儿卖掉一些' };
    }

    this.commit(f);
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
    const needed = f.hits ?? 1;
    const key = `${f.id}:${spotIndex}`;

    // 这个点位已经不在画面上了：次数用完了，或它早被别的路径结算掉
    const gone = this.spentSpots(f) >= f.dailyUses;
    if (gone) {
      return { ok: false, reason: 'already-gone', message: '', needed, hits: needed, done: true };
    }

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

    // 敲满了 → 走一次正常结算
    const r = this.use(f, heldTool);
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

  /** 这个点位已经敲到第几下（界面用它画进度） */
  hitProgress(f: Facility, spotIndex: number): number {
    return this.hitCounts.get(`${f.id}:${spotIndex}`) ?? 0;
  }

  /** 今日已敲掉的产出物个数（= 每日次数里已用掉的） */
  private spentSpots(f: Facility): number {
    return f.dailyUses - this.remaining(f);
  }

  /** 记一次使用并广播（埋点靠监听这一个事件，玩法代码里不出现采集调用） */
  private commit(f: Facility): void {
    const n = (this.used.get(f.id) ?? 0) + 1;
    this.used.set(f.id, n);
    this.bus.emit('facility:used', { facilityId: f.id, kind: f.kind, used: n, day: this.usedDay });
  }

  /** 清空计数（清档重开用） */
  reset(day = this.time.currentDay): void {
    this.used.clear();
    this.hitCounts.clear();
    this.usedDay = day;
  }

  toJSON(): FacilitySave {
    return {
      day: this.usedDay,
      used: Object.fromEntries(this.used),
      hits: Object.fromEntries(this.hitCounts),
    };
  }

  /** 读档。跨天（或旧档没有这段）一律按「今天还没用过」处理 */
  load(data: FacilitySave | undefined, today = this.time.currentDay): void {
    this.used.clear();
    this.hitCounts.clear();
    this.usedDay = today;
    if (!data || data.day !== today) return;
    for (const [id, n] of Object.entries(data.used ?? {})) {
      if (Number.isFinite(n) && n > 0) this.used.set(id, n);
    }
    for (const [k, n] of Object.entries(data.hits ?? {})) {
      if (Number.isFinite(n) && n > 0) this.hitCounts.set(k, n);
    }
  }
}
