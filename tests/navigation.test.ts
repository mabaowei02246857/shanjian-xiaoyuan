import { describe, expect, it } from 'vitest';

import { RouteStack, ROUTES, DOMAIN_LABELS, routeDef } from '../src/scenes/navigation';

/**
 * 界面路由骨架护栏（scenes/navigation.ts）。
 *
 * 路由表把现有功能按任务域分组，导航栈记录从主界面进入的层级。这里锁住：
 * ① 栈空回到 home、压栈 / 弹栈 / 复位的回溯语义；② 已登记路由都归属已知任务域；
 * ③ 未登记 id 兜底到 system 而不是抛错。纯逻辑断言便宜，后续接界面时回溯错乱难查。
 */
describe('路由导航栈 RouteStack', () => {
  it('空栈默认回到主界面 home', () => {
    const r = new RouteStack();
    expect(r.current()).toBe('home');
    expect(r.depth).toBe(0);
  });

  it('进入界面压栈，当前路由随栈顶变化', () => {
    const r = new RouteStack();
    r.navigate('menu');
    expect(r.current()).toBe('menu');
    expect(r.depth).toBe(1);
    r.navigate('help');
    expect(r.current()).toBe('help');
    expect(r.depth).toBe(2);
  });

  it('返回逐层弹栈，退到主界面后保持 home', () => {
    const r = new RouteStack();
    r.navigate('menu');
    r.navigate('help');
    expect(r.back()).toBe('menu');
    expect(r.back()).toBe('home');
    expect(r.back()).toBe('home');
    expect(r.depth).toBe(0);
  });

  it('复位清空栈回到主界面', () => {
    const r = new RouteStack();
    r.navigate('menu');
    r.navigate('slot');
    r.reset();
    expect(r.current()).toBe('home');
    expect(r.depth).toBe(0);
  });
});

describe('路由表 ROUTES', () => {
  it('每条已登记路由都归属已知任务域，且域中文名齐全', () => {
    for (const def of Object.values(ROUTES)) {
      expect(Object.keys(DOMAIN_LABELS)).toContain(def.domain);
      expect(def.label.length).toBeGreaterThan(0);
    }
  });

  it('系统域包含音量 / 流速 / 时空 / 说明 / 导入导出', () => {
    for (const id of ['volume', 'speed', 'slot', 'help', 'export', 'import']) {
      expect(ROUTES[id], `缺少系统路由 ${id}`).toBeDefined();
      expect(ROUTES[id].domain).toBe('system');
    }
  });

  it('未登记的 id 兜底到 system 域，不抛错', () => {
    const def = routeDef('does-not-exist');
    expect(def.domain).toBe('system');
    expect(def.id).toBe('does-not-exist');
  });
});
