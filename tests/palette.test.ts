import { describe, expect, it } from 'vitest';

import { PALETTE } from '../src/data/palette';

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
