/**
 * 邻居服务表 —— 「到邻居家里，通过货币交易请邻居帮忙」的配置层。
 *
 * 服务逻辑（扣钱、改背包、置旗帜）在编排层（session.ts），本文件只放
 * 「有什么服务、卖多少钱、按钮上写什么」：调价格与文案只改这里。
 * 每位邻居的服务与其角色定位对应（立项《角色系统》：功能型/经济型/情感型）。
 */

import { CROPS } from './crops';
import { MATERIAL_IDS, produceId } from './items';

/** 修水车的费用（立项文档：500 文 + 木料 20）。交给陈伯一次付清 */
export const WATERWHEEL_COST = 500;

/** 修水车所需的木料（立项文档：木料 20 —— 终局让「清枯枝攒木料」有了用武之地） */
export const WATERWHEEL_WOOD = 20;

/** 鱼饵单价。钓鱼的消耗品，向小满购买 */
export const BAIT_PRICE = 5;

/**
 * 摊位补给包（2026-11-21；2026-11-25 草料上架）：后期盈余的一条持续消费线。
 *
 * 原来花钱的地方只有种子、鱼饵、肥料，修水车还是一次性 —— 攒下钱没有出口。
 * 这里卖木料 / 石料补给包与草料，给不想再满地图清枯枝搬石头、或来不及搓草的玩家一条省力途径。
 * 定价刻意高于「卖出价 × 份数」：买进来再卖回去是亏的，不能靠它套利。
 */
export const MATERIAL_PACKS = {
  wood: { itemId: MATERIAL_IDS.wood, qty: 2, price: 16 },
  stone: { itemId: MATERIAL_IDS.stone, qty: 2, price: 13 },
  hay: { itemId: MATERIAL_IDS.hay, qty: 1, price: 4 },
} as const;

/** 可购买的材料包种类 */
export type MaterialPackKind = keyof typeof MATERIAL_PACKS;

/** 一次代卖/一笔购买的数量（界面上一次点一格，保持操作粒度一致） */
export const BAIT_BUY_QTY = 1;

/**
 * 阿云高价收购：当天「紧俏」的作物，按这个倍率收。
 *
 * 阿云的角色从「代卖」换成「高价收购」（2026-10-01）——代卖与货郎的「全卖」、
 * 早先的「一键清仓」三处重复，卖出途径只需要货郎一个。高价收购则不同：
 * 它是「有策略地卖给对的人」，只收一种当天指定的作物、限量、给溢价，
 * 与「阿云是谈价钱与销路的经济型商人」的定位一致，也呼应他台词里
 * 「夏至的黄瓜、处暑的茄子，价钱能翻一倍」。
 */
export const BUYBACK_MULTIPLIER = 1.5;

/** 阿云每天收这种紧俏作物的份数上限 */
export const BUYBACK_LIMIT = 3;

/**
 * 今天的「紧俏作物」—— 由游戏日确定性推导，不是随机。
 *
 * 为什么确定性：随机会让同一份存档、同一天的收购价变来变去，测试也无法复现；
 * 确定性（按 day 取模）则保证「第 N 天一定是第 N 种紧俏作物」，
 * 玩家可以据此规划，单测也能断言。
 */
export function todayBuybackCrop(day: number): { cropId: string; name: string } {
  const crop = CROPS[(day - 1) % CROPS.length];
  return { cropId: crop.id, name: crop.name };
}

/** 阿云高价收购的产出物品 id（该作物的收成） */
export function buybackItemId(day: number): string {
  return produceId(todayBuybackCrop(day).cropId);
}

/** 一项可购买的邻居服务（界面按钮据此渲染，行为在 session 编排） */
export interface NpcService {
  id: 'repair-waterwheel' | 'buy-bait' | 'buyback';
  /** 按钮文案 */
  label: string;
  /** 需要的钱（仅用于按钮上显示价格；0 表示不花钱） */
  price: number;
}

/** 每位邻居提供的服务。村民各司其职 —— 都挤给一个人会稀释角色定位 */
export const NPC_SERVICES: Record<string, readonly NpcService[]> = {
  // 陈伯（功能型）：维修 —— 修水车是终局条件之三的真实形态（500 文 + 木料 20）
  N01: [{ id: 'repair-waterwheel', label: `请陈伯修水车（${WATERWHEEL_COST} 文 + 木料 ${WATERWHEEL_WOOD}）`, price: WATERWHEEL_COST }],
  // 阿云（经济型）：高价收购 —— 只收当天指定的紧俏作物、限量、给 1.5 倍溢价
  N02: [{ id: 'buyback', label: '卖给阿云（高价）', price: 0 }],
  // 小满（情感型）：卖鱼饵 —— 给「去邻居家」一个与钓鱼线的连接点
  N03: [{ id: 'buy-bait', label: '向小满买鱼饵', price: BAIT_PRICE }],
};
