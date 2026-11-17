import { describe, expect, it } from 'vitest';

import {
  UI_COLORS,
  UI_COLOR_USAGE,
  UI_DIALOGUE,
  UI_FONT_FAMILY,
  UI_FONT_SIZE,
  UI_HOTBAR_SLOTS,
  UI_LINE_HEIGHT,
  UI_METRICS,
  UI_SLOT_STATES,
  UI_SPACING,
  uiCss,
  type UiColorName,
} from '../src/data/uiTokens';

/**
 * N11 视觉令牌层 —— 守护方案 4.2/4.3/5.x 给出的精确数值，
 * 防止后续界面各自硬编码导致令牌被架空。
 */

describe('八色色板（方案 4.2）', () => {
  it('恰好八色，色值与方案逐条一致', () => {
    expect(Object.keys(UI_COLORS)).toHaveLength(8);
    expect(UI_COLORS).toEqual({
      paper: 0xe9dfc7,
      ink: 0x2a2e27,
      indigo: 0x344a4a,
      bamboo: 0x657a4f,
      cinnabar: 0xa5432f,
      gold: 0xd1a24b,
      wood: 0x624631,
      water: 0x4d7881,
    });
  });

  it('八色互不重复，且每个色都有用途说明', () => {
    const values = Object.values(UI_COLORS);
    expect(new Set(values).size).toBe(values.length);
    for (const name of Object.keys(UI_COLORS) as UiColorName[]) {
      expect(UI_COLOR_USAGE[name].length).toBeGreaterThan(0);
    }
  });

  it('uiCss 输出 #rrggbb，与数字色值同源一致', () => {
    for (const name of Object.keys(UI_COLORS) as UiColorName[]) {
      const css = uiCss(name);
      expect(css).toMatch(/^#[0-9a-f]{6}$/);
      expect(parseInt(css.slice(1), 16)).toBe(UI_COLORS[name]);
    }
    expect(uiCss('paper')).toBe('#e9dfc7');
    expect(uiCss('cinnabar')).toBe('#a5432f');
  });
});

describe('字号与行高（方案 4.3）', () => {
  it('正文不小于 14px', () => {
    expect(UI_FONT_SIZE.body).toBeGreaterThanOrEqual(14);
  });

  it('重点文字落在 18–24px 区间', () => {
    expect(UI_FONT_SIZE.emphasis).toBeGreaterThanOrEqual(18);
    expect(UI_FONT_SIZE.title).toBeLessThanOrEqual(24);
    expect(UI_FONT_SIZE.title).toBeGreaterThanOrEqual(18);
  });

  it('字号单调递增', () => {
    expect(UI_FONT_SIZE.body).toBeLessThan(UI_FONT_SIZE.bodyLarge);
    expect(UI_FONT_SIZE.bodyLarge).toBeLessThanOrEqual(UI_FONT_SIZE.emphasis);
    expect(UI_FONT_SIZE.emphasis).toBeLessThanOrEqual(UI_FONT_SIZE.title);
  });

  it('行高约 1.6', () => {
    expect(UI_LINE_HEIGHT).toBeCloseTo(1.6, 5);
  });
});

describe('间距刻度', () => {
  it('全为正数且单调递增', () => {
    const list = Object.values(UI_SPACING);
    for (const v of list) expect(v).toBeGreaterThan(0);
    for (let i = 1; i < list.length; i += 1) {
      expect(list[i]).toBeGreaterThan(list[i - 1]);
    }
  });
});

describe('按钮 / 面板 / HUD 规格（方案 5.1 / 5.8）', () => {
  it('交互目标与按钮最小高度不低于 44px', () => {
    expect(UI_METRICS.minTarget).toBeGreaterThanOrEqual(44);
    expect(UI_METRICS.buttonMinHeight).toBeGreaterThanOrEqual(44);
  });

  it('顶部信息条不超过 40px，HUD 面积占比不超过 12%', () => {
    expect(UI_METRICS.hudBarMaxHeight).toBeLessThanOrEqual(40);
    expect(UI_METRICS.hudMaxAreaRatio).toBeLessThanOrEqual(0.12);
  });

  it('面板内边距取自间距刻度，描边为细边', () => {
    expect(Object.values(UI_SPACING)).toContain(UI_METRICS.panelPadding);
    expect(UI_METRICS.panelBorder).toBeLessThanOrEqual(2);
  });
});

describe('快捷栏与对话规格（方案 5.2 / 5.4）', () => {
  it('快捷栏为一条 10–12 格', () => {
    expect(UI_HOTBAR_SLOTS.min).toBe(10);
    expect(UI_HOTBAR_SLOTS.max).toBe(12);
  });

  it('槽位四状态齐备：选中 / 悬停 / 禁用 / 空', () => {
    expect([...UI_SLOT_STATES].sort()).toEqual(['disabled', 'empty', 'hover', 'selected']);
  });

  it('对话为底部约三分之一横条，独立头像，正文至多三行', () => {
    expect(UI_DIALOGUE.heightRatio).toBeCloseTo(1 / 3, 5);
    expect(UI_DIALOGUE.portraitSizes).toEqual([96, 112]);
    expect(UI_DIALOGUE.maxBodyLines).toBeGreaterThanOrEqual(2);
    expect(UI_DIALOGUE.maxBodyLines).toBeLessThanOrEqual(3);
  });
});

describe('字体角色（方案 4.3，选型待冻结仅落回退栈）', () => {
  it('非衬线与衬线角色齐备，回退栈非空', () => {
    expect(UI_FONT_FAMILY.sans.length).toBeGreaterThan(0);
    expect(UI_FONT_FAMILY.serif.length).toBeGreaterThan(0);
    expect(UI_FONT_FAMILY.sans).toContain('sans-serif');
    expect(UI_FONT_FAMILY.serif).toContain('serif');
  });
});
