import { describe, expect, it } from 'vitest';

import {
  MENU_ROWS,
  MENU_PANEL_Y,
  MENU_PANEL_H,
  MENU_ROW_H,
  MENU_ROW_TOP,
  menuLayout,
} from '../src/scenes/menuLayout';

/**
 * 菜单布局护栏。
 *
 * 菜单行数由 MENU_ROWS 元组派生，面板高随行数自适应。这里锁住两条容易
 * 静默坏掉的性质：① 追加菜单项后面板底边仍在 640 视口内；② 导出/导入
 * 两行在位且顺序正确、按钮中心落在面板内。布局坐标是测试与实现之间最脆
 * 的耦合点，纯数据断言便宜，面板被切屏外排查昂贵。
 */
describe('菜单布局', () => {
  it('导出 / 导入存档两行在位，且导入排在导出之后', () => {
    const exportIdx = MENU_ROWS.indexOf('export');
    const importIdx = MENU_ROWS.indexOf('import');
    expect(exportIdx, '缺少 export 行').toBeGreaterThanOrEqual(0);
    expect(importIdx, '缺少 import 行').toBeGreaterThanOrEqual(0);
    expect(importIdx).toBeGreaterThan(exportIdx);
  });

  it('面板高度随行数派生，底边不超出 640 视口', () => {
    expect(MENU_PANEL_H).toBe(MENU_ROW_TOP + MENU_ROWS.length * MENU_ROW_H + 12);
    expect(MENU_PANEL_Y).toBeGreaterThanOrEqual(0);
    expect(MENU_PANEL_Y + MENU_PANEL_H).toBeLessThanOrEqual(640);
  });

  it('快照里各行按钮中心 y 单调递增，末行仍在面板内', () => {
    const L = menuLayout();
    const ys = [
      L.dayButtonY,
      L.shopButtonY,
      L.craftButtonY,
      L.fishButtonY,
      L.helpButtonY,
      L.minimapButtonY,
      L.volumeButtonY,
      L.speedButtonY,
      L.slotsButtonY,
      L.exportButtonY,
      L.importButtonY,
      L.titleButtonY,
    ];
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i], `第 ${i} 行 y 未递增`).toBeGreaterThan(ys[i - 1]);
    }
    expect(L.titleButtonY).toBeLessThanOrEqual(MENU_PANEL_Y + MENU_PANEL_H);
  });
});
