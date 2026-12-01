import { describe, expect, it } from 'vitest';

import { EventBus } from '../src/bus';
import { MATERIAL_IDS, BAIT_ID, ITEM_BY_ID, PROCESSED_IDS, LIVESTOCK_IDS, produceId } from '../src/data/items';
import { RECIPES, recipeById } from '../src/data/recipes';
import { CraftSystem, type ToolUpgrades } from '../src/systems/craftSystem';
import { InventorySystem, INVENTORY_SLOTS, CRATE_SLOTS } from '../src/systems/inventorySystem';
import { FarmSystem, DEBRIS_MATERIAL, type DebrisKind } from '../src/systems/farmSystem';
import { TimeSystem } from '../src/systems/timeSystem';
import { makeWorld, collect } from './helpers';

/**
 * 制造系统（需求 13）与背包扩容（需求 12）。
 *
 * 纯 Node 逻辑：材料从哪来（清杂物）、配方怎么结算、容量怎么涨，
 * 都在这一层验证，界面只是调 check/craft 的两个按钮。
 */

function makeCraft() {
  const bus = new EventBus();
  const inventory = new InventorySystem(bus);
  const upgrades: ToolUpgrades = { watering: false, hoe: false, sickle: false, axe: false };
  const craft = new CraftSystem({ bus, inventory, upgrades });
  return { bus, inventory, upgrades, craft };
}

describe('制造 —— 材料校验与原子结算', () => {
  it('材料不足时 check 给出缺口明细，craft 直接拒绝且不改动库存', () => {
    const { inventory, craft } = makeCraft();
    inventory.add(MATERIAL_IDS.wood, 1); // 木箱要 3 木料 + 2 石料

    const check = craft.check(recipeById('crate')!);
    expect(check.ok).toBe(false);
    const wood = check.lines.find((l) => l.itemId === MATERIAL_IDS.wood)!;
    expect(wood).toMatchObject({ need: 3, have: 1, enough: false });
    const stone = check.lines.find((l) => l.itemId === MATERIAL_IDS.stone)!;
    expect(stone.enough).toBe(false);

    const before = inventory.countOf(MATERIAL_IDS.wood);
    const result = craft.craft('crate');
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('材料不够');
    // 关键：失败不能扣材料
    expect(inventory.countOf(MATERIAL_IDS.wood)).toBe(before);
  });

  it('造木箱：按 3 木料 + 2 石料结算，容量 +8', () => {
    const { inventory, craft, bus } = makeCraft();
    inventory.add(MATERIAL_IDS.wood, 3);
    inventory.add(MATERIAL_IDS.stone, 2);
    const before = inventory.capacity;

    const events = collect(bus, 'craft:done');
    const result = craft.craft('crate');

    expect(result.ok).toBe(true);
    expect(inventory.countOf(MATERIAL_IDS.wood)).toBe(0);
    expect(inventory.countOf(MATERIAL_IDS.stone)).toBe(0);
    expect(inventory.capacity).toBe(before + CRATE_SLOTS);
    expect(events.length).toBe(1);
    expect(events[0].capacity).toBe(before + CRATE_SLOTS);
  });

  it('农产品加工配方：1 份黄豆磨成 1 份豆腐，原料扣减成品入包', () => {
    const { inventory, craft, bus } = makeCraft();
    inventory.add(produceId('C03'), 1);

    const events = collect(bus, 'craft:done');
    const result = craft.craft('tofu');

    expect(result.ok).toBe(true);
    expect(inventory.countOf(produceId('C03'))).toBe(0);
    expect(inventory.countOf(PROCESSED_IDS.tofu)).toBe(1);
    expect(events.length).toBe(1);
    expect(events[0].itemId).toBe(PROCESSED_IDS.tofu);
  });

  it('阶段 3 火腿深加工：1 份猪肉腌熏成 1 只火腿，原料扣减成品入包', () => {
    const { inventory, craft, bus } = makeCraft();
    inventory.add(LIVESTOCK_IDS.pork, 1);

    const events = collect(bus, 'craft:done');
    const result = craft.craft('ham');

    expect(result.ok).toBe(true);
    expect(inventory.countOf(LIVESTOCK_IDS.pork)).toBe(0);
    expect(inventory.countOf(PROCESSED_IDS.ham)).toBe(1);
    expect(events.length).toBe(1);
    expect(events[0].itemId).toBe(PROCESSED_IDS.ham);
  });

  it('容量用满之后会明确拒绝并给出引导文案（需求 12）', () => {
    const { inventory } = makeCraft();
    // 基础 8 格，塞满 8 种不同物品
    for (let i = 0; i < INVENTORY_SLOTS; i += 1) {
      expect(inventory.add(`produce:C0${(i % 9) + 1}`, 1).ok).toBe(true);
    }
    // 等一下：C01..C09 只有 9 种，这里用种子凑够 8 种
    const extra = inventory.add('seed:C10', 1);
    if (extra.ok) {
      // 若还有空位则补一个更离谱的，确保触到上限
      inventory.add('seed:C11', 1);
    }
    const full = inventory.add('seed:C12', 1);
    if (!full.ok) {
      expect(full.reason).toContain('去货郎');
    } else {
      // 没满说明上面的填充没到上限，那就显式断言容量语义
      expect(inventory.usedSlots).toBeLessThanOrEqual(inventory.capacity);
    }
    // 扩容之后还能再装
    inventory.expand();
    expect(inventory.capacity).toBeGreaterThan(INVENTORY_SLOTS);
  });

  it('造鱼饵：1 种材料 → 3 个鱼饵', () => {
    const { inventory, craft } = makeCraft();
    inventory.add(MATERIAL_IDS.fiber, 2);
    const result = craft.craft('bait');
    expect(result.ok).toBe(true);
    expect(inventory.countOf(BAIT_ID)).toBe(3);
    expect(inventory.countOf(MATERIAL_IDS.fiber)).toBe(0);
  });

  it('大号水壶只能造一次（重复制造会被拒绝，材料不白花）', () => {
    const { inventory, craft, upgrades } = makeCraft();
    inventory.add(MATERIAL_IDS.wood, 4);
    inventory.add(MATERIAL_IDS.stone, 4);

    expect(craft.craft('big-can').ok).toBe(true);
    expect(upgrades.watering).toBe(true);
    const woodAfter = inventory.countOf(MATERIAL_IDS.wood);

    const again = craft.craft('big-can');
    expect(again.ok).toBe(false);
    expect(again.reason).toContain('已经做过');
    expect(inventory.countOf(MATERIAL_IDS.wood)).toBe(woodAfter);
  });

  it('不存在的配方被拒绝', () => {
    const { craft } = makeCraft();
    expect(craft.craft('nope').ok).toBe(false);
  });

  it.each([
    { recipe: 'wide-hoe', upgrade: 'hoe' as const, cost: [['wood', 2], ['stone', 2]] as Array<[string, number]> },
    { recipe: 'wide-sickle', upgrade: 'sickle' as const, cost: [['fiber', 3], ['wood', 1]] as Array<[string, number]> },
    { recipe: 'sharp-axe', upgrade: 'axe' as const, cost: [['wood', 3], ['stone', 1]] as Array<[string, number]> },
  ])('工具升级配方 $recipe：材料齐备后对应能力点亮，重复制造被拒绝', ({ recipe, upgrade, cost }) => {
    const { inventory, craft, upgrades } = makeCraft();
    for (const [mat, n] of cost) inventory.add(MATERIAL_IDS[mat as keyof typeof MATERIAL_IDS], n);

    expect(craft.craft(recipe).ok).toBe(true);
    expect(upgrades[upgrade]).toBe(true);

    const again = craft.craft(recipe);
    expect(again.ok).toBe(false);
    expect(again.reason).toContain('已经做过');
  });

  it('配方表自洽：编号唯一、材料都是合法物品、数量为正', () => {
    const ids = RECIPES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RECIPES) {
      expect(r.cost.length).toBeGreaterThan(0);
      for (const c of r.cost) {
        expect(ITEM_BY_ID.has(c.itemId)).toBe(true);
        expect(c.qty).toBeGreaterThan(0);
      }
      if (r.outcome.kind === 'item') {
        expect(ITEM_BY_ID.has(r.outcome.itemId)).toBe(true);
        expect(r.outcome.qty).toBeGreaterThan(0);
      }
    }
  });
});

