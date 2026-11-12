import { CROP_BY_ID } from '../data/crops';
import { baseProduceId } from '../data/items';
import { WATERWHEEL_COST, WATERWHEEL_WOOD } from '../data/services';
import { REQUIRED_FINAL_LEVEL } from '../data/npcs';
import type { InventorySystem } from './inventorySystem';
import type { RelationSystem } from './relationSystem';

/**
 * 终局判定 —— 秋分丰收宴的胜负条件（流程表 4.x「终局条件」）。
 *
 * 立项文档《终局设计》的三项条件：
 *   1. 交付 30 份作物，其中白菜不少于 5 份（对应「成长循环」）；
 *   2. 三位邻居好感均达到 3 级（对应「情感循环」）；
 *   3. 修好村口的水车（对应「收集循环」，需 500 文与木材 20）。
 *
 * 第三项的实现沿革：最初简化为「攒够 500 文」；邻居服务上线后改为真实形态 ——
 * 去**陈伯家花 500 文修水车**（data/services.ts / session.repairWaterwheel）。
 * 钱要从手里**花出去**变成实物，修好的水车还会每天自动浇灌田地 ——
 * 「攒钱」从终点变成了手段，目标感比躺着数余额强得多。
 * 木料 20 份同步在校验内：repairWaterwheel 会检查并扣除木料，靠清枯枝攒足。
 *
 * 注意：钓上来的鱼也按收成入包（可卖钱），但**不算**「交付作物」——
 * 否则钓鱼刷鱼就能绕过种田，条件一就名存实亡了。判定只认作物（编号 C 开头）。
 *
 * 本模块不依赖 Phaser，是纯函数判定，可在 Node 下单测 —— 终局是对错的边界，
 * 必须是确定性的，绝不能有「看着像赢了却判负」的模糊地带。
 */

/** 终局所需交付的作物总数 */
export const FESTIVAL_CROPS_REQUIRED = 30;

/** 终局所需的白菜份数 */
export const FESTIVAL_CABBAGE_REQUIRED = 5;

/** 终局所需的好感阶段（三人均需达到） */
export const FESTIVAL_RELATION_REQUIRED = REQUIRED_FINAL_LEVEL;

/** 修水车所需的货币（常量本体在 data/services.ts，这里转出供测试与文案引用） */
export const FESTIVAL_MONEY_REQUIRED = WATERWHEEL_COST;

/** 一项终局条件的状态 */
export interface FestivalRequirement {
  /** 条件名，直接展示给玩家 */
  label: string;
  /** 是否达成 */
  met: boolean;
  /** 当前进度描述，如「23 / 30」 */
  progress: string;
}

/** 终局判定的完整结果 */
export interface FestivalResult {
  /** 三项条件各自的达成情况 */
  requirements: FestivalRequirement[];
  /** 是否全部达成（即「办成了丰收宴」） */
  won: boolean;
}

/**
 * 计算丰收宴的达成情况。
 *
 * 纯函数：同样的世界状态必然给出同样的结果，不读时钟、不碰随机数。
 * 每项条件都给出「当前 / 目标」的进度，供界面做常驻目标提示。
 */
export function judgeFestival(
  inventory: Pick<InventorySystem, 'produces'>,
  relation: Pick<RelationSystem, 'stageOf'>,
  waterwheel: boolean,
  npcIds: readonly string[],
): FestivalResult {
  // 条件一：作物 30 份（含白菜 5）。鱼是收成但不作物 —— 排除（编号 fish）
  const cropSlots = inventory
    .produces()
    .filter((s) => !s.itemId.startsWith('produce:fish'));
  const totalProduce = cropSlots.reduce((n, s) => n + s.count, 0);
  const cabbageCount = cropSlots
    .filter((s) => baseProduceId(s.itemId) === 'produce:C12')
    .reduce((n, s) => n + s.count, 0);
  const cropsMet = totalProduce >= FESTIVAL_CROPS_REQUIRED && cabbageCount >= FESTIVAL_CABBAGE_REQUIRED;

  // 条件二：三人好感 ≥ 3 级
  const relationsMet = npcIds.every((id) => relation.stageOf(id) >= FESTIVAL_RELATION_REQUIRED);

  // 条件三：水车已修（去陈伯家花 500 文，见 session.repairWaterwheel）
  const requirements: FestivalRequirement[] = [
    {
      label: `交付作物（含白菜 ${FESTIVAL_CABBAGE_REQUIRED}）`,
      met: cropsMet,
      progress: `${totalProduce} / ${FESTIVAL_CROPS_REQUIRED}（白菜 ${cabbageCount}）`,
    },
    {
      label: `三位邻居好感达 ${FESTIVAL_RELATION_REQUIRED} 级`,
      met: relationsMet,
      progress: relationsMet ? '已达成' : '未达成',
    },
    {
      label: `修好水车（陈伯处，${WATERWHEEL_COST} 文 + 木料 ${WATERWHEEL_WOOD}）`,
      met: waterwheel,
      progress: waterwheel ? '已修好' : '未修',
    },
  ];

  return { requirements, won: cropsMet && relationsMet && waterwheel };
}

/** 从作物编号取「收成」物品名，供提示文案使用（如「白菜」） */
export function cropNameOf(cropId: string): string {
  return CROP_BY_ID.get(cropId)?.name ?? cropId;
}
