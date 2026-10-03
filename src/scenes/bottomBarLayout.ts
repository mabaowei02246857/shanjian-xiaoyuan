import { HOTBAR_GAP, HOTBAR_SLOT, HOTBAR_Y } from '../config';
import { viewportWidth } from '../layout';
import { INVENTORY_SLOTS } from '../systems/inventorySystem';
import { MENU_BUTTON_W } from './menuLayout';

/**
 * 底部工具栏与操作按钮的布局。
 *
 * 为什么单独成一个模块：这些数值既被 UIScene 用来画界面，也要暴露给
 * 自动化测试（scripts/smoke.mjs 需要知道按钮画在哪才能点它）。
 * 若测试自己再算一遍公式，界面一改测试就静默失效 —— 所以让两边读同一份定义。
 *
 * ## 从常量改成函数（2026-10-01）
 *
 * 画布改成铺满窗口之后，可视宽度不再固定为 960，底部这一条必须**按当前视口宽度居中**。
 * 如果还按 960 居中，在 16:9 的屏幕上整套工具栏会明显偏左 —— 空出右侧一大片。
 * 于是 `TOOLBAR_X` 这类常量全部改成 `toolbarX()` 这样的函数。
 *
 * 坐标仍是**设计空间**的值；画布与它的比例由相机缩放补回来（见 renderScale.ts）。
 */

/** 工具栏整体宽度：8 格 + 7 个间距。与视口宽度无关，只跟背包格数有关 */
export const HOTBAR_WIDTH = INVENTORY_SLOTS * HOTBAR_SLOT + (INVENTORY_SLOTS - 1) * HOTBAR_GAP;

/**
 * 操作按钮宽度与间距。
 *
 * 2026-10-02：底部**只剩一个「菜单」按钮** —— 下一天 / 货郎 / 清档重开
 * 全部收进菜单（见 menuLayout.ts 的注释）。那条横排曾占近 300 px，
 * 压住了鸡舍、果园下沿和出门的路；收进菜单后底部只剩背包格。
 */
export const BUTTON_W = MENU_BUTTON_W;
export const BUTTON_GAP = 0;

/** 工具栏 + 菜单按钮的总宽，用于整体居中 */
export const BOTTOM_WIDTH = HOTBAR_WIDTH + 16 + MENU_BUTTON_W;

/** 底部整条（工具栏 + 菜单按钮）的左边界 —— 按视口宽度居中 */
export function toolbarX(vw: number = viewportWidth()): number {
  return (vw - BOTTOM_WIDTH) / 2;
}

/** 菜单按钮左边界（底部栏最右） */
export const menuButtonX = (vw?: number): number => toolbarX(vw) + HOTBAR_WIDTH + 16;

/** 工具栏与按钮的垂直中心线。纵向布局不随窗口变化 */
export const SLOT_CENTER_Y = HOTBAR_Y + HOTBAR_SLOT / 2;

/** 第 i 个背包格的中心 x */
export function slotCenterX(index: number, vw?: number): number {
  return toolbarX(vw) + index * (HOTBAR_SLOT + HOTBAR_GAP) + HOTBAR_SLOT / 2;
}

/** 供测试读取的一份纯数据快照（不含函数，可直接 JSON 序列化） */
export function bottomBarLayout(vw: number = viewportWidth()) {
  return {
    hotbarY: HOTBAR_Y,
    hotbarSlot: HOTBAR_SLOT,
    hotbarGap: HOTBAR_GAP,
    slots: INVENTORY_SLOTS,
    buttonW: BUTTON_W,
    buttonCenterY: SLOT_CENTER_Y,
    menuButtonX: menuButtonX(vw) + MENU_BUTTON_W / 2,
    // 背包格的左边界。测试采样格子像素时要从它算起 —— 自己再推一遍公式，
    // 布局一改就静默错位（踩过：三按钮收进菜单后，旧公式算出的采样区落在空白上）
    toolbarX: toolbarX(vw),
  };
}