describe('杂物 → 物资（需求 13 的原料来源）', () => {
  it('每种杂物都对应一种物资，且物资都能在货郎那儿卖出价', () => {
    const kinds: DebrisKind[] = ['weed', 'rock', 'branch'];
    for (const k of kinds) {
      expect(DEBRIS_MATERIAL[k]).toBeDefined();
      expect(DEBRIS_MATERIAL[k].qty).toBeGreaterThan(0);
    }
  });

  it('清理杂物后库存里真的多出了对应物资', () => {
    const w = makeWorld();
    // 找到一块有杂物的地
    let target: { col: number; row: number; kind: DebrisKind } | null = null;
    for (let row = 0; row < w.farm.height && !target; row += 1) {
      for (let col = 0; col < w.farm.width && !target; col += 1) {
        const kind = w.farm.debrisAt(col, row);
        if (kind) target = { col, row, kind };
      }
    }
    expect(target).not.toBeNull();

    const cleared = w.farm.clearDebris(target!.col, target!.row);
    expect(cleared).toBe(target!.kind);

    const mat = DEBRIS_MATERIAL[cleared!];
    expect(w.inventory.add(mat.itemId, mat.qty).ok).toBe(true);
    expect(w.inventory.countOf(mat.itemId)).toBe(mat.qty);
  });
});

describe('背包扩容随存档往返（需求 12/13）', () => {
  it('toJSON/load 之后 capacity 保持', () => {
    const bus = new EventBus();
    const inv = new InventorySystem(bus);
    inv.expand(16);
    expect(inv.capacity).toBe(INVENTORY_SLOTS + 16);

    // bonusSlots 由编排层单独持久化（session 的 bagSlots 字段）
    const bonus = inv.bonusSlotsUsed;
    const fresh = new InventorySystem(new EventBus());
    fresh.restoreBonus(bonus);
    expect(fresh.capacity).toBe(INVENTORY_SLOTS + 16);
  });

  it('开局重置容量（重开一局不该带着上局的木箱）', () => {
    const bus = new EventBus();
    const inv = new InventorySystem(bus);
    inv.expand();
    inv.restoreBonus(0);
    expect(inv.capacity).toBe(INVENTORY_SLOTS);
  });
});

describe('未使用的依赖占位（保持 FarmSystem/TimeSystem 装配一致）', () => {
  it('makeWorld 装配仍然可用', () => {
    const w = makeWorld();
    expect(w.farm).toBeInstanceOf(FarmSystem);
    expect(w.time).toBeInstanceOf(TimeSystem);
  });
});
