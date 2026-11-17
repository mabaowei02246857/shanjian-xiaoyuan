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
      expect(
        rel.startsWith('scenes/') || rel.startsWith('debug/') || rel === 'main.ts',
        `${rel} 不该直接依赖 Phaser`,
      ).toBe(true);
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

  it('指标换算所在的文件里不自己取时钟（必须可复现）', () => {
    // 与作物生长同一条纪律：computeMetrics 的 now 必须由调用方传入。
    // 一旦这里出现 Date.now()，同一份数据在不同时刻会算出不同的耗时，
    // 「实时指标」变成一个测不了的东西 —— 面板与报告也就失去了可比性。
    const metrics = FILES.find((f) => f.rel === 'systems/metricsSystem.ts');
    expect(metrics).toBeDefined();
    expect(/Date\.now/.test(metrics!.text), 'metricsSystem 不应自己读时钟').toBe(false);
    expect(/Math\.random/.test(metrics!.text), 'metricsSystem 不应使用随机数').toBe(false);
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
  it('玩法代码里不出现 analytics 调用（例外只有装配层、埋点自身与指标面板）', () => {
    // 允许清单只有两处装配代码：context.ts 负责挂载埋点，session.ts 负责在存/清档时
    // 调用 flush 把记录落盘。二者都是生命周期操作，不是玩法埋点。
    //
    // 5.6 追加第三处：指标面板。这条规则的目的是「采集行为不侵入玩法」，
    // 而指标面板是**已采集数据的读取方**——它是埋点系统的界面，不是玩法代码。
    // 它既不是玩法场景，也不参与任何游戏规则；把它的读/清空调用挡在门外，
    // 只会逼出一个没有意义的转发层。
    // 5.6 追加的第三、四处：
    //   dom/metricsPanel.ts —— 指标面板（v2 起由 Phaser 场景迁到 DOM 覆盖层，
    //     原 scenes/MetricsScene.ts 已删除）。它是**已采集数据的读取方**，
    //     每半秒 computeMetrics 现算现渲染，不含游戏规则也不参与任何判定；
    //   main.ts —— 入口/装配模块，场景数组、布局钩子与调试探针都在这里。
    //     它调的 analytics 只出现在 __SJY__.debug 下（给端到端测试读的只读探针），
    //     与同一处已经在调的 farm.plotAt / inventory.countOf 是同一类东西。
    //   debug/probes.ts —— 由 main.ts 抽出的调试/测试探针模块（与 main.ts 同属装配层），
    //     analytics 调用同样只服务于 __SJY__.debug 只读钩子，不参与玩法判定。
    // 玩法场景（FarmScene / UIScene / ShopScene …）与系统层仍然一律不得触碰 analytics。
    const allowed = new Set([
      'systems/analyticsSystem.ts',
      'context.ts',
      'session.ts',
      'dom/metricsPanel.ts',
      'main.ts',
      'debug/probes.ts',
    ]);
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
