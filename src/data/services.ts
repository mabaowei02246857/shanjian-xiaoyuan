/**
 * 邻居服务表 —— 「到邻居家里，通过货币交易请邻居帮忙」的配置层。
 *
 * 服务逻辑（扣钱、改背包、置旗帜）在编排层（session.ts），本文件只放
 * 「有什么服务、卖多少钱、按钮上写什么」：调价格与文案只改这里。
 * 每位邻居的服务与其角色定位对应（立项《角色系统》：功能型/经济型/情感型）。
 */

/** 修水车的费用（立项文档：500 文）。交给陈伯一次付清 */
export const WATERWHEEL_COST = 500;

/** 鱼饵单价。钓鱼的消耗品，向小满购买 */
export const BAIT_PRICE = 5;

/** 一次代卖/一笔购买的数量（界面上一次点一格，保持操作粒度一致） */
export const BAIT_BUY_QTY = 1;

/** 一项可购买的邻居服务（界面按钮据此渲染，行为在 session 编排） */
export interface NpcService {
  id: 'sell-all' | 'repair-waterwheel' | 'buy-bait';
  /** 按钮文案 */
  label: string;
  /** 需要的钱（仅用于按钮上显示价格；0 表示不花钱） */
  price: number;
}

/** 每位邻居提供的服务。村民各司其职 —— 都挤给一个人会稀释角色定位 */
export const NPC_SERVICES: Record<string, readonly NpcService[]> = {
  // 陈伯（功能型）：维修 —— 修水车是终局条件之三的真实形态
  N01: [{ id: 'repair-waterwheel', label: '请陈伯修水车', price: WATERWHEEL_COST }],
  // 阿云（经济型）：代卖 —— 一次清仓全部收成，省去逐件点卖的麻烦
  N02: [{ id: 'sell-all', label: '托阿云代卖收成', price: 0 }],
  // 小满（情感型）：卖鱼饵 —— 给「去邻居家」一个与钓鱼线的连接点
  N03: [{ id: 'buy-bait', label: '向小满买鱼饵', price: BAIT_PRICE }],
};
