import { HOTBAR_GAP, HOTBAR_SLOT } from '../config';
import { viewportHeight, viewportWidth } from '../layout';
import { TOOLS } from '../data/tools';
import { INVENTORY_SLOTS } from '../systems/inventorySystem';
import { MENU_BUTTON_W } from './menuLayout';

/**
 * 底部整条 HUD 的布局：**工具 + 背包 + 菜单，同一条横排**。
 *
 * 为什么单独成一个模块：这些数值既被 UIScene 用来画界面，也要暴露给
 * 自动化测试（scripts/smoke.mjs 需要知道按钮画在哪才能点它）。
 * 若测试自己再算一遍公式，界面一改测试就静默失效 —— 所以让两边读同一份定义。
 *
 * ## 为什么改成单行横排（2026-10-08）
 *
 * 原来是「工具条在左侧竖排（y 196~412）+ 背包在底部横排」。
 * 试玩反馈是**鸡舍被背包栏遮住**。截图查下来根因不在 UI 大小，而是两条叠加：
 *
 *  1. **相机在「一屏一区」下 scrollY 恒为 0** —— 区域正好 640 高 = 一屏高，
 *     `setBounds` 把相机钳在区域顶，于是底部栏必然盖住区域下沿（574 起 66px）。
 *     角色走到区域下方 2/3 时，连人带牌子都在这条挡住带里。
 *  2. **工具条占着左半边** —— y 196~412 一竖条，而底部横排右侧本来是空的。
 *     它本来就能并进底部，却单独吃掉左侧一大块世界面积。
 *
 * 单行之后：底部只占一条（48px），**左右两侧完全让给世界**；
 * 工具与背包并排，「手上的活」与「包里的东西」一眼能对上
 * （与参考的星露谷布局一致：快捷栏居中贴底，工具在左、背包在右）。
 *
 * ## 为什么整条居中而不是贴左
 * 画布铺满窗口后视口宽度会变，写死坐标会整体偏到一边（2026-10-01 踩过）。
 * 居中还有个好处：视线自然落在画面中下方，操作区不偏。
 *
 * ## 为什么贴底而不是留边距
 * 参考里快捷栏是**贴底**的 —— 贴着下沿才不占世界面积。
 * 所以 y 直接由 `viewportHeight()` 推：画布变高变矮时它自动跟着贴底。
 */
export const TOOL_SLOT = HOTBAR_SLOT;
export const TOOL_GAP = HOTBAR_GAP;
/** 工具组与背包组之间的间隔（比格间距大，两组要能一眼分开） */
export const GROUP_GAP = 20;

export const TOOL_COUNT = TOOLS.length;

/** 工具组占的宽度 */
export const TOOL_STRIP_W = TOOL_COUNT * TOOL_SLOT + (TOOL_COUNT - 1) * TOOL_GAP;

/** 背包组占的宽度 */
export const HOTBAR_WIDTH = INVENTORY_SLOTS * HOTBAR_SLOT + (INVENTORY_SLOTS - 1) * HOTBAR_GAP;

/** 背包组起始 x（相对整条左边界） */
export const HOTBAR_OFFSET_X = TOOL_STRIP_W + GROUP_GAP;

/** 菜单按钮左边界（相对整条左边界） */
export const MENU_OFFSET_X = HOTBAR_OFFSET_X + HOTBAR_WIDTH + GROUP_GAP;

/** 整条总宽：工具 + 背包 + 菜单 + 两段间隔 */
export const BOTTOM_WIDTH = MENU_OFFSET_X + MENU_BUTTON_W;

/** 底部这一条的高度（含上下各 4px 的呼吸），供相机算「被遮住多少」用 */
export const HUD_BOTTOM_H = HOTBAR_SLOT + 8;

/** 操作按钮宽度（沿用菜单按钮的尺寸） */
export const BUTTON_W = MENU_BUTTON_W;
export const BUTTON_GAP = 0;

/** 底部整条的左边界 x，按视口宽度居中 */
export function toolbarX(vw: number = viewportWidth()): number {
  return (vw - BOTTOM_WIDTH) / 2;
}

/** 第 i 个工具格的中心 x */
export function toolCenterX(i: number, vw?: number): number {
  return toolbarX(vw) + TOOL_SLOT / 2 + i * (TOOL_SLOT + TOOL_GAP);
}

/** 第 i 个背包格的中心 x */
export function slotCenterX(i: number, vw?: number): number {
  return toolbarX(vw) + HOTBAR_OFFSET_X + HOTBAR_SLOT / 2 + i * (HOTBAR_SLOT + HOTBAR_GAP);
}

/** 菜单按钮左边界 */
export const menuButtonX = (vw?: number): number => toolbarX(vw) + MENU_OFFSET_X;

/**
 * 这一条所有元素共用的中心线 y —— **贴视口下沿**。
 *
 * 原来是 `HOTBAR_Y + …`（写死 574），画布铺满后视口高度会变，
 * 贴底的位置也得跟着变，所以这里现算。
 */
export const SLOT_CENTER_Y = (): number => viewportHeight() - HOTBAR_SLOT / 2 - 4;

/** 供测试读取的一份纯数据快照（不含函数，可直接 JSON 序列化） */
export function bottomBarLayout(vw: number = viewportWidth()) {
  return {
    hotbarSlot: HOTBAR_SLOT,
    hotbarGap: HOTBAR_GAP,
    slots: INVENTORY_SLOTS,
    toolCount: TOOL_COUNT,
    toolSlot: TOOL_SLOT,
    buttonW: BUTTON_W,
    buttonCenterY: SLOT_CENTER_Y(),
    menuButtonX: menuButtonX(vw) + MENU_BUTTON_W / 2,
    // 工具条左边界。测试采样工具图标像素时要从它算起 ——
    // 自己再推一遍公式，布局一改就静默错位
    toolbarX: toolbarX(vw),
    toolsX: toolCenterX(0, vw),
    hotbarX: slotCenterX(0, vw),
    totalW: BOTTOM_WIDTH,
  };
}