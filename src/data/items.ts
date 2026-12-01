/**
 * 物品配置表。
 *
 * 数据层 —— 调整价格与命名只改这里，不动代码。
 * 种子价与作物售价的来源：立项文档《经济系统》。
 * 注：具体的平衡性调参是流程表任务 4.6 的工作，此处先给出可用值，
 *     并把「单个节气稳定耕种 8 格的收益不足以跨过 500 文门槛」作为调参依据。
 */

/** 物品类别：种子（买入）、收成（卖出）、鱼饵（钓鱼消耗品）、物资（制造原料）、肥料（提质消耗品） */
export type ItemKind = 'seed' | 'produce' | 'bait' | 'material' | 'fertilizer';

export interface ItemConfig {
  /** 物品编号，形如 seed:C01 / produce:C01 / bait:bait */
  id: string;
  kind: ItemKind;
  /** 所属作物编号；非作物物品（鱼饵、鱼）用自定名 */
  cropId: string;
  /** 显示名 */
  name: string;
  /** 种子为买入价，收成为卖出价（单位：文） */
  price: number;
  /**
   * 一句话说明「这东西能干什么」（2026-10-03）。
   *
   * 只给**物资**写，作物/鱼饵的用法本来就显而易见。
   * 写它的理由：木料全靠「清枯枝」一个来源，玩家捡到「木料」两个字之后
   * 没有任何地方告诉他它干嘛用 —— 不解释，他就当成捡了个没用的东西。
   * **物品的用途要在拿到它的第一屏就说清楚，而不是等玩家去翻说明书。**
   */
  desc?: string;
}

/** 由作物编号构造种子物品编号 */
export const seedId = (cropId: string): string => `seed:${cropId}`;

/** 由作物编号构造收成物品编号 */
export const produceId = (cropId: string): string => `produce:${cropId}`;

// ---------------------------------------------------------------------------
// 作物品质分级（A1）：普通 / 优质 / 极品。参照星露谷银/金品质，本项目不设铱金档。
// 品质作为收成物品编号的后缀携带（普通档沿用基础编号，不新增条目），
// 售价按档位倍率在物品表派生，背包/卖出/统计均以物品表为准。
// ---------------------------------------------------------------------------

/** 作物品质档 */
export type Quality = 'normal' | 'silver' | 'gold';

/** 各档售价倍率（相对基础售价），四舍五入取整 */
export const QUALITY_PRICE_MULT: Record<Quality, number> = {
  normal: 1,
  silver: 1.25,
  gold: 1.5,
};

/** 品质显示名前缀（普通档无前缀） */
export const QUALITY_LABEL: Record<Quality, string> = { normal: '', silver: '优质', gold: '极品' };

const QUALITY_SUFFIX: Record<Exclude<Quality, 'normal'>, string> = {
  silver: '#silver',
  gold: '#gold',
};

/** 由作物编号与品质构造收成物品编号；普通档返回基础编号 */
export function qualityProduceId(cropId: string, quality: Quality): string {
  const base = produceId(cropId);
  return quality === 'normal' ? base : `${base}${QUALITY_SUFFIX[quality]}`;
}

/** 剥离品质后缀，返回基础收成编号；非品质条目原样返回 */
export function baseProduceId(itemId: string): string {
  const idx = itemId.indexOf('#');
  return idx >= 0 ? itemId.slice(0, idx) : itemId;
}

/** 识别物品品质；无后缀视为普通 */
export function qualityOf(itemId: string): Quality {
  if (itemId.endsWith('#silver')) return 'silver';
  if (itemId.endsWith('#gold')) return 'gold';
  return 'normal';
}

/** 鱼饵物品编号（钓鱼的消耗品，向小满购买） */
export const BAIT_ID = 'bait:bait';

/** 肥料物品编号（提质消耗品，施在生长中的作物上，收成提一档） */
export const FERTILIZER_ID = 'fertilizer:fertilizer';

/** 鱼的物品编号（钓鱼的产出，可卖给货郎） */
export const FISH_ID = 'produce:fish';

/**
 * 野外产出与加工品（2026-10-01，随东侧新地块一起加入）。
 *
 * 它们是「除了种地之外还能做什么」的物证：果园结果、鸡舍下蛋、林间拾菌、
 * 晒场把收成加工成更值钱的成品。四者都是 `produce`，因此**可以直接卖给货郎**，
 * 不需要为它们新增一条交易路径 —— 新内容复用既有系统，这是控制范围的前提。
 */
export const WILD_IDS = {
  /** 山果：果园产出 */
  berry: 'produce:berry',
  /** 鸡蛋：鸡舍产出 */
  egg: 'produce:egg',
  /** 蘑菇：林间拾取 */
  mushroom: 'produce:mushroom',
  /** 酱菜：晒场把一份收成加工而成，售价明显高于原料 */
  preserve: 'produce:preserve',
} as const;

