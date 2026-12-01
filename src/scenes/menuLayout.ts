/**
 * 「菜单」面板与底部栏的布局 —— 与 bottomBarLayout 同一套路：
 * 这些数值既被 UIScene 用来画界面，也要暴露给自动化测试（smoke.mjs 要
 * 知道按钮画在哪才能点它）。测试若自己再算一遍公式，界面一改测试就静默失效。
 *
 * ## 为什么要有这个菜单（2026-10-02）
 *
 * 底部那一排按钮（下一天 / 货郎 / 清档重开）横向占了近 300 px，加上 8 格背包
 * 一共 764 px —— 在 960 的设计宽度里几乎铺满整条底边。而世界是「一屏一区」，
 * 屏幕下缘就等于区域下缘，于是这条底栏**压住了院子里真实存在的东西**：
 * 鸡舍的下半截、果园最下面一排树、出门要走的路。
 *
 * 把它们收进一个菜单，底部就只剩下背包格，遮挡大幅减少；
 * 「时间 / 下一天 / 清档重开」这类**不常点但要有入口**的操作，
 * 放进菜单反而更好找 —— 它们本来就不该和「每时每刻都要点」的背包抢地方。
 */

/** 菜单按钮（底部栏最右）的宽度 */
export const MENU_BUTTON_W = 64;

/** 菜单面板尺寸 */
export const MENU_PANEL_W = 268;

/** 面板内的头部信息区高度（节气 / 距秋分 / 流速 / 待播，共四行） */
export const MENU_HEAD_H = 96;

/** 菜单内按钮的行高与起始 y（相对面板顶） */
export const MENU_ROW_H = 35;
export const MENU_ROW_TOP = MENU_HEAD_H + 12;

/**
 * 菜单里各行的顺序 —— UI 与测试共用，改顺序只改这里。
 *
 * 2026-10-02：顶栏精简为「只留季节与钱」，流速 / 音量 / 制造 / 说明
 * 的入口全部落到这里；日期与待播种子也挪进头部。
 *
 * 2026-10-09：原来的「restart（清档重开）」改为「slots（时空管理）」——
 * 不再删档重来，而是多平行时空存档：在这里切换 / 新建 / 删除时空。
 *
 * 2026-11-22：追加 export / import（把当前存档导出为 JSON 文件、从 JSON 文件导入
 * 为一个新时空）。行数由本元组长度派生，增删项时不用再回来手改计数。
 *
 * 2026-12-01：追加 title（回到标题 / 存档选择页）——此前进农场后没有回程入口。
 */
export const MENU_ROWS = ['day', 'shop', 'craft', 'fish', 'help', 'minimap', 'volume', 'speed', 'slots', 'export', 'import', 'title'] as const;
export type MenuRowId = (typeof MENU_ROWS)[number];

/** 菜单行数（与上面的 MENU_ROWS 一一对应，由其长度派生） */
const MENU_ROW_COUNT = MENU_ROWS.length;

/**
 * 面板高度按行数算 —— 之前写死 442 只够 7 行，加到第 9 行时按钮已经压到
 * 面板外。增删菜单项时改 MENU_ROWS 即可，不用回来手调高度。
 */
export const MENU_PANEL_H = MENU_ROW_TOP + MENU_ROW_COUNT * MENU_ROW_H + 12;

/**
 * 面板左上角。
 *
 * ⚠️ **按 960 的基准写死，不要在这里做视口居中** —— 面板容器登记了
 * anchor('center')，横向平移由它统一负责（与说明面板、货郎摊同一套做法）。
 * 若这里再居中一次，两套居中会叠加，按钮集体跑偏 —— 这个坑项目里踩过：
 * `slotCenterX()` 内部已居中，外面再套锚点就是算两遍。
 * 测试点菜单里的按钮时，要额外加上 `modalShift()`（见 smoke.mjs）。
 */
export const MENU_PANEL_X = (960 - MENU_PANEL_W) / 2;
export const MENU_PANEL_Y = (640 - MENU_PANEL_H) / 2;

/** 面板内第 i 个按钮的中心 y（设计坐标，绝对 y；纵向不随窗口变化） */
export function menuRowCenterY(index: number): number {
  return MENU_PANEL_Y + MENU_ROW_TOP + index * MENU_ROW_H + MENU_ROW_H / 2 - 6;
}

/** 面板内按钮的中心 x（960 基准，不随视口变化） */
export const MENU_ROW_CENTER_X = MENU_PANEL_X + MENU_PANEL_W / 2;

/** 供测试读取的一份纯数据快照（960 基准；点击时另加 modalShift()） */
export function menuLayout() {
  const y = (id: MenuRowId) => menuRowCenterY(MENU_ROWS.indexOf(id));
  return {
    panelX: MENU_PANEL_X,
    panelY: MENU_PANEL_Y,
    panelW: MENU_PANEL_W,
    panelH: MENU_PANEL_H,
    rowCenterX: MENU_ROW_CENTER_X,
    dayButtonY: y('day'),
    shopButtonY: y('shop'),
    craftButtonY: y('craft'),
    fishButtonY: y('fish'),
    helpButtonY: y('help'),
    minimapButtonY: y('minimap'),
    volumeButtonY: y('volume'),
    speedButtonY: y('speed'),
    slotsButtonY: y('slots'),
    exportButtonY: y('export'),
    importButtonY: y('import'),
    titleButtonY: y('title'),
  };
}
