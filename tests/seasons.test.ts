import { describe, expect, it } from 'vitest';

import { SEASONS } from '../src/data/seasons';

/**
 * 节气色彩系统的数据完整性。
 *
 * 这不是形式主义：FarmScene 直接拿这些色值上屏，一旦某个节气缺色
 * （undefined 数字参与位运算得到 NaN 色），画面会在换季瞬间坏掉，
 * 而这种错误 typecheck 未必拦得住（接口字段都在，值可以是非法的）。
 * 数据测试便宜，坏屏排查昂贵。
 */
describe('节气色彩系统数据', () => {
  it('八个节气都有完整的颜色定义', () => {
    expect(SEASONS).toHaveLength(8);
    for (const season of SEASONS) {
      expect(season.colors, `${season.name} 缺少 colors`).toBeDefined();
      for (const [key, value] of Object.entries(season.colors)) {
        expect(
          Number.isInteger(value) && value >= 0 && value <= 0xffffff,
          `${season.name}.colors.${key} 不是合法的 0xRRGGBB 色值：${value as number}`,
        ).toBe(true);
      }
    }
  });

  it('每个节气都有农谚与视觉基调文字（世界状态回声的素材）', () => {
    for (const season of SEASONS) {
      expect(season.proverb.length, `${season.name} 缺农谚`).toBeGreaterThan(3);
      expect(season.palette.length, `${season.name} 缺视觉基调文字`).toBeGreaterThan(1);
    }
  });

  it('相邻节气颜色不同 —— 否则换季时画面看不出变化，系统名存实亡', () => {
    for (let i = 1; i < SEASONS.length; i += 1) {
      const prev = SEASONS[i - 1].colors;
      const curr = SEASONS[i].colors;
      const differs =
        prev.sky !== curr.sky ||
        prev.soilRaw !== curr.soilRaw ||
        prev.soilTilled !== curr.soilTilled ||
        prev.soilWet !== curr.soilWet;
      expect(differs, `${SEASONS[i - 1].name} 与 ${SEASONS[i].name} 的颜色完全相同`).toBe(true);
    }
  });

  it('湿土恒比干土深 —— 浇水必须从颜色上可读（H2 即时反馈链的视觉基础）', () => {
    for (const season of SEASONS) {
      expect(
        season.colors.soilWet < season.colors.soilTilled,
        `${season.name} 的湿土没有比整地土更深：wet=${season.colors.soilWet} tilled=${season.colors.soilTilled}`,
      ).toBe(true);
    }
  });
});