/** 制造物资（需求 13）：清理院子里的杂物即得，是「捡到的回报」的一部分 */
export const MATERIAL_IDS = {
  /** 纤维：割杂草得到 */
  fiber: 'material:fiber',
  /** 石料：搬石块得到 */
  stone: 'material:stone',
  /** 木料：拾枯枝得到 */
  wood: 'material:wood',
  /** 草料：2 份纤维搓 1 份，喂牲口的基础口粮（B3 畜牧） */
  hay: 'material:hay',
  /** 精饲料：玉米磨制，比草料心情增益更高（B3 畜牧） */
  feed: 'material:feed',
} as const;

/**
 * 加工成品（A2 扩展加工链）：由指定农产品加工而来，售价高于原料。
 * 与酱菜同属「加工品」，不再作为晒场腌制的原料二次回锅（见 facilitySystem 排除名单）。
 */
export const PROCESSED_IDS = {

  /** 豆腐：黄豆磨制 */
  tofu: 'produce:tofu',
  /** 干辣椒：辣椒晒制 */
  chiliDried: 'produce:chili-dried',
  /** 果酱：山果熬煮 */
  jam: 'produce:jam',
  /** 鱼干：鲜鱼风干 */
  fishDried: 'produce:fish-dried',
  /** 火腿：猪肉腌熏深加工（阶段 3） */
  ham: 'produce:ham',
} as const;

/**
 * 酱缸的成熟档位（2026-11-20，晒场机制重做）。
 *
 * 原来晒场是「点一下坛子，收成当场变酱菜」—— 没有等待、没有选择，
 * 和配方面板里的「辣椒→干辣椒」是同一件事的两种入口，读不出「晒场」二字。
 *
 * 现在晒场的三只缸是**发酵容器**：放一份收成进去，日子越久越值钱。
 * 三个档位各是一件独立物品（而不是给一件物品动态改价）——
 * 卖价、图鉴、送礼全都复用既有物品系统，不必再给经济层开一个口子。
 */
export const AGED_IDS = {
  /** 陈酱：入缸 3 天起 */
  preserveAged: 'produce:preserve-aged',
  /** 老酱：入缸 6 天起，一缸酱的终点 */
  preserveOld: 'produce:preserve-old',
} as const;

/** 渡口撒网才网得到的大鱼（2026-11-20）：深水才有，河边抛竿钓不上来 */
export const BIG_FISH_ID = 'produce:bigfish';

/**
 * 畜牧产物（B3，2026-11-21 主人口径：猪出猪肉、牛出牛肉）。
 * 与鸡蛋同属可售出的收成，复用既有货郎交易路径，不另开定价口。
 */
export const LIVESTOCK_IDS = {
  /** 猪肉：猪圈产出 */
  pork: 'produce:pork',
  /** 牛肉：牛棚产出 */
  beef: 'produce:beef',
} as const;

/** 铜矿石（2026-11-21 矿洞）：矿洞敲矿石点所得，比石料值钱，是「下矿」这条收入线的物证 */
export const ORE_ID = 'material:ore';


function seed(cropId: string, name: string, price: number): ItemConfig {
  return { id: seedId(cropId), kind: 'seed', cropId, name: `${name}种子`, price };
}

function produce(cropId: string, name: string, price: number): ItemConfig {
  return { id: produceId(cropId), kind: 'produce', cropId, name, price };
}

/**
 * 作物物品。每条作物对应「种子」与「收成」两件物品。
 * 种子价定在售价的约 30%，使单茬净收益为正但不宽裕 —— 给 4.6 调参留出空间。
 */
const ITEM_LIST: readonly ItemConfig[] = [
  seed('C01', '黄瓜', 4),
  seed('C02', '番茄', 6),
  seed('C03', '黄豆', 5),
  seed('C04', '玉米', 8),
  seed('C05', '茄子', 7),
  seed('C06', '辣椒', 7),
  seed('C07', '南瓜', 11),
  seed('C08', '丝瓜', 6),
  seed('C09', '花生', 9),
  seed('C10', '甘薯', 12),
  seed('C11', '萝卜', 5),
  seed('C12', '白菜', 7),
  seed('C13', '高粱', 8),
  seed('C14', '菠菜', 4),
  seed('C15', '小麦', 7),

  produce('C01', '黄瓜', 12),
  produce('C02', '番茄', 20),
  produce('C03', '黄豆', 16),
  produce('C04', '玉米', 28),
  produce('C05', '茄子', 24),
  produce('C06', '辣椒', 22),
  produce('C07', '南瓜', 36),
  produce('C08', '丝瓜', 20),
  produce('C09', '花生', 30),
  produce('C10', '甘薯', 40),
  produce('C11', '萝卜', 18),
  produce('C12', '白菜', 22),
  produce('C13', '高粱', 26),
  produce('C14', '菠菜', 14),
  produce('C15', '小麦', 24),
];

