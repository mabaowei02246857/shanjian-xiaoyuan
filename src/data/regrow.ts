import type { DebrisKind } from '../types/game';

/**
 * 再生周期 —— 「砍掉/清掉的东西过多久回来」这件事的**唯一**定义处。
 *
 * ## 为什么要有这个模块
 *
 * 2026-10-08 之前，清除过的资源有两条都不太对的路径：
 *
 *  1. **地块杂物（杂草 / 枯枝 / 石块）清掉就永久没了。** 没有任何代码会让它们
 *     回来，农田清完之后就只剩光秃秃的土 —— 玩家反馈「清完之后地里什么都没有了」。
 *  2. **设施产出物（树 / 菌丛 / 果子 / 蛋）换日立刻全满。** `FacilitySystem`
 *     在 `time:changed` 里把计数清零，于是「砍完的树睡一觉就长回原样」，
 *     既没有生长的时间感，也让「今天砍了 6 棵、明天还有 6 棵」这件事
 *     读起来像刷新而不是再生。
 *
 * 现在统一成**一个再生周期**：每个被拿走的东西记下「第几天被拿走」，
 * 到 `被拿走的那天 + 周期` 才回来。于是林地会被砍出空地、空地在几天后
 * 重新变密 —— 这是资源循环能看得见的部分，也是「明天为什么还要来」的答案。
 *
 * ## 为什么石块不参与这个循环
 *
 * 一条有意的例外：**活的东西会再长，死的东西不会。**
 * 杂草、枯枝、树、菌丛都是生物，过一段日子自己就回来了；
 * 石块是地里本来就有的东西，**清掉就是清掉了** —— 它既不会长回来，
 * 也不该为了让「资源可再生」这句话好看而假装长回来。
 *
 * 这条规则同时守住了玩法的下限：石块是制造系统里石料的唯一来源，
 * 把它做成每几天刷一批，等于让石头变成可以「刷」的资源，
 * 而清石头这件事就不再有任何决策成本了。
 *
 * 本模块不依赖 Phaser，可被系统层、界面层与测试共用。
 */

/**
 * 各类地块杂物的再生天数。`null` = 不再生（清掉即永久消失）。
 *
 * 取值理由：
 *   - 杂草 **3 天**：它是纤维（搓鱼饵、做东西）的主要来源，也是最能体现
 *     「荒着的地会重新长草」的东西。3 天足够让玩家感到「我清过的地方
 *     自己又乱了」，又不至于第二天就发现自己白干。
 *   - 枯枝 **4 天**：木料从掉落到腐解本来就比草慢，且它要给伐木留出位置 ——
 *     捡枯枝是木料的**零工具门槛**来源，周期太短会让伐木失去意义。
 *   - 石块 `null`：见文件头的说明。
 */
export const DEBRIS_REGROW_DAYS: Record<DebrisKind, number | null> = {
  weed: 3,
  branch: 4,
  rock: null,
};

/** 这个杂物过几天回来（null = 不会再回来） */
export function debrisRegrowDays(kind: DebrisKind): number | null {
  return DEBRIS_REGROW_DAYS[kind] ?? null;
}

/** 这个杂物是否会再生 */
export function isDebrisRenewable(kind: DebrisKind): boolean {
  return debrisRegrowDays(kind) !== null;
}

/**
 * 再生判定：第 `clearedDay` 天被拿走的东西，第 `today` 天回来了没有。
 *
 * 写成**日期比较**而不是「倒计时减一」，是为了让它天然可存档：
 * 存档里存的永远是「哪天被拿走的」，读档后无需任何补偿计算 ——
 * 存倒计时的话，玩家关掉游戏三天再回来，倒计时还停在原地。
 *
 * @param clearedDay 被拿走的那一天
 * @param regrowDays 再生周期（天；至少 1）
 * @param today 今天
 */
export function hasRegrown(clearedDay: number, regrowDays: number, today: number): boolean {
  const period = Math.max(1, Math.floor(regrowDays));
  return today >= clearedDay + period;
}

/**
 * 还要等几个游戏日才回来（0 = 已经回来了）。
 * 界面用它写「3 天后回来」这类提示，让玩家知道**要等**而不是白等。
 */
export function daysUntilRegrown(clearedDay: number, regrowDays: number, today: number): number {
  const period = Math.max(1, Math.floor(regrowDays));
  return Math.max(0, clearedDay + period - today);
}
