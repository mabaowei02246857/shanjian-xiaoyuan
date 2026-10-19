/**
 * 键值存储抽象。
 *
 * 为什么需要这一层：流程表 2.2 的完成标准要求「六模块均可在 Node 环境下导入，
 * 不依赖 Phaser」。但存档与埋点都要落盘，而 `localStorage` 只在浏览器里存在。
 * 若让系统层直接引用 `localStorage`，模块在 Node 下连导入都会抛错，单测无从谈起。
 *
 * 解法是把存储降级为一个接口，由装配层注入具体实现：
 *   - 浏览器 → `createDefaultStore()` 返回 localStorage 适配器
 *   - Node / 单测 → 同一个函数探测不到 localStorage，自动退回内存实现
 * 于是系统层只依赖 `KVStore` 接口，两端都能跑。
 */

/** 最小键值存储接口 */
export interface KVStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** 内存实现：Node 环境与单元测试使用 */
export function createMemoryStore(seed: Record<string, string> = {}): KVStore & { keys(): string[] } {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
    keys: () => [...map.keys()],
  };
}

/**
 * 默认实现：优先使用浏览器 localStorage，取不到则退回内存。
 *
 * 注意这里用 try/catch 而非 `typeof localStorage !== 'undefined'` ——
 * 浏览器的隐私模式与某些嵌入场景下 localStorage 存在但访问会抛异常，
 * 只做存在性判断会漏掉这些情况。
 */
export function createDefaultStore(): KVStore {
  try {
    const probe = '__sjy_probe__';
    globalThis.localStorage.setItem(probe, '1');
    globalThis.localStorage.removeItem(probe);
    return {
      get: (key) => globalThis.localStorage.getItem(key),
      set: (key, value) => {
        globalThis.localStorage.setItem(key, value);
      },
      remove: (key) => {
        globalThis.localStorage.removeItem(key);
      },
    };
  } catch {
    // 无 localStorage（Node）或不可写（隐私模式）：退回内存，功能不中断
    return createMemoryStore();
  }
}