/** 非作物物品（鱼饵 / 鱼）。与 ITEMS 分开列，避免和「每作物一对」的惯例混淆 */
const MISC_ITEMS: readonly ItemConfig[] = [
  // 鱼饵：钓鱼的消耗品，向小满买（5 文）。不可卖出（收成才卖）
  { id: BAIT_ID, kind: 'bait', cropId: 'bait', name: '鱼饵', price: 5 },
  // 肥料：提质消耗品。选中后点在生长中的作物上，这一茬收成品质提一档（普通→优质→极品，极品封顶）
  { id: FERTILIZER_ID, kind: 'fertilizer', cropId: 'fertilizer', name: '肥料', price: 10, desc: '施在生长中的作物上，收成品质提一档' },
  // 鲜鱼：钓鱼的产出，货郎按牌价收 —— 种田之外的第二条收入线
  { id: FISH_ID, kind: 'produce', cropId: 'fish', name: '鲜鱼', price: 12 },

  // 三种制造物资（需求 13）。price 只用于文案展示与保险卖出，
  // 它们的主用途是「留着造东西」——制造系统按它们结算配方
  // 东侧新地块的产出（2026-10-01）。定价依据：**不种地也能过活，但不如种地**
  // ——山果/蘑菇/鸡蛋的单价与中低档作物相当，却不需要田、不需要浇水，
  // 是「今天不想种地」时的替代选择，而不是收益最优解。
  // 酱菜是加工品：一份收成（16–40 文）入缸，起缸按陈化天数给档；不足 3 天不可取出。
  { id: WILD_IDS.berry, kind: 'produce', cropId: 'wild', name: '山果', price: 10 },
  { id: WILD_IDS.mushroom, kind: 'produce', cropId: 'wild', name: '蘑菇', price: 12 },
  { id: WILD_IDS.egg, kind: 'produce', cropId: 'wild', name: '鸡蛋', price: 14 },
  { id: WILD_IDS.preserve, kind: 'produce', cropId: 'wild', name: '酱菜', price: 18 },
  // 酱缸的两档陈化（2026-11-20）：时间就是这份差价。定价对标其他加工品
  // （豆腐 26 / 干辣椒 34 / 果酱 20 / 鱼干 22），不再按原料翻倍溢价。
  { id: AGED_IDS.preserveAged, kind: 'produce', cropId: 'wild', name: '陈酱', price: 30, desc: '酱缸里放满 3 天的酱，比新酱醇' },
  { id: AGED_IDS.preserveOld, kind: 'produce', cropId: 'wild', name: '老酱', price: 42, desc: '酱缸里放满 6 天的酱，一缸的终点' },
  // 渡口撒网：深水大鱼，价高于河边抛竿的小鱼（多花一份鱼饵与一份等待）
  { id: BIG_FISH_ID, kind: 'produce', cropId: 'fish', name: '河鲤', price: 30, desc: '渡口撒网才有的深水鱼' },
  { id: PROCESSED_IDS.tofu, kind: 'produce', cropId: 'wild', name: '豆腐', price: 26 },
  { id: PROCESSED_IDS.chiliDried, kind: 'produce', cropId: 'wild', name: '干辣椒', price: 34 },
  { id: PROCESSED_IDS.jam, kind: 'produce', cropId: 'wild', name: '果酱', price: 20 },
  { id: PROCESSED_IDS.fishDried, kind: 'produce', cropId: 'wild', name: '鱼干', price: 22 },
  { id: PROCESSED_IDS.ham, kind: 'produce', cropId: 'wild', name: '火腿', price: 38, desc: '猪肉腌熏而成的深加工品，比鲜猪肉耐存价高' },

  { id: MATERIAL_IDS.fiber, kind: 'material', cropId: 'material', name: '纤维', price: 3, desc: '清杂草得来的。按 C 制造：2 份搓 3 个鱼饵' },
  { id: MATERIAL_IDS.stone, kind: 'material', cropId: 'material', name: '石料', price: 4, desc: '搬石头得来的。按 C 制造：做木箱、大号水壶都要它' },
  { id: MATERIAL_IDS.wood, kind: 'material', cropId: 'material', name: '木料', price: 5, desc: '捡枯枝得来的 —— 修水车要 20 份（终局条件），也能做木箱、大号水壶' },
  { id: ORE_ID, kind: 'material', cropId: 'material', name: '铜矿石', price: 16, desc: '村西矿洞敲矿石得来的，比石料值钱' },

  // 畜牧喂养物（B3）：草料是基础口粮，精饲料增益更高；二者都是物资，留着喂牲口。
  { id: MATERIAL_IDS.hay, kind: 'material', cropId: 'material', name: '草料', price: 2, desc: '割下晒干的草，喂牲口的基础口粮。按 C 制造：2 份纤维搓 1 份' },
  { id: MATERIAL_IDS.feed, kind: 'material', cropId: 'material', name: '精饲料', price: 8, desc: '玉米磨成的精料，比草料更合牲口胃口，喂了心情涨得更快' },
  // 畜牧产物：猪出猪肉、牛出牛肉，货郎按牌价收（对标鱼干 22 / 河鲤 30）
  { id: LIVESTOCK_IDS.pork, kind: 'produce', cropId: 'wild', name: '猪肉', price: 22 },
  { id: LIVESTOCK_IDS.beef, kind: 'produce', cropId: 'wild', name: '牛肉', price: 30 },
];

