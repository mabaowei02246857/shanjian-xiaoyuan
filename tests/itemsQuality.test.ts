import { describe, expect, it } from 'vitest';

import { CROPS } from '../src/data/crops';
import {
  ITEM_BY_ID,
  QUALITY_PRICE_MULT,
  baseProduceId,
  collectionGroupOf,
  collectionTotalOf,
  produceId,
  qualityOf,
  qualityProduceId,
} from '../src/data/items';

/**
 * A1 作物品质分级的数据层单测：派生条目价格、编号归一化与图鉴分母口径。
 * 物品表是纯数据，可在 Node 下直接断言。
 */
describe('品质派生条目', () => {
  it('每种作物都派生优质 / 极品两条，价格按倍率四舍五入取整', () => {
    for (const crop of CROPS) {
      const base = ITEM_BY_ID.get(produceId(crop.id));
      expect(base, `基础收成 ${crop.id} 应在物品表`).toBeDefined();
      const basePrice = base!.price;

      for (const quality of ['silver', 'gold'] as const) {
        const id = qualityProduceId(crop.id, quality);
        const item = ITEM_BY_ID.get(id);
        expect(item, `品质条目 ${id} 应在物品表`).toBeDefined();
        expect(item!.kind).toBe('produce');
        expect(item!.cropId).toBe(crop.id);
        expect(item!.price).toBe(Math.round(basePrice * QUALITY_PRICE_MULT[quality]));
        expect(item!.name).toContain(crop.name);
      }
    }
  });

  it('普通档沿用基础编号，不另生条目；优质/极品带后缀', () => {
    expect(qualityProduceId('C01', 'normal')).toBe('produce:C01');
    expect(qualityProduceId('C01', 'silver')).toBe('produce:C01#silver');
    expect(qualityProduceId('C01', 'gold')).toBe('produce:C01#gold');
  });

  it('归一化剥离品质后缀，品质识别与之一致', () => {
    expect(baseProduceId('produce:C01#gold')).toBe('produce:C01');
    expect(baseProduceId('produce:C12#silver')).toBe('produce:C12');
    expect(baseProduceId('produce:fish')).toBe('produce:fish');

    expect(qualityOf('produce:C01')).toBe('normal');
    expect(qualityOf('produce:C01#silver')).toBe('silver');
    expect(qualityOf('produce:C01#gold')).toBe('gold');
  });

  it('鱼、野外采集与加工品不参与作物品质派生', () => {
    expect(ITEM_BY_ID.has('produce:fish#gold')).toBe(false);
    expect(ITEM_BY_ID.has('produce:berry#gold')).toBe(false);
    expect(ITEM_BY_ID.has('produce:preserve#gold')).toBe(false);
  });
});

describe('品质条目的图鉴口径（A7 兼容）', () => {
  it('品质条目归一后归入作物组，但图鉴分母只计基础条目', () => {
    expect(collectionGroupOf('produce:C01#silver')).toBe('crop');
    expect(collectionGroupOf('produce:C01#gold')).toBe('crop');

    const cropTotal = collectionTotalOf('crop');
    expect(cropTotal).toHaveLength(CROPS.length);
    for (const id of cropTotal) {
      expect(qualityOf(id)).toBe('normal');
      expect(id).not.toContain('#');
    }
  });
});
