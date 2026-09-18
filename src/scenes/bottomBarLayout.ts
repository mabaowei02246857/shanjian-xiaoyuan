import { HOTBAR_GAP, HOTBAR_SLOT, HOTBAR_Y, VIEW_WIDTH } from '../config';
import { INVENTORY_SLOTS } from '../systems/inventorySystem';

/**
 * 底部工具栏与操作按钮的布局常量。
 *
 * 为什么单独成一个模块：这些数值既被 UIScene 用来画界面，也要暴露给
 * 自动化测试（scripts/smoke.mjs 需要知道按钮画在哪才能点它）。
 * 若测试自己再算一遍公式，界面一改测试就静默失效 —— 所以让两边读同一份定义。
 *
 * 坐标全部是**设计空间**（960×640）下的值；实际画布是它的 RENDER_SCALE 倍，
 * 由相机缩放补回来（见 renderScale.ts）。
 */

/** 工具栏整体宽度：8 格 + 7 个间距 */
export const HOTBAR_WIDTH = INVENTORY_SLOTS * HOTBAR_SLOT + (INVENTORY_SLOTS - 1) * HOTBAR_GAP;

/** 操作按钮宽度与间距 */
export const BUTTON_W = 84;
export const BUTTON_GAP = 12;

/** 三个操作按钮的顺序：下一天 → 货郎 → 清档重开 */
export const BUTTON_COUNT = 3;

/** 工具栏 + 三个按钮的总宽，用于整体居中 */
export const BOTTOM_WIDTH = HOTBAR_WIDTH + 16 + BUTTON_W * BUTTON_COUNT + BUTTON_GAP * (BUTTON_COUNT - 1);

export const TOOLBAR_X = (VIEW_WIDTH - BOTTOM_WIDTH) / 2;
export const DAY_BUTTON_X = TOOLBAR_X + HOTBAR_WIDTH + 16;
export const SHOP_BUTTON_X = DAY_BUTTON_X + BUTTON_W + BUTTON_GAP;
export const RESTART_BUTTON_X = SHOP_BUTTON_X + BUTTON_W + BUTTON_GAP;

/** 工具栏与按钮的垂直中心线 */
export const SLOT_CENTER_Y = HOTBAR_Y + HOTBAR_SLOT / 2;

/** 第 i 个背包格的中心 x */
export function slotCenterX(index: number): number {
  return TOOLBAR_X + index * (HOTBAR_SLOT + HOTBAR_GAP) + HOTBAR_SLOT / 2;
}

/** 供测试读取的一份纯数据快照（不含函数，可直接 JSON 序列化） */
export const BOTTOM_BAR_LAYOUT = {
  hotbarY: HOTBAR_Y,
  hotbarSlot: HOTBAR_SLOT,
  hotbarGap: HOTBAR_GAP,
  slots: INVENTORY_SLOTS,
  buttonW: BUTTON_W,
  buttonCenterY: SLOT_CENTER_Y,
  dayButtonX: DAY_BUTTON_X + BUTTON_W / 2,
  shopButtonX: SHOP_BUTTON_X + BUTTON_W / 2,
  restartButtonX: RESTART_BUTTON_X + BUTTON_W / 2,
} as const;
