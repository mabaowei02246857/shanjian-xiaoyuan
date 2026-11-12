import type { EventBus } from '../bus';
import { ITEM_BY_ID } from '../data/items';
import { recipeById, type Recipe } from '../data/recipes';
import type { InventorySystem } from './inventorySystem';

/**
 * 制造系统（需求 13）。
 *
 * 与买卖同样的纪律：**先全部校验，再改任何状态** —— 不出现「木料扣了、木箱没到手」
 * 这种中间态。材料来自清理杂物（见 farmSystem.DEBRIS_MATERIAL），
 * 于是制造是「日常劳作的沉淀」，而不是另开一套采集玩法。
 *
 * 本模块不依赖 Phaser，可以在 Node 下单测。
 */

/** 一项材料的需求与库存，供界面显示「缺什么」 */
export interface MaterialLine {
  itemId: string;
  name: string;
  need: number;
  have: number;
  enough: boolean;
}

export interface CraftCheck {
  ok: boolean;
  lines: MaterialLine[];
}

export interface CraftResult {
  ok: boolean;
  reason?: string;
  /** 成功时给玩家的反馈文案 */
  message?: string;
}

/** 可升级的工具能力（A8：在大号水壶之外补锄头 / 镰刀 / 斧头三项） */
export interface ToolUpgrades {
  /** 浇水覆盖 3×3（否则单格） */
  watering: boolean;
  /** 翻地覆盖 3×3（否则单格） */
  hoe: boolean;
  /** 除草 / 清枯苗覆盖 3×3（否则单格） */
  sickle: boolean;
  /** 砍树敲击次数 5 → 3（不增产，只省力气） */
  axe: boolean;
}

/** 各升级达成后给玩家的一句话反馈 */
const UPGRADE_MESSAGE: Record<keyof ToolUpgrades, string> = {
  watering: '浇水现在能覆盖周围 3×3',
  hoe: '翻地现在能覆盖周围 3×3',
  sickle: '除草现在能覆盖周围 3×3',
  axe: '砍树更省力，3 下即可放倒',
};

export interface CraftSystemOptions {
  bus: EventBus;
  inventory: InventorySystem;
  /** 工具升级状态由编排层持有（要随存档往返），这里只读写引用 */
  upgrades: ToolUpgrades;
}

export class CraftSystem {
  constructor(private readonly opts: CraftSystemOptions) {}

  /**
   * 材料是否齐备。
   * 界面用这个结果灰显按钮并列出缺口 —— 缺什么、还差多少，一目了然。
   */
  check(recipe: Recipe): CraftCheck {
    const lines: MaterialLine[] = recipe.cost.map((c) => {
      const have = this.opts.inventory.countOf(c.itemId);
      return {
        itemId: c.itemId,
        name: ITEM_BY_ID.get(c.itemId)?.name ?? c.itemId,
        need: c.qty,
        have,
        enough: have >= c.qty,
      };
    });
    return { ok: lines.every((l) => l.enough), lines };
  }

  /** 制造。失败时给出可直接展示的原因 */
  craft(recipeId: string): CraftResult {
    const recipe = recipeById(recipeId);
    if (!recipe) return { ok: false, reason: '没有这个配方' };

    // 已经升过级的能力不再重复制造（否则材料白花）
    if (recipe.outcome.kind === 'toolUpgrade' && this.opts.upgrades[recipe.outcome.upgrade]) {
      return { ok: false, reason: `${recipe.name}已经做过了` };
    }

    const checkResult = this.check(recipe);
    if (!checkResult.ok) {
      const missing = checkResult.lines
        .filter((l) => !l.enough)
        .map((l) => `${l.name} ${l.have}/${l.need}`)
        .join('、');
      return { ok: false, reason: `材料不够：${missing}` };
    }

    // 校验通过后才动状态
    for (const c of recipe.cost) {
      this.opts.inventory.remove(c.itemId, c.qty);
    }

    const outcome = recipe.outcome;
    if (outcome.kind === 'item') {
      this.opts.inventory.add(outcome.itemId, outcome.qty);
      this.opts.bus.emit('craft:done', { recipeId: recipe.id, itemId: outcome.itemId, qty: outcome.qty });
      return { ok: true, message: `造好了 ${recipe.name}` };
    }

    if (outcome.kind === 'capacity') {
      const cap = this.opts.inventory.expand(outcome.slots);
      this.opts.bus.emit('craft:done', { recipeId: recipe.id, capacity: cap });
      return { ok: true, message: `木箱做好了，背包扩到 ${cap} 格` };
    }

    this.opts.upgrades[outcome.upgrade] = true;
    this.opts.bus.emit('craft:done', { recipeId: recipe.id, upgrade: outcome.upgrade });
    return { ok: true, message: `${recipe.name}做好了 —— ${UPGRADE_MESSAGE[outcome.upgrade]}` };
  }
}