/**
 * 为每种作物收成派生优质 / 极品两条品质条目（A1）。
 * 鱼、野外采集与加工品不参与作物品质分级；价格 = 基础售价 × 档位倍率，四舍五入取整。
 */
function deriveQualityItems(): ItemConfig[] {
  const derived: ItemConfig[] = [];
  for (const base of ITEM_LIST) {
    if (base.kind !== 'produce' || !/^C\d{2}$/.test(base.cropId)) continue;
    for (const quality of ['silver', 'gold'] as const) {
      derived.push({
        id: qualityProduceId(base.cropId, quality),
        kind: 'produce',
        cropId: base.cropId,
        name: `${QUALITY_LABEL[quality]}${base.name}`,
        price: Math.round(base.price * QUALITY_PRICE_MULT[quality]),
      });
    }
  }
  return derived;
}

/** 全部物品（作物对 + 鱼饵/鱼 + 品质派生条目）。 */
export const ITEMS: readonly ItemConfig[] = [...ITEM_LIST, ...MISC_ITEMS, ...deriveQualityItems()];

/** 按编号索引 */
export const ITEM_BY_ID: ReadonlyMap<string, ItemConfig> = new Map(ITEMS.map((i) => [i.id, i]));

/** 物品取配置，取不到时抛错而不是返回 undefined —— 让拼错编号尽早暴露 */
export function requireItem(id: string): ItemConfig {
  const found = ITEM_BY_ID.get(id);
  if (!found) throw new Error(`未找到物品配置：${id}`);
  return found;
}

/** 某作物的种子物品 */
export function seedItemOf(cropId: string): ItemConfig {
  return requireItem(seedId(cropId));
}

/** 某作物的收成物品 */
export function produceItemOf(cropId: string): ItemConfig {
  return requireItem(produceId(cropId));
}

// ---------------------------------------------------------------------------
// 图鉴分组（A7）：收集度与成就按这四类归集；种子/鱼饵/物资不收录
// ---------------------------------------------------------------------------

/** 图鉴收录分组 */
export type CollectionGroup = 'crop' | 'fish' | 'forage' | 'processed';

/** 野外采集与畜牧产物（山果 / 蘑菇 / 鸡蛋 / 猪肉 / 牛肉，不含加工品） */
const FORAGE_IDS: ReadonlySet<string> = new Set([
  WILD_IDS.berry,
  WILD_IDS.egg,
  WILD_IDS.mushroom,
  LIVESTOCK_IDS.pork,
  LIVESTOCK_IDS.beef,
]);

/** 加工成品（酱菜 + A2 四成品） */
const PROCESSED_SET: ReadonlySet<string> = new Set([
  WILD_IDS.preserve,
  ...Object.values(PROCESSED_IDS),
]);

/**
 * 图鉴分组。不收录的物品（种子 / 鱼饵 / 物资）返回 null。
 * 作物收成按编号 `C\d+` 识别（先剥离品质后缀归一到基础作物）；鱼、采集、加工品按 id 集合判定。
 */
export function collectionGroupOf(itemId: string): CollectionGroup | null {
  const base = baseProduceId(itemId);
  if (/^produce:C\d+$/.test(base)) return 'crop';
  if (itemId === FISH_ID) return 'fish';
  if (FORAGE_IDS.has(itemId)) return 'forage';
  if (PROCESSED_SET.has(itemId)) return 'processed';
  return null;
}

/** 某分组在物品表中应收集的全集 itemId（图鉴进度 x/y 的分母）。作物组只计基础条目，品质派生不重复占格 */
export function collectionTotalOf(group: CollectionGroup): string[] {
  return ITEMS.map((i) => i.id)
    .filter((id) => collectionGroupOf(id) === group)
    .filter((id) => group !== 'crop' || qualityOf(id) === 'normal');
}

/** 图鉴收录的全部物品 id（跨分组） */
export function collectionAllIds(): string[] {
  return ITEMS.map((i) => i.id).filter((id) => collectionGroupOf(id) !== null);
}
