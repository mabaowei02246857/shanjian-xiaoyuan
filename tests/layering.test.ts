import { describe, expect, it } from 'vitest';

/**
 * 分层约束的静态检查 —— 把架构铁律变成会失败的用例。
 *
 * 立项文档 5.3 的三条约束与《技术栈》§3 的说明都是文字约定，靠人记；
 * 这里把其中可以静态判定的部分固定下来：一旦有人在系统层 import Phaser、
 * 或让系统层反向依赖场景层，测试会立刻变红，而不是等到某次重构才发现分层已经烂掉。
 *
 * 源码用 `import.meta.glob` 以原始文本读入，而不是走 node:fs ——
 * 这样测试只依赖 Vite 自带的类型（tsconfig 的 types 里无需引入 node），
 * 也就不会让 `process`、`Buffer` 这类 Node 全局变量悄悄溜进浏览器侧的代码。
 */

/** 读入 src 下全部 .ts 的原始文本 */
const RAW = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * 去掉注释再做关键词检查。
 * 否则「storage.ts 是唯一直接使用 localStorage 的地方」这种判断
 * 会被别的文件里一句「不依赖 localStorage」的注释误伤。
 * 这里只做粗粒度剥离（不区分字符串字面量），对本项目的源码足够用。
 */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

const FILES = Object.entries(RAW)
  .map(([path, raw]) => ({
    path,
    // '../src/systems/x.ts' → 'systems/x.ts'
    rel: path.replace(/^.*\/src\//, ''),
    text: stripComments(raw),
  }))
  .sort((a, b) => a.rel.localeCompare(b.rel));

/** 判断某个文件是否属于系统层（含数据层、类型层与事件总线） */
const isSystemLayer = (rel: string): boolean =>
  rel.startsWith('systems/') || rel.startsWith('data/') || rel.startsWith('types/') || rel.startsWith('bus/');

describe('分层约束', () => {
  it('src 下有源文件可供检查（避免检查对象为空导致假通过）', () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  it('系统层与数据层不 import Phaser', () => {
    const offenders = FILES.filter(
      (f) => isSystemLayer(f.rel) && /from\s+['"]phaser['"]/.test(f.text),
    ).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('只有场景层与入口 import Phaser', () => {
    const withPhaser = FILES.filter((f) => /from\s+['"]phaser['"]/.test(f.text)).map((f) => f.rel);
    for (const rel of withPhaser) {
      expect(rel.startsWith('scenes/') || rel === 'main.ts', `${rel} 不该直接依赖 Phaser`).toBe(true);
    }
    // 场景层确实在用 Phaser（反向确认上面的正则没写错）
    expect(withPhaser.length).toBeGreaterThan(0);
  });

  it('系统层与数据层不反向依赖场景层', () => {
    const offenders = FILES.filter(
      (f) => isSystemLayer(f.rel) && /from\s+['"][^'"]*scenes\//.test(f.text),
    ).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('只有 storage.ts 直接触碰 localStorage', () => {
    const offenders = FILES.filter(
      (f) => f.rel !== 'systems/storage.ts' && /\blocalStorage\b/.test(f.text),
    ).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('系统层不出现渲染相关的 Phaser 术语', () => {
    const banned = ['GameObjects', 'this.scene', 'setFillStyle', 'add.text(', 'Container('];
    for (const file of FILES.filter((f) => isSystemLayer(f.rel))) {
      for (const term of banned) {
        expect(file.text.includes(term), `${file.rel} 不应出现「${term}」`).toBe(false);
      }
    }
  });

  it('作物生长纯函数所在的文件里没有随机数', () => {
    const cropSystem = FILES.find((f) => f.rel === 'systems/cropSystem.ts');
    expect(cropSystem).toBeDefined();
    expect(/Math\.random/.test(cropSystem!.text)).toBe(false);
    expect(/Date\.now/.test(cropSystem!.text)).toBe(false);
  });

  it('src 里不出现 Node 专有全局变量（浏览器侧代码不得依赖它们）', () => {
    // 本项目的测试以 import.meta.glob 读取源码、刻意不引入 @types/node，
    // 因此这一条同时也保证了「测试不靠 Node 类型才能过」这件事不会悄悄退化。
    const banned = ['process.env', 'Buffer.', 'require(', '__dirname', '__filename'];
    const offenders: string[] = [];
    for (const file of FILES) {
      for (const term of banned) {
        if (file.text.includes(term)) offenders.push(`${file.rel} → ${term}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('六系统模块（流程表 2.2）', () => {
  const REQUIRED = [
    'systems/timeSystem.ts',
    'systems/cropSystem.ts',
    'systems/inventorySystem.ts',
    'systems/economySystem.ts',
    'systems/relationSystem.ts',
    'systems/saveSystem.ts',
  ];

  it.each(REQUIRED)('%s 存在', (rel) => {
    expect(FILES.some((f) => f.rel === rel), `缺少 ${rel}`).toBe(true);
  });

  it('六个模块都不依赖 Phaser，因此可在 Node 下单测', () => {
    for (const rel of REQUIRED) {
      const file = FILES.find((f) => f.rel === rel)!;
      expect(/from\s+['"]phaser['"]/.test(file.text), `${rel} 依赖了 Phaser`).toBe(false);
    }
  });
});

describe('埋点约束（约束三）', () => {
  it('玩法代码（系统层与场景层）里不出现 analytics 调用', () => {
    // 允许清单只有两处装配代码：context.ts 负责挂载埋点，session.ts 负责在存/清档时
    // 调用 flush 把记录落盘。二者都是生命周期操作，不是玩法埋点。
    const allowed = new Set(['systems/analyticsSystem.ts', 'context.ts', 'session.ts']);
    const offenders = FILES.filter((f) => {
      if (allowed.has(f.rel)) return false;
      // 匹配 analytics.xxx( 形式的调用
      return /\banalytics\s*\.\s*\w+\s*\(/.test(f.text);
    }).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('埋点系统自身只订阅事件，不主动 emit 玩法事件', () => {
    const file = FILES.find((f) => f.rel === 'systems/analyticsSystem.ts')!;
    expect(/bus\.emit\(/.test(file.text)).toBe(false);
  });
});
