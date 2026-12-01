/**
 * 界面路由骨架（页面级路由，不拆 Phaser 场景）。
 *
 * ## 为什么要有这一层
 *
 * 早期版本所有功能面板都堆在 UIScene 里扁平同级开关，没有路由栈、没有返回层级，
 * 主界面职责过载。按人机交互课程的信息架构思路，先把功能按**任务域**分区，
 * 再由一个统一的路由层记录「当前在哪个界面、从哪来、怎么返回」。
 *
 * 粒度选择：页面级路由。路由表登记的是界面（功能页 / 枢纽 / 主界面），
 * 而不是把现有 Phaser Scene 再拆开 —— 场景拆分牵涉跨场景状态共享与 e2e 坐标重做，
 * 留待后续批次。本模块是纯逻辑（不 import Phaser），路由表与导航栈可独立单测；
 * 真正的面板打开 / 关闭仍由 UIScene 现有 toggle 方法执行，路由层只负责登记与回溯。
 *
 * ## 任务域分组
 *
 * | 域        | 路由 id                                      | 功能                 |
 * | --------- | -------------------------------------------- | -------------------- |
 * | home      | home                                         | 游玩主界面（Farm+HUD） |
 * | menu      | menu                                         | 菜单枢纽（抽屉入口）   |
 * | trade     | shop / craft / delivery                      | 经营交易             |
 * | journal   | collection / fish / skill                    | 成长图鉴             |
 * | animal    | animal / barn                                | 畜牧                 |
 * | social    | quest                                        | 社交任务             |
 * | system    | volume / speed / slot / help / export / import | 系统设置 / 存档   |
 *
 * 首批（2026-12-01）：落地路由表 + 导航栈 + 菜单枢纽与系统域接入；
 * 经营 / 图鉴 / 畜牧 / 社交各域的界面化与分组入口分批接入。
 */

/** 任务域标识 */
export type RouteDomain =
  | 'home'
  | 'menu'
  | 'trade'
  | 'journal'
  | 'animal'
  | 'social'
  | 'system';

/** 一条路由的静态登记信息 */
export interface RouteDef {
  /** 路由 id，与面板 / 场景对应 */
  id: string;
  /** 界面中文名（菜单分组 / 文档展示用） */
  label: string;
  /** 所属任务域 */
  domain: RouteDomain;
}

/** 域中文名（界面分组标题、报告口径统一出处） */
export const DOMAIN_LABELS: Record<RouteDomain, string> = {
  home: '游玩主界面',
  menu: '菜单枢纽',
  trade: '经营交易',
  journal: '成长图鉴',
  animal: '畜牧',
  social: '社交任务',
  system: '系统设置',
};

/** 路由表：id → 登记信息。增删界面时只改这里。 */
export const ROUTES: Record<string, RouteDef> = {
  home: { id: 'home', label: '主界面', domain: 'home' },
  menu: { id: 'menu', label: '菜单', domain: 'menu' },

  shop: { id: 'shop', label: '货郎买卖', domain: 'trade' },
  craft: { id: 'craft', label: '制造', domain: 'trade' },
  delivery: { id: 'delivery', label: '出货箱', domain: 'trade' },

  collection: { id: 'collection', label: '图鉴成就', domain: 'journal' },
  fish: { id: 'fish', label: '鱼图鉴', domain: 'journal' },
  skill: { id: 'skill', label: '技能', domain: 'journal' },

  animal: { id: 'animal', label: '牲畜信息', domain: 'animal' },
  barn: { id: 'barn', label: '棚舍管理', domain: 'animal' },

  quest: { id: 'quest', label: '告示板委托', domain: 'social' },

  volume: { id: 'volume', label: '音量', domain: 'system' },
  speed: { id: 'speed', label: '流速', domain: 'system' },
  slot: { id: 'slot', label: '时空管理', domain: 'system' },
  help: { id: 'help', label: '说明', domain: 'system' },
  export: { id: 'export', label: '导出存档', domain: 'system' },
  import: { id: 'import', label: '导入存档', domain: 'system' },
};

/** 取路由登记信息；未登记的 id 归到 system 兜底（不应出现，便于排错） */
export function routeDef(id: string): RouteDef {
  return ROUTES[id] ?? { id, label: id, domain: 'system' };
}

/**
 * 导航栈：记录当前界面路径，支持前进压栈、返回弹栈、整体复位。
 *
 * 这是页面级路由的回溯基础：玩家从主界面进菜单、再进某功能页，
 * 返回时按栈逐层退回到上一级，而不是所有面板互相平级、关一个就直接回主界面。
 *
 * 栈里只存路由 id；是否真的打开 / 关闭对应面板由场景层（UIScene）执行。
 */
export class RouteStack {
  private stack: string[] = [];

  /** 当前所在路由；栈空视为主界面 home。 */
  current(): string {
    return this.stack[this.stack.length - 1] ?? 'home';
  }

  /** 进入某界面：压栈。返回进入后的当前路由。 */
  navigate(id: string): string {
    this.stack.push(id);
    return this.current();
  }

  /** 返回上一级：弹栈。返回退栈后的当前路由；已在主界面则保持 home。 */
  back(): string {
    if (this.stack.length > 0) this.stack.pop();
    return this.current();
  }

  /** 整体复位到主界面（关闭全部功能页时调用）。 */
  reset(): void {
    this.stack = [];
  }

  /** 栈深（不含 home 基态）。 */
  get depth(): number {
    return this.stack.length;
  }
}
