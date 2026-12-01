import { describe, expect, it } from 'vitest';

import { PALETTE, lerpColor } from '../src/data/palette';

/**
 * 有限色板的格式守底：色值必须落在合法 RGB 范围、且板内不出现重复色。
 * 重复色说明某两阶被写成了同一个值，像素块就分不出明暗层次。
 */
describe('有限色板', () => {
  const entries = Object.entries(PALETTE) as Array<[string, number]>;

  it('色板非空', () => {
    expect(entries.length).toBeGreaterThan(8);
  });

  it('每个色值都在 0x000000..0xffffff 内', () => {
    for (const [name, value] of entries) {
      expect(Number.isInteger(value), `${name} 必须是整数色值`).toBe(true);
      expect(value >= 0 && value <= 0xffffff, `${name}=${value.toString(16)} 越界`).toBe(true);
    }
  });

  it('板内色值不重复（暗/中/亮必须可区分）', () => {
    const seen = new Set<number>();
    for (const [name, value] of entries) {
      expect(seen.has(value), `${name} 与既有色重复 ${value.toString(16)}`).toBe(false);
      seen.add(value);
    }
  });
});

describe('颜色插值 lerpColor', () => {
  it('t=0 恒为起点色，t=1 恒为终点色', () => {
    expect(lerpColor(0x102030, 0x304050, 0)).toBe(0x102030);
    expect(lerpColor(0x102030, 0x304050, 1)).toBe(0x304050);
  });

  it('中点逐通道取算术平均并打包成 24 位色', () => {
    expect(lerpColor(0x102030, 0x304050, 0.5)).toBe(0x203040);
  });

  it('黑到白中点逐通道四舍五入到 128', () => {
    expect(lerpColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });

  it('红到蓝中点只混 R/B，G 通道保持 0', () => {
    expect(lerpColor(0xff0000, 0x0000ff, 0.5)).toBe(0x800080);
  });
});
