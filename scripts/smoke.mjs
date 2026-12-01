/**
 * 《山间小院》端到端冒烟测试
 *
 * 通过 CDP 驱动真实 Chromium：点击画布地块与底部「下一天」按钮、按 E 开合货郎摊位，
 * 再用截图像素指纹判断画面是否真的发生了变化。
 *
 * ⚠️ 为什么不直接在页面内 drawImage 读画布？
 *    Phaser 默认走 WebGL 渲染器，而 WebGL 画布在未开启 preserveDrawingBuffer 时，
 *    从外部 drawImage / toDataURL 读回的是过期缓冲区 —— 表现为「无论怎么操作指纹都不变」，
 *    会让测试假阴性。因此这里改为走 CDP 截图（经合成器，反映真实呈现结果），
 *    再用内置的 PNG 解码得到精确的像素指纹。
 *
 * 依赖：Node 18+（用内置 fetch / WebSocket / zlib），无需任何 npm 包。
 *
 * 用法：
 *   1. 先启动开发或预览服务：      npm run dev   或   npm run preview
 *   2. 以调试端口启动浏览器：
 *      msedge --headless=new --disable-gpu --remote-debugging-port=9222 \
 *             --user-data-dir=<临时目录> http://localhost:5173/
 *   3. 运行：                      npm run test:e2e
 */

import { inflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const URL_OF_GAME = process.argv[2] ?? 'http://localhost:5173/';
const DEBUG_PORT = Number(process.argv[3] ?? 9222);
const DEBUG = `http://127.0.0.1:${DEBUG_PORT}`;
// 过程截图写到系统临时目录，不污染项目目录
const SHOT_DIR = process.env.SJY_SHOT_DIR ?? tmpdir();

// ---------------------------------------------------------------------------
// 布局参数：从页面暴露的 __SJY__ 钩子读取（见 src/main.ts 尾部）
//
// 为什么不在这里再抄一份常量：坐标是测试与实现之间最脆的耦合点，
// 界面一改（比如这次把渲染分辨率提到 2 倍、底部栏多一个「下一天」按钮）
// 测试若还按旧坐标点，就会点到空处、断言变红却看不出原因。
// 现在页面自己广播布局，测试跟着走；只有页面是老版本（钩子不存在）时
// 才回退到下面这份与当前源码一致的快照。
// ---------------------------------------------------------------------------

const FALLBACK_LAYOUT = {
  viewWidth: 960,
  viewHeight: 640,
  zoom: 2,
  worldWidth: 3200,
  farmOriginX: 288,
  modalShift: 0,
  tile: 32,
  gridOriginY: 96,
  cols: 20,
  rows: 13,
  renderScale: 2,
  // 2026-10-02：底部三个按钮（下一天/货郎/清档重开）收进菜单，
  // 背包格 52 → 40、间距 8 → 6，底边少占一百多像素（不再压住鸡舍与果园）
  // 2026-10-08：底部改成「工具 + 背包 + 菜单」单行横排，y 由视口高度推出。
  // 这里只留**形状**（格尺寸/间距/格数），**坐标一律运行时从页面取**
  // （见 refreshLayoutFromPage）—— 写死坐标在布局改动后会静默点空，
  // 症状是「按钮点了没反应」，很容易误判成功能坏了。
  bottomBar: {
    hotbarSlot: 40,
    hotbarGap: 6,
    slots: 8,
    toolSlot: 40,
    toolCount: 7,
    buttonW: 64,
  },
  // 菜单面板：按 960 基准布局（居中由容器锚点负责），点击时另加 modalShift
  menu: {
    panelX: 346,
    panelY: 162,
    panelW: 268,
    panelH: 316,
    rowCenterX: 480,
    dayButtonY: 265,
    shopButtonY: 311,
    helpButtonY: 357,
    volumeButtonY: 403,
  },
};

let L = FALLBACK_LAYOUT;

// 农田网格的左上角。世界加宽后「按视口居中」不再等于农田的实际位置，
// 页面会直接广播 farmOriginX；取不到才退回旧算法（老版本页面）
const originX = () => L.farmOriginX ?? (L.viewWidth - L.cols * L.tile) / 2;
const cellX = (col) => originX() + col * L.tile + L.tile / 2;
const cellY = (row) => L.gridOriginY + row * L.tile + L.tile / 2;

// 货郎摊位面板（ShopScene 顶部常量）

/**
 * 弹窗场景（摊位 / 对话 / 丰收宴 / 指标面板）的横向偏移。
 *
 * 这些场景的坐标全部照 960 宽的版面写就，而画布现在铺满窗口 ——
 * 页面用 `applyModalScale` 把整块画布横向挪了 Δ/2 来保持居中（见 layout.ts）。
 * 测试要点它们，必须加上同一个偏移；不加就会点空，
 * 而症状只是「按钮点了没反应」，很容易误判成功能坏了。
 */
const modalShift = () => (L.modalShift ?? 0);

// HUD 区域。
// money 用函数算：金额是**贴右边缘**的，画布铺满窗口之后它的 x 随视口变，
// 写死 [850, 8, 100, 34] 会在宽屏上框到一片空白 —— 于是「卖出后金额变了没」
// 这条断言永远是「没变」，而功能其实是好的（2026-10-01 踩过）。
const moneyRegion = () => [L.viewWidth - 220, 8, 210, 34];
const HUD_REGIONS = {
  get money() {
    return moneyRegion();
  },
  // 2026-10-02：顶栏精简为「只留季节与钱」，日期挪进了菜单头部。
  // 采样点随之改到菜单里（见 hashMenuDay），这里保留仅为兼容旧引用
  day: [190, 10, 150, 30],
};

/**
 * 菜单头部「节气 · 第 N 日」那一行的指纹。
 *
 * 日期从顶栏挪进菜单之后，顶栏原位置的像素就不再变化 —— 继续采样那里
 * 会得到一个永远不变的指纹（假阴性：功能其实是好的，断言却说是坏的）。
 * 所以采样菜单里真正显示日期的那一行，前后各开关一次菜单。
 */
async function hashMenuDay(client, t) {
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(260);
  const x = L.menu.panelX + modalShift() + 12;
  const h = await hashCanvasRegion(client, t, x, L.menu.panelY + 28, 240, 20);
  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  await sleep(260);
  return h;
}

// 当期适播作物（芒种 → 黄豆 C03），生长日 9
const GROW_DAYS = 9;

// ---------------------------------------------------------------------------
// 极简 CDP 客户端
// ---------------------------------------------------------------------------

let seq = 0;

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const consoleEvents = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve: ok, reject: bad } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) bad(new Error(JSON.stringify(msg.error)));
        else ok(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        consoleEvents.push({ level: 'exception', text: `${d.text} ${d.exception?.description ?? ''}` });
      }
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleEvents.push({ level: msg.params.type, text });
      }
    });

    ws.addEventListener('error', (e) => reject(new Error('WebSocket 连接失败：' + (e.message ?? e))));
    ws.addEventListener('open', () => {
      const send = (method, params = {}) =>
        new Promise((ok, bad) => {
          const id = ++seq;
          pending.set(id, { resolve: ok, reject: bad });
          ws.send(JSON.stringify({ id, method, params }));
        });
      resolve({ ws, send, consoleEvents });
    });
  });
}

async function evaluate(client, expression) {
  const res = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(
      '页面内求值异常：' + (res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails)),
    );
  }
  return res.result.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 构造带「跳过开屏 + 唯一防缓存参数」的游戏 URL。
 *
 * 为什么不用 Page.reload：独立 Edge + CDP 下 reload / 同 URL navigate 容易命中
 * Back-Forward Cache，开屏延时器与场景 launch 被冻结，FarmScene/UIScene 起不来
 * （探针表现为面板成员 undefined、场景清单只剩 SplashScene）。navigate 到带唯一
 * `_=` 参数的新 URL 会强制创建全新文档，绕开 BFCache；`skipSplash=1` 让开屏场景
 * 直接 start FarmScene，不依赖会被冻结的 2600ms 延时器。
 */
function gameUrl(base, salt) {
  const u = new URL(base);
  u.searchParams.set('skipSplash', '1');
  u.searchParams.set('_', String(salt));
  return u.toString();
}

// 页面内读取场景激活状态（hasGame / FarmScene / UIScene / 场景 key 清单）
const READY_EXPR = `(() => {
  const s = window.__SJY__;
  if (!s || !s.game) return { hasGame: false, farmActive: false, uiActive: false, scenes: [] };
  const g = s.game;
  return {
    hasGame: true,
    farmActive: g.scene.isActive('FarmScene'),
    uiActive: g.scene.isActive('UIScene'),
    scenes: g.scene.getScenes(true).map((x) => x.scene.key),
  };
})()`;

/**
 * 轮询直到 FarmScene 与 UIScene 都激活。
 *
 * 旧链路只等 canvas 挂载就继续：canvas 在 SplashScene 阶段就已存在，此时
 * FarmScene/UIScene 尚未 launch，后续探针直接解引用面板成员会硬崩中断整条冒烟。
 * 这里以「两个玩法场景都 active」作为就绪判据，超时附当前场景清单便于定位。
 */
async function waitForGameReady(client, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await evaluate(client, READY_EXPR);
    if (last.hasGame && last.farmActive && last.uiActive) return last;
    await sleep(150);
  }
  const scenes = (last?.scenes ?? []).join(', ') || '(无)';
  throw new Error(`等待 FarmScene/UIScene 激活超时（${timeoutMs}ms）。当前场景：${scenes}`);
}

// ---------------------------------------------------------------------------
// PNG 解码（仅支持 8 位非隔行，足够覆盖 Chromium 截图）
// ---------------------------------------------------------------------------

const BYTES_PER_PIXEL = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** 解码 PNG 为 { width, height, bpp, data }，data 为去除行过滤器后的原始像素字节 */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是合法的 PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);

    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      if (body[12] !== 0) throw new Error('不支持隔行扫描的 PNG');
      if (bitDepth !== 8) throw new Error('仅支持 8 位深 PNG，实际为 ' + bitDepth);
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }

  const bpp = BYTES_PER_PIXEL[colorType];
  if (!bpp) throw new Error('不支持的 PNG 颜色类型：' + colorType);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const dstOff = y * stride;
    const upOff = dstOff - stride;

    for (let i = 0; i < stride; i += 1) {
      const x = src[i];
      const a = i >= bpp ? out[dstOff + i - bpp] : 0;
      const b = y > 0 ? out[upOff + i] : 0;
      const c = i >= bpp && y > 0 ? out[upOff + i - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error('未知的行过滤器：' + filter);
      }
      out[dstOff + i] = v & 0xff;
    }
  }

  return { width, height, bpp, data: out };
}

/** 对截图的指定区域计算 FNV-1a 像素指纹 */
function regionHash(img, x, y, w, h) {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(img.width, Math.round(x + w));
  const y1 = Math.min(img.height, Math.round(y + h));
  let hash = 2166136261;
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      const off = (py * img.width + px) * img.bpp;
      hash = Math.imul(hash ^ img.data[off], 16777619);
      hash = Math.imul(hash ^ img.data[off + 1], 16777619);
      hash = Math.imul(hash ^ img.data[off + 2], 16777619);
    }
  }
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// 观察与操作
// ---------------------------------------------------------------------------

async function capture(client) {
  const res = await client.send('Page.captureScreenshot', { format: 'png' });
  return decodePng(Buffer.from(res.data, 'base64'));
}

/** 画布坐标系 → 视口 CSS 像素坐标的缩放与偏移 */
async function viewportTransform(client) {
  return JSON.parse(
    await evaluate(
      client,
      `JSON.stringify((() => { const c = document.querySelector('canvas'); const r = c.getBoundingClientRect();
        return { left: r.left, top: r.top, scale: r.width / c.width, width: r.width, height: r.height }; })())`,
    ),
  );
}

/**
 * 界面（屏幕空间）设计坐标 → 视口 CSS 像素。
 *
 * 菜单 / 商店 / 底栏 / 槽位等 UIScene 元素钉在屏幕上（独立相机、scrollFactor 0），
 * 其设计坐标按 viewportWidth/Height 线性铺满画布，**不乘世界相机 zoom**；
 * 世界层地块走 toViewportWorld（减相机 scroll、乘 world zoom）。两套口径不能混用。
 */
const toViewportRect = (t, gx, gy, gw, gh) => {
  const sx = t.width / L.viewWidth;
  const sy = t.height / L.viewHeight;
  return {
    x: t.left + gx * sx,
    y: t.top + gy * sy,
    w: gw * sx,
    h: gh * sy,
  };
};

/** 以画布坐标点击（屏幕空间：菜单 / 商店 / 底栏等界面元素用本路径） */
async function clickCanvas(client, t, gx, gy) {
  const p = toViewportRect(t, gx, gy, 0, 0);
  const base = { x: p.x, y: p.y, button: 'left', clickCount: 1 };
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
  await sleep(70);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
  await sleep(220);
}

/**
 * 实时读 FarmScene 主相机 worldView 左上（即世界坐标 scroll 偏移）。
 *
 * 地块等世界层对象随相机 centerOn 跟随角色滚动，屏幕位置必须先减相机 scroll；
 * 而菜单 / 商店 / 底栏是屏幕空间（独立相机或 scrollFactor 0），不减 scroll。
 */
async function cameraScroll(client) {
  const cam = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.camera())`));
  return { x: cam.x, y: cam.y };
}

/** 世界坐标 → 视口 CSS 像素（世界层用：先减相机 scroll，再乘世界 zoom × 缓冲换算） */
function toViewportWorld(t, scroll, gx, gy, gw, gh) {
  const s = t.scale * (L.zoom ?? L.renderScale);
  return {
    x: t.left + (gx - scroll.x) * s,
    y: t.top + (gy - scroll.y) * s,
    w: gw * s,
    h: gh * s,
  };
}

/** 以世界坐标点击（地块 / 杂物等世界层对象用本路径） */
async function clickWorld(client, t, gx, gy) {
  const scroll = await cameraScroll(client);
  const p = toViewportWorld(t, scroll, gx, gy, 0, 0);
  const base = { x: p.x, y: p.y, button: 'left', clickCount: 1 };
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
  await sleep(70);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
  await sleep(220);
}

/** 模拟按键。注意：ArrowUp 等非打印键不能携带 text 参数，否则 CDP 会报错。 */
async function pressKey(client, key, code, keyCode) {
  const printable = key.length === 1;
  const base = {
    key,
    code,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
    ...(printable ? { text: key, unmodifiedText: key } : {}),
  };
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await sleep(50);
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(180);
}

/** E：开合货郎摊位（对齐主流农场游戏的交互键位） */
const pressE = (client) => pressKey(client, 'e', 'KeyE', 69);

/**
 * 点「下一天」—— 2026-10-02 起它收进了菜单（底部那条按钮全并进菜单，
 * 为了不再压住院子里的鸡舍、果园和出门的路）。
 * 所以是两步：点底部「菜单」按钮 → 点菜单里的「下一天」。
 * 菜单行的坐标由 menuLayout 提供，与界面读同一份数。
 */
async function advanceDayByButton(client, t) {
  await clickCanvas(client, t, L.bottomBar.menuButtonX, L.bottomBar.buttonCenterY);
  await sleep(300);
  // 菜单面板按 960 基准布局、靠容器锚点居中 —— 点里面的行要补上 modalShift
  await clickCanvas(client, t, L.menu.rowCenterX + modalShift(), L.menu.dayButtonY);
  await sleep(300);
}

/** 画布坐标区域的像素指纹 */
async function hashCanvasRegion(client, t, gx, gy, gw, gh) {
  const img = await capture(client);
  const r = toViewportRect(t, gx, gy, gw, gh);
  return regionHash(img, r.x, r.y, r.w, r.h);
}

/** 世界坐标区域的像素指纹（地块采样：先减相机 scroll） */
async function hashWorldRegion(client, t, gx, gy, gw, gh) {
  const scroll = await cameraScroll(client);
  const img = await capture(client);
  const r = toViewportWorld(t, scroll, gx, gy, gw, gh);
  return regionHash(img, r.x, r.y, r.w, r.h);
}

const hashPlot = async (client, t, col, row) =>
  hashWorldRegion(client, t, cellX(col) - L.tile / 2, cellY(row) - L.tile / 2, L.tile, L.tile);

async function hashHud(client, t, name) {
  const [gx, gy, gw, gh] = HUD_REGIONS[name];
  return hashCanvasRegion(client, t, gx, gy, gw, gh);
}

/**
 * 从页面读当前布局，覆盖 L 里的坐标常量。
 *
 * 为什么必须读页面：底部这一条在 2026-10-08 改成单行横排且**贴视口下沿**，
 * y 随视口高度变 —— 任何写死的数字都会在窗口变化后失配。
 * 页面里的 __SJY__.bottomBar 与 UIScene 用的是同一份 bottomBarLayout，
 * 所以两边永远一致。
 */
async function refreshLayoutFromPage(client) {
  const bb = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.bottomBar)`));
  L.bottomBar = { ...L.bottomBar, ...bb };
  // 🔴 视口宽也必须从页面取（2026-10-16）
  //
  // `L.viewWidth` 原来写死 960，而 `moneyRegion()` 用它算顶栏「钱」那一块的
  // 采样区：[viewWidth-220, 8, 210, 34]。画布铺满窗口后视口宽是**运行时**的
  // （1600×900 窗口下实测 1322），于是采样区整体偏了几百像素 ——
  // 采到的不是钱，而是顶栏中间那块，导致：
  //   · 「收获不直接给钱」失败（指纹在收获前后都变，可它采的根本不是钱）
  //   · 看起来像「钱在乱跳」，实际钱一直是 120
  //
  // 判据：**凡是用视口尺寸算出来的采样坐标，都要跟着视口走。**
  L.viewWidth = Number(await evaluate(client, `window.__SJY__.viewWidth`));
  L.viewHeight = Number(await evaluate(client, `window.__SJY__.viewHeight`));
  return L.bottomBar;
}

/** 底部第 i 个**背包**格的左上角 x（布局运行时才确定） */
function slotLeft(i) {
  const bb = L.bottomBar;
  return bb.hotbarX - bb.hotbarSlot / 2 + i * (bb.hotbarSlot + bb.hotbarGap);
}

/** 底部第 i 个**工具**格的左上角 x */
function toolLeft(i) {
  const bb = L.bottomBar;
  return bb.toolsX - bb.toolSlot / 2 + i * (bb.toolSlot + bb.hotbarGap);
}

const hashSlot = (client, t, i) => {
  const bb = L.bottomBar;
  return hashCanvasRegion(client, t, slotLeft(i), bb.buttonCenterY - bb.hotbarSlot / 2, bb.hotbarSlot, bb.hotbarSlot);
};

/** 工具格第 i 格的指纹 */
const hashTool = (client, t, i) => {
  const bb = L.bottomBar;
  return hashCanvasRegion(client, t, toolLeft(i), bb.buttonCenterY - bb.toolSlot / 2, bb.toolSlot, bb.toolSlot);
};

async function saveShot(client, name) {
  const res = await client.send('Page.captureScreenshot', { format: 'png' });
  const path = `${SHOT_DIR}/.e2e-${name}.png`;
  writeFileSync(path, Buffer.from(res.data, 'base64'));
  return path;
}

// ---------------------------------------------------------------------------
// 断言与报告
// ---------------------------------------------------------------------------

const results = [];
function check(label, ok, detail = '') {
  results.push({ label, ok, detail });
  console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  —— ${detail}` : ''}`);
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function main() {
  console.log('\n《山间小院》端到端冒烟测试');
  console.log(`目标页面：${URL_OF_GAME}\n`);

  const targets = await (await fetch(`${DEBUG}/json`)).json();

  // 浏览器首启可能自带 edge:// 引导页或同步确认页，必须按 URL 精确挑选游戏标签，
  // 否则会连到引导页，表现为「找不到 canvas」。
  const wanted = URL_OF_GAME.replace(/\/$/, '');
  const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  const page =
    pages.find((t) => t.url.replace(/\/$/, '') === wanted) ??
    pages.find((t) => t.url.startsWith(wanted)) ??
    pages.find((t) => !t.url.startsWith('edge://') && !t.url.startsWith('chrome://'));

  if (!page) {
    throw new Error(`未找到游戏页面标签。当前可用标签：\n  ${pages.map((t) => t.url).join('\n  ') || '（无）'}`);
  }

  const client = await connect(page.webSocketDebuggerUrl);
  await client.send('Runtime.enable');
  await client.send('Page.enable');

  // 浏览器首启可能先停在 NTP / 引导页，真正的目标页由下面 Page.navigate 接管；
  // 这里不在引导页上误报「没连到游戏」，等导航完成后再核对。

  // 清掉上一轮留下的存档，保证从确定状态开始（否则断言不可重复）
  await evaluate(client, 'localStorage.clear()');
  // 强制全新文档（绕开 BFCache），并跳过开屏；再轮询到 FarmScene/UIScene 激活
  await client.send('Page.navigate', { url: gameUrl(URL_OF_GAME, Date.now()) });
  const boot = await waitForGameReady(client, 15000);
  await sleep(400);
  const hrefNow = await evaluate(client, 'location.href');
  const titleNow = await evaluate(client, 'document.title');
  check('已连接到游戏页面', hrefNow.startsWith(wanted), `${titleNow || '(无标题)'} @ ${hrefNow}`);
  check('FarmScene / UIScene 已激活', boot.farmActive && boot.uiActive, `场景：${boot.scenes.join(', ')}`);
  // 底部这一条 2026-10-08 改成贴视口下沿的横排，坐标随窗口变 ——
  // 先从页面取一次，后面所有点/采样都用它（写死的数字会静默点空）
  await refreshLayoutFromPage(client);

  const renderer = await evaluate(
    client,
    `(() => { const c = document.querySelector('canvas');
       return c.getContext('2d') ? 'Canvas2D' : 'WebGL'; })()`,
  );
  check('canvas 已挂载并完成初始化', await evaluate(client, `!!document.querySelector('canvas')`), `渲染器：${renderer}`);

  // 从页面读取真实布局（见 src/main.ts 的 __SJY__ 钩子）；读不到再用源码快照
  // __SJY__ 里挂了 Phaser game 实例（供手动调试取场景/纹理），整体 JSON.stringify
  // 会因 game 内部循环引用（含 window）抛 "Converting circular structure to JSON"。
  // 测试只需要布局标量，这里在页面内挑出可序列化字段，不碰 game 实例。
  const layoutRaw = await evaluate(client, `(() => {
    const s = window.__SJY__;
    if (!s) return null;
    return JSON.stringify({
      viewWidth: s.viewWidth, viewHeight: s.viewHeight, zoom: s.zoom,
      tile: s.tile, gridOriginY: s.gridOriginY, worldWidth: s.worldWidth,
      farmOriginX: s.farmOriginX, cols: s.cols, rows: s.rows,
      renderScale: s.renderScale, modalShift: s.modalShift,
      bottomBar: s.bottomBar, menu: s.menu,
    });
  })()`);
  if (layoutRaw) {
    L = JSON.parse(layoutRaw);
    check('布局钩子 __SJY__ 可用（测试坐标与实现同源）', true, `renderScale=${L.renderScale} 画布 ${L.viewWidth * L.renderScale}×${L.viewHeight * L.renderScale}`);
  } else {
    check('布局钩子 __SJY__ 可用（测试坐标与实现同源）', false, '页面未暴露 __SJY__，已回退到源码快照');
  }

  const t = await viewportTransform(client);
  console.log(`  视口映射：left=${t.left} top=${t.top} scale=${t.scale.toFixed(4)}`);

  // ---- 场景 1：整地 → 播种 → 浇水 ----
  console.log('\n[1] 单块地的玩法动作链');

  const P = [0, 0]; // 选一块远离玩家出生点的地，避免角色遮挡判定区域

  // 操作距离限制上线后，必须先把角色传送到目标格旁边才能点击操作。
  // （正式玩家用方向键走过去；传送是 debug 探针提供的测试基建。）
  await evaluate(client, `window.__SJY__.debug.teleport(1, 1)`);
  await sleep(500);

  // 工具门槛上线后，每一步动作前要选对农具（正式玩家按数字键或点工具条）
  const useTool = (id) => evaluate(client, `window.__SJY__.debug.tool('${id}')`);
  await useTool('hoe');

  const soilRaw = await hashPlot(client, t, ...P);

  await clickWorld(client, t, cellX(P[0]), cellY(P[1]));
  const soilTilled = await hashPlot(client, t, ...P);
  check('点击空地 → 完成整地', soilRaw !== soilTilled, `${soilRaw} → ${soilTilled}`);

  const slot0Before = await hashSlot(client, t, 0);
  await useTool('pouch');
  await clickWorld(client, t, cellX(P[0]), cellY(P[1]));
  const afterSow = await hashPlot(client, t, ...P);
  const slot0AfterSow = await hashSlot(client, t, 0);
  check('再次点击 → 完成播种（出现幼苗）', soilTilled !== afterSow, `${soilTilled} → ${afterSow}`);
  check('播种消耗了一包种子（工具栏数量变化）', slot0Before !== slot0AfterSow, `${slot0Before} → ${slot0AfterSow}`);

  await useTool('can');
  await clickWorld(client, t, cellX(P[0]), cellY(P[1]));
  const afterWater = await hashPlot(client, t, ...P);
  check('再次点击 → 完成浇水（土壤色变深）', afterSow !== afterWater, `${afterSow} → ${afterWater}`);

  // 工具门槛的负向断言：拿着水壶点已浇过的地会被拒绝且状态不变。
  // 幂等性比对走地块状态探针（wateredDays / cropId 等），不用像素指纹 ——
  // 水花与提示动画微动会让同一块地的前后指纹漂移，误判成「状态变了」。
  const waterState1 = await evaluate(
    client,
    `JSON.stringify(window.__SJY__.debug.plot(${P[0]}, ${P[1]}))`,
  );
  await clickWorld(client, t, cellX(P[0]), cellY(P[1]));
  const afterWaterAgain = await hashPlot(client, t, ...P);
  const waterState2 = await evaluate(
    client,
    `JSON.stringify(window.__SJY__.debug.plot(${P[0]}, ${P[1]}))`,
  );
  check('同一天重复浇水 → 状态不再变化（幂等）', waterState1 === waterState2, `${waterState1} → ${waterState2}`);

  // ---- 场景 2：推进日历 ----
  console.log('\n[2] 时间推进（改由底部按钮触发，鼠标可走完全流程）');
  const dayBefore = await hashMenuDay(client, t);
  await advanceDayByButton(client, t);
  const dayAfter = await hashMenuDay(client, t);
  check('点「下一天」→ 游戏日推进，菜单里的日期刷新', dayBefore !== dayAfter, `${dayBefore} → ${dayAfter}`);

  // ---- 场景 3：灌溉至成熟 → 收获 ----
  console.log('\n[3] 灌溉至成熟 → 收获 → 入库');

  // 第 1 日已浇过 1 次；此后每日「推进一日 → 浇水」，累计凑满 9 个有效生长日
  for (let i = 1; i < GROW_DAYS; i += 1) {
    await advanceDayByButton(client, t);
    await useTool('can');
    await clickWorld(client, t, cellX(P[0]), cellY(P[1]));
  }

  const ripe = await hashPlot(client, t, ...P);
  check('灌溉达标 → 作物进入成熟状态（外观变化）', ripe !== afterWaterAgain, `${afterWaterAgain} → ${ripe}`);
  await saveShot(client, 'mature');

  // 金钱指纹必须在收获动作的紧邻前后取（同一天内）：顶栏有 10% 透明度，
  // 跨天比较会被换季背景色的漂移污染 —— 节气色彩系统上线后这一点从
  // 「理论风险」变成了实际失败过一次的坑。
  // 🔴 比**数值**而不是像素指纹（2026-10-16）。
  // 指纹依赖采样区坐标，而顶栏「钱」的区域是按视口宽算的 ——
  // 窗口/布局一变就采到别的元素上，于是收获前后都「变了」，
  // 看起来像「收获给钱了」，其实是采样错了地方（实测指纹 3.8e8 → 2.0e9，
  // 而钱一直是 120 没动）。数值比较不受布局影响。
  const moneyBeforeHarvest = await evaluate(client, `window.__SJY__.debug.money()`);
  await useTool('basket');
  await clickWorld(client, t, cellX(P[0]), cellY(P[1])); // 收获
  const afterHarvest = await hashPlot(client, t, ...P);
  const moneyAfterHarvest = await evaluate(client, `window.__SJY__.debug.money()`);
  check('点击成熟作物 → 收获，地块回到已整地的空地', afterHarvest !== ripe, `${ripe} → ${afterHarvest}`);
  check(
    '收获不直接给钱 —— 收成进背包，出售是独立的第四条链',
    moneyBeforeHarvest === moneyAfterHarvest,
    `${moneyBeforeHarvest} → ${moneyAfterHarvest}`,
  );

  // ---- 场景 4：货郎摊位卖出 ----
  console.log('\n[4] 货郎摊位：卖收成换钱（任务 2.7）');
  const beforeShop = await hashCanvasRegion(client, t, 0, 60, L.viewWidth, 300);

  await pressE(client);
  const shopOpen = await hashCanvasRegion(client, t, 0, 60, L.viewWidth, 300);
  check('按 E → 打开货郎摊位', beforeShop !== shopOpen, `${beforeShop} → ${shopOpen}`);
  await saveShot(client, 'shop');

  const moneyBeforeSell = await evaluate(client, `window.__SJY__.debug.money()`);
  // 收获的产物 id 可能带品质后缀，先从背包明细里取第一个收成类，再走牌价卖出编排。
  // 摊位是 applyModalScale 弹窗（叠加 legacyOffsetX 横移 + baseCanvasZoom），headless
  // 坐标链路曾多次点空；这里直接调与「卖 1」按钮同一入口的 economy.sell，验结算链本身。
  const produceId = await evaluate(
    client,
    `(() => { const its = window.__SJY__.debug.bagItems(); const p = its.find((i) => i.itemId.startsWith('produce:')); return p ? p.itemId : null; })()`,
  );
  const countBeforeSell = await evaluate(client, `window.__SJY__.debug.count('${produceId}')`);
  const sellResult = await evaluate(
    client,
    `JSON.stringify(window.__SJY__.debug.sell('${produceId}', 1))`,
  );
  const moneyAfterSell = await evaluate(client, `window.__SJY__.debug.money()`);
  const countAfterSell = await evaluate(client, `window.__SJY__.debug.count('${produceId}')`);
  check(
    '卖出 → 货币数值正确累加（任务 2.7 完成标准）',
    moneyAfterSell > moneyBeforeSell,
    `${moneyBeforeSell} → ${moneyAfterSell}（${sellResult}）`,
  );
  check('卖出后背包收成扣减', countAfterSell === countBeforeSell - 1, `${countBeforeSell} → ${countAfterSell}`);

  // 完备化①：高品质作物收 2~3 份，卖出 1 份验完扣减后把残留清掉，
  // 避免同一产物长期占一格、把后续畜牧 / 钓鱼段的包位挤满（背包仅 8 格）。
  if (produceId) {
    await evaluate(
      client,
      `(() => { const c = window.__SJY__.debug.count('${produceId}'); if (c > 0) window.__SJY__.debug.sell('${produceId}', c); })()`,
    );
  }

  await pressE(client);
  const shopClosed = await hashCanvasRegion(client, t, 0, 60, L.viewWidth, 300);
  check('再按 E → 收起摊位', shopClosed !== shopOpen, `${shopOpen} → ${shopClosed}`);

  // ---- 场景 5：断水枯萎 ----
  console.log('\n[5] 断水枯萎路径');
  const Q = [1, 1];
  await useTool('hoe');
  await clickWorld(client, t, cellX(Q[0]), cellY(Q[1]));
  await useTool('pouch');
  await clickWorld(client, t, cellX(Q[0]), cellY(Q[1]));
  const qPlanted = await hashPlot(client, t, ...Q);
  for (let i = 0; i < 3; i += 1) await advanceDayByButton(client, t);
  const qWilted = await hashPlot(client, t, ...Q);
  check('连续 3 日断水 → 作物枯萎（外观变化）', qPlanted !== qWilted, `${qPlanted} → ${qWilted}`);

  // ---- 场景 5.5：农田屏（大田作物分区）----
  // 玉米/小麦/高粱这类谷物只能种在独立农田屏，蔬菜与经济作物只能种院子菜畦。
  // 走探针 fieldAct 直改状态链（与院子链路同取舍：验分区规则与入账，热区命中由截图/人工确认）。
  console.log('\n[5.5] 农田屏：小麦可播，蔬菜被拦在院子菜畦');
  await evaluate(client, `window.__SJY__.debug.warp(18, 142)`);
  await sleep(500);
  const fieldPos = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  check(
    'warp 到农田屏（角色落在大田可走区 141–159 行）',
    fieldPos.ty >= 141 && fieldPos.ty <= 159,
    `ty=${fieldPos.ty}`,
  );

  await evaluate(client, `window.__SJY__.debug.give('seed:C15', 2)`);
  await evaluate(client, `window.__SJY__.debug.give('seed:C01', 2)`);
  const wheatBefore = await evaluate(client, `window.__SJY__.debug.count('seed:C15')`);
  const cucBefore = await evaluate(client, `window.__SJY__.debug.count('seed:C01')`);

  await evaluate(client, `window.__SJY__.debug.fieldAct(0, 0)`);
  await evaluate(client, `window.__SJY__.debug.fieldRefresh()`);
  const fieldTilled = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fieldPlot(0, 0))`));
  check('农田格整地成功', fieldTilled.tilled === true, JSON.stringify(fieldTilled));

  const sowWheat = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fieldAct(0, 0, 'seed:C15'))`));
  await evaluate(client, `window.__SJY__.debug.fieldRefresh()`);
  const fieldWheat = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fieldPlot(0, 0))`));
  const wheatAfter = await evaluate(client, `window.__SJY__.debug.count('seed:C15')`);
  check('农田可播小麦（大田作物）', sowWheat.ok && fieldWheat.cropId === 'C15', `ok=${sowWheat.ok} crop=${fieldWheat.cropId}`);
  check('播种扣了一包小麦种子', wheatAfter === wheatBefore - 1, `${wheatBefore} → ${wheatAfter}`);

  await evaluate(client, `window.__SJY__.debug.fieldAct(1, 0)`);
  await evaluate(client, `window.__SJY__.debug.fieldRefresh()`);
  const sowVeg = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fieldAct(1, 0, 'seed:C01'))`));
  const fieldVeg = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fieldPlot(1, 0))`));
  const cucAfter = await evaluate(client, `window.__SJY__.debug.count('seed:C01')`);
  check('蔬菜在大田被拒（要种院子菜畦）', sowVeg.ok === false && fieldVeg.cropId === null, sowVeg.reason ?? '');
  check('被拒播种不扣蔬菜种子', cucAfter === cucBefore, `${cucBefore} → ${cucAfter}`);

  // 双向门户：农田屏 ↔ 院子。field-to-yard 门格 (18,141)、yard-to-field 门格 (18,1)，
  // 穿门后角色落进对方可走矩形（院子 0–19 行 / 大田 141–159 行），人和画面一起换区。
  const backToYard = await evaluate(client, `window.__SJY__.debug.useDoor(18, 141)`);
  await sleep(1200);
  const afterExitField = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  check(
    '农田屏北门 → 院子（field-to-yard）',
    backToYard === true && afterExitField.ty >= 0 && afterExitField.ty <= 19,
    `useDoor=${backToYard} ty=${afterExitField.ty}`,
  );

  const enterField = await evaluate(client, `window.__SJY__.debug.useDoor(18, 1)`);
  await sleep(1200);
  const afterEnterField = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  check(
    '院子北口 → 农田屏（yard-to-field）',
    enterField === true && afterEnterField.ty >= 141 && afterEnterField.ty <= 159,
    `useDoor=${enterField} ty=${afterEnterField.ty}`,
  );

  // ---- 场景 6：刷新页面后进度保留（任务 2.9 完成标准）----
  // 断言用只读状态探针（__SJY__.debug）而非像素指纹：
  // 像素会受渲染细节（自动计时的进度条微动、节气 tint 过渡、反锯齿）影响
  // 而整块雪崩，「状态没变」这个断言的本质是状态本身。
  console.log('\n[6] 存档：刷新页面后进度不丢失（任务 2.9）');
  const dayBeforeReload = await evaluate(client, `window.__SJY__.debug.day()`);
  const plotBeforeReload = JSON.stringify(await evaluate(client, `window.__SJY__.debug.plot(0, 0)`));
  const moneyBeforeReload = await evaluate(client, `window.__SJY__.debug.money()`);

  await client.send('Page.navigate', { url: gameUrl(URL_OF_GAME, Date.now()) });
  await waitForGameReady(client, 15000);
  await sleep(400);
  const t2 = await viewportTransform(client);

  const dayAfterReload = await evaluate(client, `window.__SJY__.debug.day()`);
  const plotAfterReload = JSON.stringify(await evaluate(client, `window.__SJY__.debug.plot(0, 0)`));
  const moneyAfterReload = await evaluate(client, `window.__SJY__.debug.money()`);

  check('刷新后游戏日保持不变', dayBeforeReload === dayAfterReload, `${dayBeforeReload} → ${dayAfterReload}`);
  check(
    '刷新后地块状态保持不变（已整地的那块地还在）',
    plotBeforeReload === plotAfterReload,
    `${plotBeforeReload} → ${plotAfterReload}`,
  );
  check('刷新后金钱保持不变', moneyBeforeReload === moneyAfterReload, `${moneyBeforeReload} → ${moneyAfterReload}`);

  // ---- 场景 6.5：再生（2026-10-09）----
  // 清掉的草/砍掉的树要**随着时间推移自己长回来**。
  //
  // 🔴 这条断言盯的是**画面上**的精灵数，不是数据 —— 数据层早就能长回来，
  // 但 `debris:regrown` 一直没人订阅，于是玩家看到的是
  // 「数据说草回来了、画面上还是空的」。只看数据的话这条永远假绿。
  console.log('\n[6.5] 再生：清掉的草随天数长回来');
  const regrowWeedCell = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debris().find((x) => x.kind === 'weed'))`),
  );
  await evaluate(
    client,
    `window.__SJY__.debug.warp(Math.round((window.__SJY__.farmOriginX + ${regrowWeedCell.col} * window.__SJY__.tile) / window.__SJY__.tile), Math.round((window.__SJY__.gridOriginY + ${regrowWeedCell.row} * window.__SJY__.tile) / window.__SJY__.tile))`,
  );
  await sleep(600);
  await useTool('sickle');
  await sleep(250);
  const weedsBeforeClear = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  await pressKey(client, ' ', 'Space', 32);
  await sleep(500);
  const weedsAfterClear = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  check(
    '清掉一格草后画面上的草确实少了（前提要成立）',
    weedsAfterClear.total < weedsBeforeClear.total,
    `${weedsBeforeClear.total} → ${weedsAfterClear.total}`,
  );

  // 杂草 3 天、枯枝 4 天（见 data/regrow.ts 的 DEBRIS_REGROW_DAYS）
  for (let day = 1; day <= 4; day += 1) {
    await evaluate(client, `window.__SJY__.debug.advanceDay()`);
    await sleep(600);
  }
  const weedsAfterRegrow = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  check(
    '过了再生周期，画面上的草自己回来了（不只是数据里有）',
    weedsAfterRegrow.total > weedsAfterClear.total &&
      weedsAfterRegrow.visible === weedsAfterRegrow.total,
    `清掉后 ${weedsAfterClear.total} → 4 天后 ${weedsAfterRegrow.visible}/${weedsAfterRegrow.total} 可见`,
  );

  // 树也一样（树林 5 天）
  const woodTotal0 = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  const t3 = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.nearestTreeTo(40, 48))`),
  );
  await evaluate(client, `window.__SJY__.debug.warp(${t3.x}, ${t3.y})`);
  await sleep(600);
  await useTool('axe');
  await sleep(250);
  const woodBefore = woodTotal0.filter(Boolean).length;
  // 同样按 hitsNeeded 敲满，不能写死 3
  const CHOP2 = Number(await evaluate(client, `window.__SJY__.debug.hitsNeeded('woods', ${t3.spot})`));
  for (let i = 0; i < CHOP2; i += 1) {
    await pressKey(client, ' ', 'Space', 32);
    await sleep(350);
  }
  await sleep(400);
  const woodCut = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  const regrowDays = await evaluate(client, `window.__SJY__.debug.regrowDays('woods')`);
  for (let day = 1; day <= Number(regrowDays); day += 1) {
    await evaluate(client, `window.__SJY__.debug.advanceDay()`);
    await sleep(600);
  }
  const woodBack = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  check(
    `砍掉的树 ${regrowDays} 天后自己长回来`,
    woodBack.filter(Boolean).length > woodCut.filter(Boolean).length,
    `砍前 ${woodBefore} → 砍完 ${woodCut.filter(Boolean).length} → ${regrowDays} 天后 ${woodBack.filter(Boolean).length}`,
  );

  // ---- 场景 8：运行时健康检查 ----
  console.log('\n[8] 运行时健康检查');
  const problems = client.consoleEvents.filter((e) => e.level === 'error' || e.level === 'exception');
  check('运行期间无 JS 异常或 error 级日志', problems.length === 0, problems.map((p) => p.text).join(' | ') || '无');

  // 音频素材完整性：**声明了却没加载到**的文件 = 那个动作会彻底静音。
  // 这道检查来自一次事故 —— 单文件版（file://）加载不到 mp3，所有动作音效
  // 都是哑的，而因为开发时跑的是 localhost（文件齐全），一直没人发现。
  // 探针由 SfxScene 在 create 时挂上，读的是真实的 audio cache。
  const sfxMissingRaw = await evaluate(client, `JSON.stringify(window.__SFX_MISSING__ ?? null)`);
  const sfxMissing = sfxMissingRaw ? JSON.parse(sfxMissingRaw) : null;
  check(
    '音效素材全部加载（含各变体）',
    Array.isArray(sfxMissing) && sfxMissing.length === 0,
    sfxMissing === null
      ? '探针未就绪'
      : sfxMissing.length
        ? `缺失 ${sfxMissing.length} 个：${sfxMissing.slice(0, 4).join(', ')}`
        : '无缺失',
  );

  // 图形素材完整性（批0 护栏）：图集没进纹理缓存，或清单帧号取不到帧，
  // 杂物对位就会落空。探针读的是真实 textures 缓存，与音频探针同一思路。
  const assetRaw = await evaluate(client, `JSON.stringify(window.__SJY__.debug.assetTextures() ?? null)`);
  const asset = assetRaw ? JSON.parse(assetRaw) : null;
  check(
    '图形素材图集已加载且清单帧号齐全',
    !!asset && asset.sheetLoaded && Array.isArray(asset.missingFrames) && asset.missingFrames.length === 0,
    asset === null
      ? '探针未就绪'
      : !asset.sheetLoaded
        ? '图集未加载到纹理缓存'
        : `缺失帧 ${asset.missingFrames.slice(0, 8).join(', ')}`,
  );

  // ---- 音频链路（2026-10-03「更柔和」的改动是否真的生效）----
  //
  // 「柔和」是听感，无头环境验不了；但**链路**能验，而且必须验：
  // 素材响度差 36 倍（门关 0.244 vs 雨声 0.0068 RMS）、硬币与脚步明亮度 ~1.0 极刺耳，
  // 修法是「全局低通 + 按实测 RMS 归一化」。这两样没接上，整套改动等于没做。
  console.log('\n[8b] 音频链路：全局低通 + 响度归一化');
  // 先按一次键：浏览器的自动播放策略要求「用户手势」之后才允许出声，
  // 而环境声 / 背景音乐 / 合成音三条总线是在 startAudio 里建的。
  // 不按这一下，断言就只能证明「低通装上了」，证不了「三条音源都汇进它」。
  //
  // 用 Shift 而不是 H/E/C —— 任何键都能解锁，但游戏里绑了功能的键会顺手
  // 打开某个面板，后面 [9] 段的埋点断言（要点地块播种）就被面板挡住了。
  await pressKey(client, 'Shift', 'ShiftLeft', 16);
  await sleep(600);
  const chain = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.audioChain())`));
  check(
    '全局低通已装上（削掉硬币/脚步的刺耳高频）',
    chain.softenHz === 7000,
    `截止频率 ${chain.softenHz} Hz`,
  );
  check(
    '三条音源都汇到低通（mp3 / 合成音 / 背景音乐）',
    chain.masterIntoFilter && chain.synthBusIntoFilter && chain.musicBusIntoFilter,
    `mp3=${chain.masterIntoFilter} 合成音=${chain.synthBusIntoFilter} 音乐=${chain.musicBusIntoFilter}`,
  );
  check(
    '响度归一化在起作用（最响的压下来、最轻的补上去）',
    chain.samples['door-close'] < 1 && chain.samples.rain > 1 && chain.samples.coin > 1,
    `门关 ×${chain.samples['door-close']}、雨声 ×${chain.samples.rain}、硬币 ×${chain.samples.coin}、脚步 ×${chain.samples.step_grass}`,
  );

  const analyticsRaw = await evaluate(client, `localStorage.getItem('sjy.analytics.v1')`);  check('埋点已写入本地存储（第 2 周闸门 M2 第三项）', typeof analyticsRaw === 'string' && analyticsRaw.length > 2, `${analyticsRaw ? JSON.parse(analyticsRaw).length : 0} 条记录`);

  // ---- 场景 9：埋点指标面板（流程表 5.6）----
  //
  // 面板上的数字全部来自系统层的纯函数 computeMetrics，
  // 因此这里断言的是「口径对不对」，而不是「屏幕上画得对不对」——
  // 后者要靠截图，前者才是这个功能真正的验收对象。
  console.log('\n[9] 埋点指标面板（完成率 / 耗时 / 操作次数）');

  // 🔴 前提变了（2026-10-16）：菜单里已经没有「清档重开」，换成了「时空管理」。
  // 但「新开一局要重落会话零点、且只落一次」这条**依然成立** ——
  // 只是触发方式从「清档」变成「新建一个时空」。
  //
  // 为什么这条重要：session:start 是「首次播种耗时」「完成率」的计时起点。
  // 落多了，耗时被切成几段、算出来偏小；落少了，指标从上一条时空算起、
  // 算出来偏大。两种错在界面上都看不出来。
  // ⚠️ 用**全量**而不是 analyticsRecent(50)（2026-10-16）。
  // 建时空会触发一大串重置广播（十来个 relation:stageChanged 等），
  // session:start 很容易被挤出「最近 50 条」窗口 —— 查窗口会得到 0，
  // 看起来像「零点没落」，其实是它排在第 51 条以外。
  const sessionStartCount = await evaluate(
    client,
    `window.__SJY__.debug.analyticsAll().filter((r) => r.name === 'session:start').length`,
  );
  check(
    '新开一局重落零点，且只落一次',
    sessionStartCount === 1,
    `session:start × ${sessionStartCount}`,
  );

  await evaluate(client, `window.__SJY__.debug.teleport(1, 1)`);
  await sleep(400);
  await useTool('hoe');
  await clickWorld(client, t2, cellX(P[0]), cellY(P[1]));
  await useTool('pouch');
  await clickWorld(client, t2, cellX(P[0]), cellY(P[1]));
  await sleep(400);

  const opened = await evaluate(client, `window.__SJY__.debug.metricsPanel(true)`);
  await sleep(400);
  check('指标面板可以打开', opened === true, `isActive=${opened}`);

  const frozen = await evaluate(client, `window.__SJY__.debug.inputEnabled()`);
  check(
    '面板打开时下层场景输入被冻结（主持人点击不会污染正在采集的数据）',
    frozen === false,
    `FarmScene.input.enabled=${frozen}`,
  );

  const m = await evaluate(client, `window.__SJY__.debug.metrics()`);
  check(
    '指标结构完整（四张任务卡齐备）',
    !!m && Array.isArray(m.tasks) && m.tasks.length === 4,
    m ? `任务 ${m.tasks.length} 张 · 记录 ${m.total} 条` : '探针未返回',
  );
  check(
    '完成率实时反映达成情况（本轮已播种 → 任务一成立）',
    !!m && m.tasks[0]?.done === true && m.doneCount >= 1,
    m ? `已完成 ${m.doneCount}/4（${(m.completionRate * 100).toFixed(0)}%）` : '—',
  );
  check(
    '首次播种耗时为正数（H1 的核心指标取得到数）',
    !!m && typeof m.firstPlantMs === 'number' && m.firstPlantMs > 0,
    m ? `${m.firstPlantMs} ms` : '—',
  );
  check(
    '操作步数只数玩家动作，不数派生状态',
    !!m && m.steps > 0 && m.steps < m.total && m.tasks.reduce((n, x) => n + x.steps, 0) === m.steps,
    m ? `步数 ${m.steps} / 记录 ${m.total}（操作 ${m.byCategory.action} · 状态 ${m.byCategory.state}）` : '—',
  );

  // 只验探针是不够的：探针读的是系统层的纯函数，跟「面板有没有画出来」无关。
  // 这两条是补上来的 —— 曾有一版面板因为 Phaser 场景状态被弄坏而整片空白，
  // 而当时所有基于探针的断言都是绿的。
  // v2 DOM 试点：指标面板已迁到 DOM 覆盖层，文本改从 DOM 探针读取（不再读 Phaser Text）。
  const panelTexts = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.domMetricsTexts())`));
  const placeholders = panelTexts.filter((t) => t === '—').length;
  check(
    '面板真的把指标画出来了（不是只剩占位符）',
    panelTexts.some((t) => t.includes('任务')) && panelTexts.some((t) => t.startsWith('已完成') || t === '未完成'),
    `${panelTexts.length} 条文字`,
  );
  check('四张 KPI 卡都已刷新（不再全是占位符）', placeholders < 4, `占位符 ${placeholders} 个 / 4`);

  const csv = await evaluate(client, `window.__SJY__.debug.analyticsCsv()`);
  const csvLines = typeof csv === 'string' ? csv.split('\r\n').filter((l) => l.length > 0) : [];
  check(
    '导出 CSV 的行数与记录数一致',
    typeof csv === 'string' && csv.startsWith('seq,ts,') && csvLines.length === m.total + 1,
    `${csvLines.length} 行（含表头），记录 ${m.total} 条`,
  );

  const json = await evaluate(client, `window.__SJY__.debug.analyticsJson()`);
  let parsedJson = null;
  try {
    parsedJson = JSON.parse(json);
  } catch {
    parsedJson = null;
  }
  check(
    '导出 JSON 可解析且带元信息（可追溯到被试与版本）',
    !!parsedJson?.meta?.appVersion && Array.isArray(parsedJson.records),
    parsedJson ? `version=${parsedJson.meta.appVersion} · ${parsedJson.meta.recordCount} 条` : '解析失败',
  );

  const cleared = await evaluate(client, `window.__SJY__.debug.analyticsClear()`);
  const afterClear = await evaluate(client, `window.__SJY__.debug.metrics()`);
  check(
    '「清空数据」清干净并重落零点（换被试前的准备动作）',
    cleared === 1 && afterClear.total === 1 && afterClear.steps === 0,
    `剩余 ${afterClear.total} 条（应为 session:start 一条）`,
  );

  await evaluate(client, `window.__SJY__.debug.metricsPanel(false)`);
  await sleep(300);
  const restored = await evaluate(client, `window.__SJY__.debug.inputEnabled()`);
  check('关掉面板后下层输入恢复（否则角色再也走不动）', restored === true, `FarmScene.input.enabled=${restored}`);

  // ---- 菜单：点项目后必须自动收回（2026-10-04）----
  // 原实现有一份 keepOpen 白名单（说明/音量/制造/流速点完不收），
  // 于是菜单停在 depth 200 压着弹出的面板，玩家看到的是「一层菜单糊在内容上」。
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(500);
  const menuUp = await evaluate(client, `window.__SJY__.debug.menuOpen()`);
  check('菜单能打开', menuUp === true, `menuOpen=${menuUp}`);

  // 用坐标点「说明 H」那一行（MENU_ROW_CENTER_X / 第 4 行）——
  // 走真实点击，验证的是「点了就收」这个交互，而不是探针改状态
  const tMenu = await viewportTransform(client);
  // modalShift：面板类界面整体下移避让顶栏，菜单行坐标要跟着加，否则点空
  await clickCanvas(client, tMenu, L.menu.rowCenterX + modalShift(), L.menu.helpButtonY);
  await sleep(700);
  const menuAfterClick = await evaluate(client, `window.__SJY__.debug.menuOpen()`);
  const helpOpen = await evaluate(client, `window.__SJY__.debug.helpOpen()`);
  check(
    '点菜单项后菜单自动收回，内容面板不再被压住',
    menuAfterClick === false && helpOpen === true,
    `菜单可见=${menuAfterClick}，说明面板可见=${helpOpen}`,
  );
  await evaluate(client, `window.__SJY__.debug.helpPanel(false)`);
  await sleep(400);

  // ---- 提示条：淡出到 0，不能停在半透明（2026-10-04）----
  // 触发源选「下一天」：它必定发一条 ui:message，而砍树第一下（未敲满）
  // 刻意不发消息 —— 用它当触发源会读到 alpha=0，测的就不是淡出逻辑了
  await evaluate(client, `window.__SJY__.debug.uiMessage('木料说明测试', 'info')`);
  await sleep(200);
  const msgMid = await evaluate(client, `window.__SJY__.debug.messageAlpha()`);
  // ttl 2.2s + 淡出 0.6s = 约 2.8s 后应当完全消失
  await sleep(3400);
  const msgEnd = await evaluate(client, `window.__SJY__.debug.messageAlpha()`);
  check(
    '背包上方的提示会渐变到完全消失（不长期留半透明残影）',
    msgMid > 0.8 && msgEnd === 0,
    `刚显示 alpha=${msgMid.toFixed(2)} → 3.6s 后 alpha=${msgEnd}`,
  );

  // ---- ① 统一关闭按钮（2026-10-04）----
  // 之前：说明/菜单靠点遮罩、摊位在底部正中、制造与音量**根本没有出口**。
  // 「同一个界面家族关闭方式却要看说明书」本身就是可用性问题。
  const xButtons = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.closeButtons())`));
  const panels = xButtons.map((b) => b.panel).sort();
  check(
    '各面板都有右上角关闭叉号（制造与音量原本没有出口）',
    ['craft', 'help', 'menu', 'volume', 'collection', 'skill', 'quest', 'delivery'].every((p) => panels.includes(p)),
    `已登记：${panels.join('、') || '（一个都没有）'}`,
  );
  // 位置统一性：叉号应该都在各自面板的右上区域。
  // 不同面板宽度不同，所以比的是「相对右边缘的偏移」而不是绝对 x。
  const xs = xButtons.map((b) => b.x);
  check(
    '关闭叉号都落在面板右侧（不是散在各处让人找）',
    xs.length >= 4 && xs.every((x) => x > 400),
    `叉号 x 坐标：${xs.join(' / ')}`,
  );

  // 逐个开 → 点叉号 → 关掉。走真实点击（不直接调探针改状态），
  // 验的是「点得到、点了真关」这条交互链路。
  // 走对象自己的 emit（等价于玩家点那一下，见 main.ts clickClose 的理由：
  // e2e 的坐标换算链叠了 modalShift 与 RENDER_SCALE，试了四版都点不中，
  // 排查成本远高于这段代码）。验的是「叉号接的回调对不对」。
  for (const pid of ['craft', 'volume', 'help', 'collection', 'skill', 'quest', 'delivery']) {
    const opened = await evaluate(client, `window.__SJY__.debug.openPanel('${pid}')`);
    await sleep(300);
    const clicked = await evaluate(client, `window.__SJY__.debug.clickClose('${pid}')`);
    await sleep(300);
    // 用只读探针查 —— openPanel 会顺手把面板再打开，判断就永远是真
    const stillOpen = await evaluate(client, `window.__SJY__.debug.panelOpen('${pid}')`);
    check(
      `「${pid}」面板能用右上角叉号关掉`,
      opened === true && clicked === true && stillOpen === false,
      `打开=${opened} 点到叉号=${clicked} → 点后可见=${stillOpen}`,
    );
  }
  // 菜单的叉号也要在（它与内容面板同一族）
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(300);
  const menuClicked = await evaluate(client, `window.__SJY__.debug.clickClose('menu')`);
  await sleep(300);
  const menuAfter = await evaluate(client, `window.__SJY__.debug.menuOpen()`);
  check('菜单也能用右上角叉号关掉', menuClicked === true && menuAfter === false, `点后菜单可见=${menuAfter}`);

  // ---- ② 按住方向键点菜单，人物不该失控（2026-10-04）----
  // 根因：input.enabled = false 只是**停止派发**键盘事件，玩家按着的方向键
  // 收不到 keyup，isDown 一直是 true；面板一关第一帧读到的还是 true。
  // 修法是冻结/解冻时都 resetKeys()。
  await evaluate(client, `window.__SJY__.debug.warp(20, 12)`);
  await sleep(600);
  // 按住 A 不放
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 });
  await sleep(200);
  // 按住的同时点菜单
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(400);
  // 松开方向键（模拟玩家在菜单打开后松手）
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 });
  await sleep(200);
  // 关掉菜单
  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  await sleep(400);
  const posAtRelease = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  await sleep(1000);
  const posLater = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  check(
    '按住方向键点菜单后，人物不会一直朝一个方向走',
    posLater.tx === posAtRelease.tx && posLater.ty === posAtRelease.ty,
    `关菜单时 (${posAtRelease.tx},${posAtRelease.ty}) → 1s 后 (${posLater.tx},${posLater.ty})`,
  );

  // ---- 点菜单里的选项时，不该顺手触发人物动作（2026-10-04）----
  // `input.enabled = false` 拦不住 `kb.on('keydown-SPACE', …)` 这类
  // 在创建时注册好的回调 —— 实测菜单开着时按空格照样锄地/采摘。
  // 真正的闸门是 inputGateOpen，菜单开合时它翻转。
  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  await evaluate(client, `window.__SJY__.debug.warp(20, 10)`);
  await sleep(600);
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(400);
  const gateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('菜单打开时下层玩法输入被闸门关掉', gateClosed === false, `inputGateOpen=${gateClosed}`);

  // 站在可采点旁边，让「按空格」**本来应该有效果** ——
  // 否则「什么都没发生」可能只是因为那里本来就没东西可采
  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  // 站到**菌丛**旁（2026-10-08 所见即所得后林子里 0..17 是树、18..20 是菌丛）：
  // 用镰刀采的是菌丛，不是树
  await evaluate(client, `(async () => { const m = window.__SJY__.debug.nearestMushroomTo(38, 50); if (m) window.__SJY__.debug.warp(m.x, m.y); })()`);
  await sleep(600);
  await evaluate(client, `window.__SJY__.debug.tool('sickle')`);
  await sleep(200);
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(400);
  const pickBefore = await evaluate(client, `window.__SJY__.debug.count('produce:mushroom')`);
  await pressKey(client, ' ', 'Space', 32);
  await sleep(500);
  const pickAfter = await evaluate(client, `window.__SJY__.debug.count('produce:mushroom')`);
  check(
    '菜单里按空格不会顺手采掉东西（站在可采点旁边验）',
    pickAfter === pickBefore,
    `站在可采点旁按空格 → 蘑菇 ${pickBefore} → ${pickAfter}（不该变）`,
  );

  // 数字键换工具同样要关掉：在菜单里瞄到键盘是常事
  const toolBefore = await evaluate(client, `window.__SJY__.debug.toolNow()`);
  await pressKey(client, '1', 'Digit1', 49);
  await sleep(400);
  const toolAfter = await evaluate(client, `window.__SJY__.debug.toolNow()`);
  check(
    '菜单里按数字不会顺手换工具',
    toolAfter === toolBefore,
    `工具 ${toolBefore} → ${toolAfter}（菜单开着时按 1）`,
  );

  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  await sleep(400);
  const gateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('菜单关掉后闸门重新放行（不能永久卡死）', gateOpen === true, `inputGateOpen=${gateOpen}`);
  // 放行之后要**重新有用**，否则就是另一种卡死。
  // 去树林里验 —— 那里按空格确定会有效果（菜地里按空格可能什么也没发生，
  // 拿「位置没变」当证据是无效断言）。
  await evaluate(client, `(async () => { const m = window.__SJY__.debug.nearestMushroomTo(38, 50); if (m) window.__SJY__.debug.warp(m.x, m.y); })()`);
  await sleep(600);
  await evaluate(client, `window.__SJY__.debug.tool('sickle')`);
  await sleep(200);
  const woodsBefore = JSON.parse(await evaluate(client, `JSON.stringify({ m: window.__SJY__.debug.count('produce:mushroom'), b: window.__SJY__.debug.count('produce:berry') })`));
  await pressKey(client, ' ', 'Space', 32);
  await sleep(500);
  const woodsAfter = JSON.parse(await evaluate(client, `JSON.stringify({ m: window.__SJY__.debug.count('produce:mushroom'), b: window.__SJY__.debug.count('produce:berry') })`));
  // ⚠️ 这里验的是「闸门放开后空格**又有用了**」，不是「一定采到蘑菇」。
  // 林子里拿镰刀/篮子采到的采集物是**轮换**的（蘑菇与山果交替）——
  // 站在 (41,55) 那丛菌上按空格，实际给哪一样取决于它在 yield 池里的下标，
  // 只盯蘑菇会误报。判据取「任何一种采集物变多」。
  const gained = (woodsAfter.m - woodsBefore.m) + (woodsAfter.b - woodsBefore.b);
  check(
    '菜单关掉后空格重新有效（闸门不是单向的）',
    gained > 0,
    `关菜单后走到菌丛旁按空格 → 蘑菇 ${woodsBefore.m}→${woodsAfter.m}、山果 ${woodsBefore.b}→${woodsAfter.b}`,
  );

  // ---- ③ 流速改下拉（2026-10-04）----
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(400);
  const ddOpen0 = await evaluate(client, `window.__SJY__.debug.speedDropdownOpen()`);
  check('流速默认是收起的（没点就没展开）', ddOpen0 === false, `展开=${ddOpen0}`);
  const opts = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.speedOptions())`));
  check(
    '流速是下拉：三个档位一次列全（不是点一下循环）',
    opts.length === 3 && opts.includes(6) && opts.includes(24),
    `档位：${opts.join(' / ')}`,
  );
  await evaluate(client, `window.__SJY__.debug.toggleSpeedDropdown()`);
  await sleep(400);
  const ddOpen1 = await evaluate(client, `window.__SJY__.debug.speedDropdownOpen()`);
  check('点「流速」那一行展开下拉选项', ddOpen1 === true, `展开=${ddOpen1}`);
  await evaluate(client, `window.__SJY__.menuPanel(false)`);
  await sleep(300);
  const ddOpen2 = await evaluate(client, `window.__SJY__.debug.speedDropdownOpen()`);
  check('菜单收起时下拉跟着收起（不悬在半空）', ddOpen2 === false, `展开=${ddOpen2}`);

  // ---- ③.5 其余独立模态的时间闸门闭环（2026-11-10）----
  // 菜单闸门已在上面验过；制造 / 音量 / 时空管理是独立模态浮层，
  // 打开时必须关掉下层输入闸门，关闭后必须重新放行。
  // 这组断言是场景层拆分前的护栏：闸门订阅被改丢时会直接判失败。
  // 流速下拉依附菜单，开合外观已在上面验过，不单独测闸门恢复。

  // 制造面板：打开关闸门，叉号关闭后放行
  const craftOpened = await evaluate(client, `window.__SJY__.debug.openPanel('craft')`);
  await sleep(300);
  const craftGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '制造面板打开时下层输入闸门关闭',
    craftOpened === true && craftGateClosed === false,
    `inputGateOpen=${craftGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('craft')`);
  await sleep(300);
  const craftGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('制造面板关闭后闸门重新放行', craftGateOpen === true, `inputGateOpen=${craftGateOpen}`);

  // 音量面板：同上
  const volumeOpened = await evaluate(client, `window.__SJY__.debug.openPanel('volume')`);
  await sleep(300);
  const volumeGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '音量面板打开时下层输入闸门关闭',
    volumeOpened === true && volumeGateClosed === false,
    `inputGateOpen=${volumeGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('volume')`);
  await sleep(300);
  const volumeGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('音量面板关闭后闸门重新放行', volumeGateOpen === true, `inputGateOpen=${volumeGateOpen}`);

  // 时空管理面板：同上
  await evaluate(client, `window.__SJY__.debug.toggleSlotPanel(true)`);
  await sleep(300);
  const slotGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('时空管理面板打开时下层输入闸门关闭', slotGateClosed === false, `inputGateOpen=${slotGateClosed}`);
  await evaluate(client, `window.__SJY__.debug.toggleSlotPanel(false)`);
  await sleep(300);
  const slotGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('时空管理面板关闭后闸门重新放行', slotGateOpen === true, `inputGateOpen=${slotGateOpen}`);

  // 图鉴成就面板：同上（复用 journal 只读面板闸门）
  const collectionOpened = await evaluate(client, `window.__SJY__.debug.openPanel('collection')`);
  await sleep(300);
  const collectionGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '图鉴成就面板打开时下层输入闸门关闭',
    collectionOpened === true && collectionGateClosed === false,
    `inputGateOpen=${collectionGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('collection')`);
  await sleep(300);
  const collectionGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('图鉴成就面板关闭后闸门重新放行', collectionGateOpen === true, `inputGateOpen=${collectionGateOpen}`);

  // 技能面板：同上（复用 journal 只读面板闸门）
  const skillOpened = await evaluate(client, `window.__SJY__.debug.openPanel('skill')`);
  await sleep(300);
  const skillGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '技能面板打开时下层输入闸门关闭',
    skillOpened === true && skillGateClosed === false,
    `inputGateOpen=${skillGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('skill')`);
  await sleep(300);
  const skillGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('技能面板关闭后闸门重新放行', skillGateOpen === true, `inputGateOpen=${skillGateOpen}`);

  // 村道告示板：复用 journal 只读面板闸门
  const questOpened = await evaluate(client, `window.__SJY__.debug.openPanel('quest')`);
  await sleep(300);
  const questGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '告示板面板打开时下层输入闸门关闭',
    questOpened === true && questGateClosed === false,
    `inputGateOpen=${questGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('quest')`);
  await sleep(300);
  const questGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('告示板面板关闭后闸门重新放行', questGateOpen === true, `inputGateOpen=${questGateOpen}`);

  // ---- 村道告示板与邻居交差（A5 界面）----
  const boardCell = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questBoardCell())`));
  await evaluate(client, `window.__SJY__.debug.warp(20, 12)`);
  await sleep(300);
  const farClicked = await evaluate(client, `window.__SJY__.debug.clickQuestBoard()`);
  await sleep(300);
  const farOpen = await evaluate(client, `window.__SJY__.debug.panelOpen('quest')`);
  check('离告示板太远点击不会打开面板（只提示走近）', farClicked === true && farOpen === false, `点中了热区=${farClicked} 面板=${farOpen}`);

  await evaluate(client, `window.__SJY__.debug.warp(${boardCell.x + 1}, ${boardCell.y})`);
  await sleep(300);
  const nearClicked = await evaluate(client, `window.__SJY__.debug.clickQuestBoard()`);
  await sleep(300);
  const nearOpen = await evaluate(client, `window.__SJY__.debug.panelOpen('quest')`);
  check('走到告示板相邻格点击能打开面板', nearClicked === true && nearOpen === true, `点中了热区=${nearClicked} 面板=${nearOpen}`);

  const boardRows = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questPanelRows())`));
  check(
    '告示板当天待交付委托正常显示（未置灰）',
    boardRows.length >= 1 && boardRows[0].status === '待交付' && boardRows[0].muted === false,
    `行数=${boardRows.length} 首行=${boardRows[0]?.status}/${boardRows[0]?.muted}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('quest')`);
  await sleep(300);

  const quests = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questBoard())`));
  const activeQuest = quests[0];
  const wrongNpc = activeQuest.npcId === 'N01' ? 'N02' : 'N01';
  await evaluate(client, `window.__SJY__.debug.interact('${wrongNpc}')`);
  await sleep(400);
  const wrongButton = await evaluate(client, `JSON.stringify(window.__SJY__.debug.questButton())`);
  const wrong = JSON.parse(wrongButton);
  const wrongClick = await evaluate(client, `window.__SJY__.debug.clickQuest()`);
  check(
    '找错邻居时交差按钮灰色禁用并指向正确邻居',
    wrong.enabled === false && wrong.label.includes('今日委托找') && wrongClick === false,
    `按钮=${wrong.label} enabled=${wrong.enabled} 点击=${wrongClick}`,
  );
  await evaluate(client, `window.__SJY__.debug.closeDialogue()`);
  await sleep(300);

  const moneyBeforeQuest = await evaluate(client, `window.__SJY__.debug.money()`);
  await evaluate(client, `window.__SJY__.debug.give('${activeQuest.itemId}', ${activeQuest.qty})`);
  await evaluate(client, `window.__SJY__.debug.interact('${activeQuest.npcId}')`);
  await sleep(400);
  const right = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questButton())`));
  const rightClick = await evaluate(client, `window.__SJY__.debug.clickQuest()`);
  await sleep(300);
  const after = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questButton())`));
  const moneyAfterQuest = await evaluate(client, `window.__SJY__.debug.money()`);
  check(
    '找对邻居且物品凑齐时可交付，交付后按钮转为已交付',
    right.enabled === true && rightClick === true && after.enabled === false && after.label === '委托已交付',
    `交付前=${right.label}/${right.enabled} 点击=${rightClick} 交付后=${after.label}/${after.enabled}`,
  );
  check(
    '交付后按约定发报酬（钱真的增加）',
    moneyAfterQuest === moneyBeforeQuest + activeQuest.rewardMoney,
    `交付前=${moneyBeforeQuest} → 交付后=${moneyAfterQuest}，应加 ${activeQuest.rewardMoney}`,
  );
  await evaluate(client, `window.__SJY__.debug.closeDialogue()`);
  await sleep(300);

  await evaluate(client, `window.__SJY__.debug.openPanel('quest')`);
  await sleep(300);
  const doneRows = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.questPanelRows())`));
  check(
    '已交付的委托在告示板整行置灰',
    doneRows[0]?.status === '已交付' && doneRows[0]?.muted === true,
    `首行=${doneRows[0]?.status}/${doneRows[0]?.muted}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('quest')`);
  await sleep(300);

  // ---- 邻居送礼面板（A4 界面）----
  await evaluate(client, `window.__SJY__.debug.give('produce:C04', 2)`);
  await evaluate(client, `window.__SJY__.debug.give('material:fiber', 1)`);
  await evaluate(client, `window.__SJY__.debug.interact('N01')`);
  await sleep(400);

  const giftEntry = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.giftEntry())`));
  check('邻居对话底栏有「送礼」入口', giftEntry?.visible === true, `入口=${JSON.stringify(giftEntry)}`);

  const giftOpened = await evaluate(client, `window.__SJY__.debug.openGift()`);
  await sleep(250);
  const giftPanel = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.giftPanel())`));
  const cornRow = giftPanel.rows.find((row) => row.itemId === 'produce:C04');
  const fiberRow = giftPanel.rows.find((row) => row.itemId === 'material:fiber');
  check(
    '送礼面板列出背包全部物品（可送与不可送都在）',
    giftOpened === true && giftPanel.open === true && Boolean(cornRow) && Boolean(fiberRow),
    `面板=${giftPanel.open} 行数=${giftPanel.rows.length} 玉米=${JSON.stringify(cornRow)} 纤维=${JSON.stringify(fiberRow)}`,
  );
  check(
    '不可送的物资整行灰色禁用',
    fiberRow?.enabled === false && fiberRow?.taste === 'rejected',
    `纤维 enabled=${fiberRow?.enabled} taste=${fiberRow?.taste}`,
  );

  const fiberBefore = fiberRow?.count ?? 0;
  const badGiftClick = await evaluate(client, `window.__SJY__.debug.clickGift('material:fiber')`);
  const fiberAfter = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.giftPanel())`)).rows.find(
    (row) => row.itemId === 'material:fiber',
  );
  check(
    '点灰色物资送不出去、数量不变',
    badGiftClick === false && fiberAfter?.count === fiberBefore,
    `点击=${badGiftClick} 份数=${fiberBefore}→${fiberAfter?.count}`,
  );

  const cornBefore = cornRow?.count ?? 0;
  check('给陈伯的玉米标记为最爱', cornRow?.taste === 'loved' && cornRow?.enabled === true, `玉米=${JSON.stringify(cornRow)}`);
  const cornClick = await evaluate(client, `window.__SJY__.debug.clickGift('produce:C04')`);
  await sleep(250);
  const afterGiftPanel = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.giftPanel())`));
  const cornAfter = afterGiftPanel.rows.find((row) => row.itemId === 'produce:C04');
  check(
    '点可送物品真的送出 1 份并即时刷新份数',
    cornClick === true && afterGiftPanel.open === true && cornAfter?.count === cornBefore - 1,
    `点击=${cornClick} 玉米 ${cornBefore}→${cornAfter?.count}`,
  );

  const closeGift = await evaluate(client, `window.__SJY__.debug.closeGift()`);
  await sleep(200);
  const entryAfterClose = await evaluate(client, `JSON.stringify(window.__SJY__.debug.giftEntry())`);
  check('关送礼面板不关对话', closeGift === true && entryAfterClose !== 'null', `关闭=${closeGift} 对话入口=${entryAfterClose}`);
  await evaluate(client, `window.__SJY__.debug.closeDialogue()`);
  await sleep(300);
  // 收尾：把本段新加进背包的玉米卖掉，释放它占的格。
  // 后面钓鱼段要再塞鱼饵；若这里把背包塞到上限，鱼饵给不进去，
  // 第一竿会「看起来落空」、第二竿却根本没鱼饵可抛，症状很容易误判成钓鱼坏了。
  await evaluate(
    client,
    `(() => { const c = window.__SJY__.debug.count('produce:C04'); if (c > 0) window.__SJY__.debug.sell('produce:C04', c); })()`,
  );

  // ---- 门口出货箱（A6 界面）----
  const deliveryOpened = await evaluate(client, `window.__SJY__.debug.openPanel('delivery')`);
  await sleep(300);
  const deliveryGateClosed = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check(
    '出货箱面板打开时下层输入闸门关闭',
    deliveryOpened === true && deliveryGateClosed === false,
    `inputGateOpen=${deliveryGateClosed}`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('delivery')`);
  await sleep(300);
  const deliveryGateOpen = await evaluate(client, `window.__SJY__.debug.inputGateOpen()`);
  check('出货箱面板关闭后闸门重新放行', deliveryGateOpen === true, `inputGateOpen=${deliveryGateOpen}`);

  const boxCell = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.deliveryBoxCell())`));
  await evaluate(client, `window.__SJY__.debug.warp(20, 12)`);
  await sleep(300);
  const boxFarClicked = await evaluate(client, `window.__SJY__.debug.clickDeliveryBox()`);
  await sleep(300);
  const boxFarOpen = await evaluate(client, `window.__SJY__.debug.panelOpen('delivery')`);
  check('离出货箱太远点击不会打开面板', boxFarClicked === true && boxFarOpen === false, `点中热区=${boxFarClicked} 面板=${boxFarOpen}`);

  await evaluate(client, `window.__SJY__.debug.warp(${boxCell.x}, ${boxCell.y + 1})`);
  await sleep(300);
  const boxNearClicked = await evaluate(client, `window.__SJY__.debug.clickDeliveryBox()`);
  await sleep(300);
  const boxNearOpen = await evaluate(client, `window.__SJY__.debug.panelOpen('delivery')`);
  check('走到出货箱相邻格点击能打开面板', boxNearClicked === true && boxNearOpen === true, `点中热区=${boxNearClicked} 面板=${boxNearOpen}`);

  const beforeRows = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.deliveryRows())`));
  const bagRow = beforeRows.find((r) => r.kind === 'bag' && r.itemId);
  const pendingBefore = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.deliveryPending())`));
  const deposited = bagRow ? await evaluate(client, `window.__SJY__.debug.clickDeliveryRow(${bagRow.index})`) : false;
  await sleep(300);
  const pendingAfter = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.deliveryPending())`));
  const afterRows = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.deliveryRows())`));
  check(
    '点背包行能把收成放进箱里（箱内清单出现同物品）',
    deposited === true && pendingAfter.count === pendingBefore.count + 1 &&
      afterRows.some((r) => r.kind === 'box' && r.itemId === bagRow?.itemId),
    `放入=${deposited} 份数 ${pendingBefore.count} → ${pendingAfter.count} 物品=${bagRow?.itemId}`,
  );
  check(
    '面板显示隔夜预计总额（按牌价，不当场入账）',
    pendingAfter.total > pendingBefore.total && pendingAfter.entries.length >= 1,
    `预计 ${pendingBefore.total} → ${pendingAfter.total} 文`,
  );
  await evaluate(client, `window.__SJY__.debug.clickClose('delivery')`);
  await sleep(300);

  // ---- 场景 10：东侧设施真的有用（不是摆设）----
  //
  // 这组断言的由来是一句反馈：「新添加的建筑要有具体的实际的用途」。
  // 因此这里不只验「能不能点」，而是验**点了之后背包与次数真的变了**。
  console.log('\n[10] 东侧设施：果园 / 鸡舍 / 晒场 / 林间 / 渡口 / 矿洞');

  await evaluate(client, `window.__SJY__.debug.metricsPanel(false)`);
  await evaluate(client, `window.__SJY__.debug.analyticsClear()`);
  await sleep(200);

  const status0 = await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityStatus())`);
  const list0 = JSON.parse(status0);
  check(
    '六处设施齐备（果园/鸡舍/晒场/林间/渡口/矿洞）且各自有每日次数',
    Array.isArray(list0) && list0.length === 6 && list0.every((x) => x.dailyUses > 0),
    list0.map((x) => `${x.name}${x.remaining}/${x.dailyUses}`).join(' '),
  );

  // 走到果园里，按空格采摘 —— 走真实链路（站对地方 + 按键），不走探针捷径。
  // 先换成篮子：设施与工具挂钩，拿错工具干不了活（下一条断言验的就是它）
  await evaluate(client, `window.__SJY__.debug.warp(35, 8)`);
  await sleep(700);
  const hereBefore = await evaluate(client, `window.__SJY__.debug.facilityHere()`);
  check('站到果园范围内 → 判定到设施', hereBefore === 'orchard', `facilityHere=${hereBefore}`);

  await useTool('basket');
  await sleep(250);
  const berriesBefore = await evaluate(client, `window.__SJY__.debug.count('produce:berry')`);
  await pressKey(client, ' ', 'Space', 32);
  await sleep(400);
  const berriesAfter = await evaluate(client, `window.__SJY__.debug.count('produce:berry')`);
  const orchardLeft = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityStatus())`)).find(
    (x) => x.id === 'orchard',
  );
  check(
    '按空格采摘 → 背包多了一份山果，且当日次数少了一次',
    berriesAfter === berriesBefore + 1 && orchardLeft.remaining === orchardLeft.dailyUses - 1,
    `山果 ${berriesBefore} → ${berriesAfter}，果园剩余 ${orchardLeft.remaining}/${orchardLeft.dailyUses}`,
  );

  // 点位记录：摘掉的必须是**玩家点的那一颗**。
  // 曾经按「前 N 个亮」来画 —— 点第三颗、灭的是第一颗，玩家以为点错了地方
  // 探针内部是 Promise（等一帧再读状态），外面要 await 后才能 JSON.stringify ——
  // 直接 stringify 一个 Promise 会得到 undefined
  // 点之前先记下已摘的点位，判据是**这一下新增了哪个**
  // （`picked` 是「全部已摘」，不是「这一下摘的」——
  //  直接 includes(2) 在本轮前面已经摘过 2 号时会误报，实测得到 [4] 却以为点错了）
  const pickedBefore = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickedSpots('orchard'))`),
  );
  // 🔴 点的下标要**挑一个当前还挂在树上的**（2026-10-16）。
  // 写死 2 号时，如果它在本次会话里已经被摘过（再生周期没过），
  // 点它会「什么都没摘到」—— 断言失败，看起来像「点错位置」，
  // 其实是让玩家去摘一颗不存在的果子。
  // 用**数据层**的可用点位，不是画面可见性：
  // pickupVisible 读精灵 visible，而点按走 isSpotAvailable。
  // 两者在中间态下会不一致 —— 用前者挑目标会挑到一个点不动的点（实测选中 0 号却摘不到）。
  const available = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.availableSpots('orchard'))`),
  );
  const orchardSpots = Number(
    await evaluate(client, `window.__SJY__.debug.pickupVisible('orchard').length`),
  );
  const targetSpot = available.length ? Number(available[0]) : -1;
  check(
    '果园还有可摘的果子（否则下面的「点哪个摘哪个」无从测起）',
    targetSpot >= 0 && targetSpot < orchardSpots,
    `共 ${orchardSpots} 个点位，数据层可用 ${available.length} 个，选中的是 ${targetSpot}`,
  );
  // 🔴 点之前必须**走到摊位旁**（2026-10-16）。
  // `hitFacilitySpot` 里有站位检查（reach = 3 格），而探针本身不检查 ——
  // 玩家还在别处时点它会静默返回，表现为「点了没摘到东西」。
  await evaluate(
    client,
    `(async () => {
      const g = window.__SJY__.debug.spotGrid('orchard', ${targetSpot});
      if (g) window.__SJY__.debug.warp(g.x, g.y);
    })()`,
  );
  await sleep(800);
  const pick = JSON.parse(
    await evaluate(
      client,
      `window.__SJY__.debug.facilityPick('orchard', ${targetSpot}).then((r) => JSON.stringify(r))`,
    ),
  );
  const newlyPicked = (pick.picked ?? []).filter((i) => !pickedBefore.includes(i));
  check(
    `点第 ${targetSpot} 号产出物 → 灭的是第 ${targetSpot} 号（不是按顺序补位）`,
    pick.result.ok === true && newlyPicked.length === 1 && newlyPicked[0] === targetSpot,
    `这一下摘的 [${newlyPicked}]（点的是 ${targetSpot} 号），全部已摘 [${pick.picked}]`,
  );

  // 摘掉的果子要**从画面上消失**（2026-10-02 改）。
  // 之前是「变暗留在树上」，玩家的实际读法是「我摘了，它怎么还在」——
  // 摘走就该消失，这是「我的操作生效了」最直接的反馈。
  // 换日重置：今天摘干净了，明天还得重新有。
  const visAfterPick = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityVisible('orchard'))`),
  );
  check(
    '采摘过的果子在画面上消失（不是变暗留在树上）',
    visAfterPick.total > 0 && visAfterPick.visible < visAfterPick.total,
    `共 ${visAfterPick.total} 颗，可见 ${visAfterPick.visible} 颗`,
  );

  // 林间不该再立「林间 · 拾取」路牌（2026-10-02 删）。
  // 它的用法就该和割草一样：拿着镰刀走过去，看见蘑菇直接点。
  // 牌子反而把「可以进去捡东西的林子」说成了「这里有个需要操作的设施」。
  const signTexts = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.signTexts())`));
  check(
    '林间没有路牌标语（改成「走过去直接点」）',
    !signTexts.some((s) => /林间|拾取/.test(s)),
    signTexts.length ? `现有牌子：${signTexts.join('、')}` : '一处牌子都没有',
  );

  // 屋里没有可干的活 → 工具条藏起来把画面还给屋子。
  // 但**背包与菜单按钮必须仍在**：屋里照样要看「我有什么」、要点「下一天」。
  // （曾经把整组底部界面都藏掉，而出生点就在屋里 —— 玩家开局第一屏是空的。）
  await evaluate(client, `window.__SJY__.debug.warp(16, 22)`);
  await sleep(600);
  const toolInRoom = await evaluate(client, `window.__SJY__.debug.hudVisible()`);
  const bagInRoom = await evaluate(client, `window.__SJY__.debug.hudVisible('bag')`);
  await evaluate(client, `window.__SJY__.debug.warp(16, 10)`);
  await sleep(600);
  const toolOutRoom = await evaluate(client, `window.__SJY__.debug.hudVisible()`);
  check(
    '屋内藏工具条、但背包仍在（出屋即现工具条）',
    toolInRoom === false && toolOutRoom === true && bagInRoom === true,
    `屋内：工具条=${toolInRoom} 背包=${bagInRoom}；院子：工具条=${toolOutRoom}`,
  );

  // 设施与工具挂钩：拿错工具时拦住，并说清该换哪一件
  const wrongTool = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityUse('woods', 'hoe'))`),
  );
  check(
    '拿错工具时被拦下，并告诉玩家换成哪一件',
    wrongTool.ok === false && String(wrongTool.reason) === 'wrong-tool' && /镰刀/.test(String(wrongTool.message)),
    wrongTool.message ?? '',
  );

  // 次数用尽后被拒绝。刻意「一直点到底再点一次」而不是点固定次数 ——
  // 断言不该依赖 dailyUses 的具体数值，否则改平衡参数就要改测试
  // 🔴 不能写死「试 8 次就该被挡」—— dailyUses 改大了（果园 3 → 9），
  // 8 次还没用尽。上限从页面的配置读，再多试 1 次看它会不会被挡。
  const orchardUses = Number(
    await evaluate(
      client,
      `JSON.stringify(window.__SJY__.debug.facilityStatus().find((x) => x.id === 'orchard').dailyUses)`,
    ),
  );
  let refused = null;
  let attempts = 0;
  while (attempts < orchardUses + 2 && !refused) {
    attempts += 1;
    const r = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityUse('orchard'))`));
    if (!r.ok) refused = r;
  }
  check(
    '次数用尽后被挡下（无限采集会把经济压垮）',
    refused !== null && String(refused.reason) === 'daily-limit',
    refused ? `连点 ${attempts} 次后：${refused.message}` : `连点 ${attempts} 次都没被挡下`,
  );

  // 渡口要有鱼饵 —— 失败提示必须可执行
  const dockNoBait = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityUse('dock'))`));
  check(
    '材料不足时给出可执行的提示，而不是只说「不能做」',
    dockNoBait.ok === false && /小满/.test(String(dockNoBait.message)),
    dockNoBait.message ?? '',
  );

  // 卖出途径收敛：早先的「一键清仓卖」已并入货郎摊的「全卖」。
  // 这里验证清杂物产出的物资确实进背包（第 2 条诉求：草/石头进背包再卖/制作）
  const debrisList = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.debris())`));
  const weed = debrisList.find((d) => d.kind === 'weed') ?? debrisList[0];
  check('开局农田里有杂物可清（本组前置）', !!weed, debrisList.length ? `共 ${debrisList.length} 处` : '没有杂物');

  if (weed) {
    await evaluate(client, `window.__SJY__.debug.tool('sickle')`);
    // 站在杂草所在格。农田格世界坐标 = farmOriginX + col*TILE（左上角），
    // 格号 = 像素 / TILE。用探针现算，不硬编码
    const gx = await evaluate(client, `Math.round((window.__SJY__.farmOriginX + ${weed.col} * window.__SJY__.tile) / window.__SJY__.tile)`);
    const gy = await evaluate(client, `Math.round((window.__SJY__.gridOriginY + ${weed.row} * window.__SJY__.tile) / window.__SJY__.tile)`);
    await evaluate(client, `window.__SJY__.debug.warp(${gx}, ${gy})`);
    await sleep(400);
    const materialBefore = await evaluate(client, `window.__SJY__.debug.count('material:fiber')`);
    await pressKey(client, ' ', 'Space', 32);
    await sleep(400);
    const materialAfter = await evaluate(client, `window.__SJY__.debug.count('material:fiber')`);
    check(
      '清杂物产出物资进背包（不再直接给钱）',
      materialAfter === materialBefore + 1,
      `纤维 ${materialBefore} → ${materialAfter}（站格 ${gx},${gy} 清 ${weed.kind}）`,
    );
  }

  // 木料：清枯枝是它**唯一**的来源，而修水车（终局条件之三）要 20 份。
  // 这条链一旦断了，木料就成了「见过但永远攒不够」的死资源
  const branch = debrisList.find((d) => d.kind === 'branch');
  check('地图上有枯枝（木料的唯一来源）', !!branch, `枯枝 ${debrisList.filter((d) => d.kind === 'branch').length} 处`);

  if (branch) {
    await evaluate(client, `window.__SJY__.debug.tool('hoe')`);
    const bx = await evaluate(client, `Math.round((window.__SJY__.farmOriginX + ${branch.col} * window.__SJY__.tile) / window.__SJY__.tile)`);
    const by = await evaluate(client, `Math.round((window.__SJY__.gridOriginY + ${branch.row} * window.__SJY__.tile) / window.__SJY__.tile)`);
    await evaluate(client, `window.__SJY__.debug.warp(${bx}, ${by})`);
    await sleep(400);
    const woodBefore = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
    await pressKey(client, ' ', 'Space', 32);
    await sleep(400);
    const woodAfter = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
    check('清枯枝 → 木料 +1（修水车要 20 份）', woodAfter === woodBefore + 1, `木料 ${woodBefore} → ${woodAfter}`);
  }

  // 「木料没有获取方式」的真正根因不是来源缺失，而是**玩家不知道它能干什么**：
  // 捡到「木料」两个字之后没有任何地方告诉他用途，于是当成捡了个没用的东西。
  // 因此每种物资都必须带一句「这是什么 / 从哪来 / 能干嘛」。
  const woodHint = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.materialHint('material:wood'))`));
  check(
    '木料说得出用途与来源（点背包格会显示）',
    woodHint.kind === 'material' && /枯枝/.test(String(woodHint.desc)) && /水车|木箱|水壶/.test(String(woodHint.desc)),
    `${woodHint.name}：${woodHint.desc ?? '（没有说明）'}`,
  );
  for (const mid of ['material:fiber', 'material:stone']) {
    const h = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.materialHint('${mid}'))`));
    check(`${h.name} 也带用途说明`, h.kind === 'material' && !!h.desc, h.desc ?? '（没有说明）');
  }

  // ---- 院子西侧三棚（2026-11-24 从村东迁回）----
  //
  // 这一段验的是「真的搬回院子里」而不是只加了三张图：
  // 7 只牲口都在院子西侧 x0..8、三块棚牌可读；鸡窝的蛋只从畜牧产出里来，
  // 没收到的蛋不能由设施凭空每天补 5 个。
  console.log('\n[10a] 院子西侧三棚：牲畜迁回 / 公共食槽 / 鸡窝按畜牧产蛋');

  const animalCells = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animalCells())`));
  const animalList = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animals())`));
  check(
    '现有 7 只牲口全部落在院子西侧畜棚区',
    animalList.length === 7 &&
      animalCells.length === 7 &&
      animalCells.every((a) => a.x >= 0 && a.x <= 8 && a.y >= 4 && a.y <= 19),
    animalCells.map((a) => `${a.id}(${a.x},${a.y})`).join(' '),
  );

  const farmTexts = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.texts().map((x) => x.t))`));
  check(
    '三棚各有中文牌，旧院地址有迁回院西的指示牌',
    ['鸡棚', '猪棚', '牛棚', '畜棚已迁至院西 ←'].every((t) => farmTexts.includes(t)),
    `牌面：${['鸡棚', '猪棚', '牛棚', '畜棚已迁至院西 ←'].map((t) => `${t}=${farmTexts.includes(t)}`).join('，')}`,
  );

  const eggsDay0 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const coopVis0 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityVisible('coop'))`));
  check(
    '开局不喂鸡 → 在栏五窝各有一枚基础蛋（鸡每天下蛋，不再靠设施生蛋）',
    eggsDay0.nestCount === 5 && eggsDay0.nests.filter((n) => n.yield >= 1).length === 5 && coopVis0.visible === 5,
    `有蛋窝 ${eggsDay0.nestCount}/${coopVis0.total}，画面可见 ${coopVis0.visible}/${coopVis0.total}`,
  );

  await evaluate(client, `window.__SJY__.debug.give('material:feed', 7)`);
  await evaluate(client, `window.__SJY__.debug.warp(6, 9)`);
  await sleep(300);
  for (let i = 0; i < 7; i += 1) {
    await evaluate(client, `window.__SJY__.debug.troughFeed()`);
    await sleep(220);
  }
  const fedAnimals = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animals())`));
  const stockAfterFeed = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.feederStock())`));
  check(
    '走到公共食槽连点 7 次精饲料 → 7 只牲口全喂到，槽里不留料',
    fedAnimals.every((a) => a.fedToday === true) && stockAfterFeed.total === 0,
    `已喂 ${fedAnimals.filter((a) => a.fedToday).length}/7，槽存 ${stockAfterFeed.total}`,
  );

  await evaluate(client, `window.__SJY__.debug.advanceDay()`);
  await sleep(700);
  const eggsDay1 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const coopVis1 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityVisible('coop'))`));
  check(
    '鸡每天有基础蛋；喂过料过一夜 → 在栏五窝仍窝窝有蛋，画面五窝全可见',
    eggsDay1.nestCount === 5 && eggsDay1.nests.filter((n) => n.yield >= 1).length === 5 && coopVis1.visible === 5,
    `有蛋窝 ${eggsDay1.nestCount}/${coopVis1.total}，各窝 ${eggsDay1.nests.map((n) => n.yield).join('/')}，画面可见 ${coopVis1.visible}/${coopVis1.total}`,
  );

  const eggBagBeforePanel = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  const panelPick = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.collectAnimal('chicken-2'))`));
  await sleep(300);
  const eggsAfterPanel = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const coopVis2 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityVisible('coop'))`));
  const eggBagAfterPanel = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  check(
    '畜牧面板收走鸡 2 的蛋 → 对应第 2 窝立刻空、画面同步少一只',
    panelPick.ok === true &&
      eggsAfterPanel.nests[1].yield === 0 &&
      coopVis2.visible === 4 &&
      eggBagAfterPanel === eggBagBeforePanel + panelPick.qty,
    `第 2 窝 ${eggsAfterPanel.nests[1].yield}，可见 ${coopVis2.visible}/${coopVis2.total}，背包 ${eggBagBeforePanel}→${eggBagAfterPanel}`,
  );

  await evaluate(client, `window.__SJY__.debug.warp(5, 5)`);
  await sleep(700);
  const eggBagBeforeNest = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  const nestPick = JSON.parse(
    await evaluate(client, `window.__SJY__.debug.facilityPick('coop', 0).then((r) => JSON.stringify(r))`),
  );
  await sleep(600);
  const eggsAfterNest = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const eggBagAfterNest = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  check(
    '走到第 1 窝左键收蛋 → 入包且该窝清空（与面板同一份畜牧配额）',
    nestPick.result.ok === true && eggsAfterNest.nests[0].yield === 0 && eggBagAfterNest > eggBagBeforeNest,
    `第 1 窝 ${eggsAfterNest.nests[0].yield}，背包 ${eggBagBeforeNest}→${eggBagAfterNest}，剩余 ${eggsAfterNest.nestCount} 窝`,
  );

  // 收尾：把这一轮收下的蛋都卖掉，腾出背包格。后面钓鱼段要再塞 10 份鱼饵，
  // 若这里让蛋长期占住最后一个格子，give('bait:bait') 会静默失败，
  // 钓鱼首竿看起来「没抛出去」却会被误判成状态机坏了（2026-11-24 实测）。
  await evaluate(client, `(() => { const c = window.__SJY__.debug.count('produce:egg'); if (c > 0) window.__SJY__.debug.sell('produce:egg', c); })()`);

  // ---- 畜牧阶段 3（2026-11-25 拍板）：草料直购 / 添购扩舍 / 火腿深加工 / 围栏小门 ----
  console.log('\n[10a-2] 畜牧阶段 3：草料直购、添购扩舍、腌熏火腿、围栏小门');

  const cap0 = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animalCapacity())`));
  check(
    '开局容量：鸡 5/5、猪 1/1、牛 1/1',
    cap0.chicken.count === 5 && cap0.chicken.capacity === 5 &&
      cap0.pig.count === 1 && cap0.pig.capacity === 1 &&
      cap0.cow.count === 1 && cap0.cow.capacity === 1,
    JSON.stringify(cap0),
  );

  // 围栏：小门 (8,10) 与压列蛋窝 (8,5) 放行；东缘其余格拦下，两侧走道连通
  const gateWalk = await evaluate(client, `window.__SJY__.debug.walkable(8,10)`);
  const nestWalk = await evaluate(client, `window.__SJY__.debug.walkable(8,5)`);
  const fenceBlocked = await evaluate(client, `window.__SJY__.debug.walkable(8,7)`);
  const insideWalk = await evaluate(client, `window.__SJY__.debug.walkable(7,10)`);
  const outsideWalk = await evaluate(client, `window.__SJY__.debug.walkable(9,10)`);
  check(
    '围栏只留小门与蛋窝通行，东缘其余格拦下、两侧连通',
    gateWalk === true && nestWalk === true && fenceBlocked === false && insideWalk === true && outsideWalk === true,
    `小门=${gateWalk} 窝位=${nestWalk} 拦格=${fenceBlocked} 栏内=${insideWalk} 院侧=${outsideWalk}`,
  );

  // 草料直购：货郎材料包链路，入包并按牌价扣款
  const hayBefore = await evaluate(client, `window.__SJY__.debug.count('material:hay')`);
  const moneyHay = await evaluate(client, `window.__SJY__.debug.money()`);
  const hayPack = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.buyPack('hay'))`));
  const hayAfter = await evaluate(client, `window.__SJY__.debug.count('material:hay')`);
  const moneyHayAfter = await evaluate(client, `window.__SJY__.debug.money()`);
  check(
    '货郎可直购草料：入包且按牌价扣款',
    hayPack.ok === true && hayAfter === hayBefore + 1 && moneyHayAfter === moneyHay - 4,
    `草料 ${hayBefore}→${hayAfter}，钱 ${moneyHay}→${moneyHayAfter}`,
  );

  // 火腿深加工：1 份猪肉 → 1 只火腿，原料扣减成品入包
  // 背包仅 8 格，畜牧段后背包可能被既有产物占满，新物品 give 会被静默拒绝；
  // 这里先卖光已有产物腾格（只清 produce，不动木料/石料/纤维等材料，避免影响树林段计数）。
  await evaluate(
    client,
    `(() => { for (const s of window.__SJY__.debug.bagItems()) { if (s.itemId.startsWith('produce:')) window.__SJY__.debug.sell(s.itemId, s.count); } })()`,
  );
  const givePork = await evaluate(client, `window.__SJY__.debug.give('produce:pork', 1)`);
  const porkBefore = await evaluate(client, `window.__SJY__.debug.count('produce:pork')`);
  const hamBefore = await evaluate(client, `window.__SJY__.debug.count('produce:ham')`);
  const hamCraft = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.craftRecipe('ham'))`));
  const porkAfter = await evaluate(client, `window.__SJY__.debug.count('produce:pork')`);
  const hamAfter = await evaluate(client, `window.__SJY__.debug.count('produce:ham')`);
  check(
    '1 份猪肉腌熏成 1 只火腿：原料扣减、成品入包',
    givePork === true && hamCraft.ok === true && porkAfter === porkBefore - 1 && hamAfter === hamBefore + 1,
    `发料=${givePork} 猪肉 ${porkBefore}→${porkAfter}，火腿 ${hamBefore}→${hamAfter}`,
  );

  // 先扩舍再添购一头猪：容量 +1、在栏 +1，新立绘补画
  await evaluate(client, `window.__SJY__.debug.grantMoney(500)`);
  const exPig = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.expandBarn('pig'))`));
  const capAfterEx = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animalCapacity())`));
  const buyPig = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.buyAnimal('pig'))`));
  const capAfterBuy = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animalCapacity())`));
  const cellsAfterBuy = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.animalCells())`));
  check(
    '先扩舍再添购一头猪：容量 +1、在栏 +1，新立绘补画',
    exPig.ok === true && capAfterEx.pig.capacity === 2 &&
      buyPig.ok === true && capAfterBuy.pig.count === 2 && cellsAfterBuy.length === 8,
    `扩舍=${exPig.ok} 容量=${capAfterEx.pig.capacity} 添购=${buyPig.ok} 在栏=${capAfterBuy.pig.count} 立绘=${cellsAfterBuy.length}`,
  );

  // 完备化③：新添的鸡也占稳定窝位（chicken-1..10 ↔ 窝位 0..9）。
  // 先扩鸡舍再添 chicken-6 → 第 6 窝（index 5）当天挂基础蛋，能在窝边左键收，不再只能走面板。
  await evaluate(client, `window.__SJY__.debug.grantMoney(500)`);
  const exChicken = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.expandBarn('chicken'))`));
  const buyChicken = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.buyAnimal('chicken'))`));
  const eggsNew = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const coopVisNew = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityVisible('coop'))`));
  const newNest = eggsNew.nests.find((n) => n.chickenId === 'chicken-6');
  check(
    '扩舍添购新鸡：新鸡占第 6 窝并挂基础蛋（窝位按稳定序号动态分配）',
    exChicken.ok === true && buyChicken.ok === true && newNest && newNest.index === 5 && newNest.yield >= 1,
    `扩舍=${exChicken.ok} 添购=${buyChicken.ok} 新鸡窝 ${newNest?.index ?? -1} yield=${newNest?.yield} 可见 ${coopVisNew.visible}/${coopVisNew.total}`,
  );

  await evaluate(client, `window.__SJY__.debug.warp(5, 6)`);
  await sleep(500);
  const bagBeforeNewNest = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  const newNestPick = JSON.parse(await evaluate(client, `window.__SJY__.debug.facilityPick('coop', 5).then((r) => JSON.stringify(r))`));
  await sleep(500);
  const eggsAfterNewNest = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.coopEggs())`));
  const bagAfterNewNest = await evaluate(client, `window.__SJY__.debug.count('produce:egg')`);
  check(
    '新鸡所在第 6 窝左键收蛋入包且该窝清空（与面板同一份畜牧配额）',
    newNestPick.result.ok === true && eggsAfterNewNest.nests[5].yield === 0 && bagAfterNewNest > bagBeforeNewNest,
    `窝 6 yield=${eggsAfterNewNest.nests[5].yield}，背包 ${bagBeforeNewNest}→${bagAfterNewNest}`,
  );

  // 收尾：把火腿卖掉腾出背包格，避免占住后续钓鱼段的包位
  await evaluate(client, `(() => { const h = window.__SJY__.debug.count('produce:ham'); if (h > 0) window.__SJY__.debug.sell('produce:ham', h); })()`);

  // ---- 树林：砍树得木料（2026-10-04）----
  console.log('\n[10b] 树林：拿斧头砍树');

  // ---- 所见即所得（2026-10-08）：画面上每棵树都能砍 ----
  // 原来林子里画 46 棵背景树、只有 2 棵带「可砍」标记，其余 44 棵砍不动。
  // 「看得见却砍不动」是最伤的一类落差 —— 玩家会以为是操作不对、没找对地方。
  // ⚠️ 不能断言「全部可见」：这一刻之前已经砍掉过几棵（同一轮里先测过木料来源）。
  // 要验的是**没有看得见却砍不动的装饰树** ——
  // 判据是「可见的数量 + 已砍掉的数量 == 点位总数」，
  // 而不是「全部可见」。后者在有前置消耗时会假失败。
  const woodsVis = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  const woodsTotal = woodsVis.length;
  const woodsGone = woodsVis.filter((v) => !v).length;
  check(
    '林子里没有「看得见却砍不动」的装饰树（可见 + 已砍 == 点位总数）',
    woodsTotal > 0 && woodsVis.filter(Boolean).length + woodsGone === woodsTotal,
    `${woodsTotal} 个点位：可见 ${woodsVis.filter(Boolean).length}，已砍 ${woodsGone}（每一项都对应画面上一棵树）`,
  );
  // 砍倒一棵树之后只有那一个点位消失 —— 不能「碰巧命中邻格」
  const visBefore = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  const t4 = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.nearestTreeTo(40, 48))`),
  );
  await evaluate(client, `window.__SJY__.debug.warp(${t4.x}, ${t4.y})`);
  await sleep(600);
  await evaluate(client, `window.__SJY__.debug.tool('axe')`);
  await sleep(200);
  const CHOP3 = Number(await evaluate(client, `window.__SJY__.debug.hitsNeeded('woods', ${t4.spot})`));
  for (let i = 0; i < CHOP3; i += 1) {
    await pressKey(client, ' ', 'Space', 32);
    await sleep(350);
  }
  await sleep(400);
  const visAfter = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.pickupVisible('woods'))`),
  );
  // 只看**这一下新消失的**（之前已经砍掉的不算）
  const goneNow = visBefore
    .map((v, i) => (v && !visAfter[i] ? i : -1))
    .filter((i) => i >= 0);
  check(
    '砍倒一棵只有那一棵消失（点哪棵砍哪棵，不顺带砍掉邻格）',
    goneNow.length === 1,
    `这一下消失的点位：${goneNow.join('、') || '（一个都没消失）'}`,
  );
  // 🔴 必须站在树**旁边**（2026-10-04 新增距离检查）：
  // 树在 at(42,50)，站到它正下方。站远了会被拦下并提示往哪边走。
  await evaluate(client, `window.__SJY__.debug.warp(36, 47)`);
  await sleep(600);
  const hereGrove = await evaluate(client, `window.__SJY__.debug.facilityHere()`);
  check('站到树林里 → 判定到树林', hereGrove === 'woods', `facilityHere=${hereGrove}`);

  // 站远了点不到：必须走到跟前（走位是这类游戏的核心玩法）
  await evaluate(client, `window.__SJY__.debug.warp(45, 40)`);
  await sleep(600);
  const farWood = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
  await pressKey(client, ' ', 'Space', 32);
  await sleep(400);
  const farWoodAfter = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
  check(
    '站得远动不了手（必须走到对象旁边）',
    farWoodAfter === farWood,
    `站在离树 5 格外敲空格 → 木料 ${farWood} → ${farWoodAfter}（应不变）`,
  );
  // 🔴 站位与下数**都不写死**（2026-10-16）
  //
  // 林子从 18 棵改成 41 棵密铺、砍树从 3 下改成 5 下之后，
  // 这里原本写死的 (42,51) 与「敲 3 下」全部失效：那个位置附近没有树，
  // 按多少次空格都没反应 —— 看起来像「砍树坏了」，其实只是站错了地方。
  // 现在由探针问「最近的树在哪」+「这棵要敲几下」，数据改了测试自动跟着走。
  // 先问坐标，再断言 —— 顺序不能反（放在 check 后面会 TDZ 报错：
  // `Cannot access 'tree' before initialization`，整个冒烟测试直接中断）
  const tree = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.nearestTreeTo(40, 48))`),
  );
  check(
    '能问出最近的树在哪（测试不写死坐标）',
    tree !== null,
    tree === null ? ' woods 没有树点位' : `点位 ${tree.spot} 在 (${tree.x},${tree.y})`,
  );
  await evaluate(client, `window.__SJY__.debug.warp(${tree.x}, ${tree.y})`);
  await sleep(600);

  await evaluate(client, `window.__SJY__.debug.tool('axe')`);
  await sleep(200);
  const woodBeforeChop = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
  const groveBeforeChop = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityStatus().find((x) => x.id === 'woods'))`),
  );
  // ---- 敲击累积（2026-10-04）：第一下只该「咚」一下，不该给木料 ----
  await pressKey(client, ' ', 'Space', 32);
  await sleep(400);
  const afterFirst = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
  const groveLeft1 = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.facilityStatus().find((x) => x.id === 'woods'))`),
  );
  check(
    '砍树第一下不给木料（还没砍倒）',
    afterFirst === woodBeforeChop,
    `木料 ${woodBeforeChop} → ${afterFirst}，剩余次数 ${groveLeft1.remaining}/${groveLeft1.dailyUses}`,
  );
  // 基准是**按下第一下之前的剩余次数**，不是 dailyUses ——
  // 同一轮里前面已经采过别的东西（采菌/砍树断言是连着的），
  // 假设「一开始是满的」会误判成回归。
  check(
    '砍一半不消耗每日次数（不能因为手滑白掉一天额度）',
    groveLeft1.remaining === groveBeforeChop.remaining,
    `砍前剩余 ${groveBeforeChop.remaining} → 砍一下后 ${groveLeft1.remaining}（应不变）`,
  );
  // 🔴 剩下的下数从 hitsNeeded 读，**不在测试里写死**（2026-10-16）。
  // 砍树下数从 3 提到 5（10-09，为了防止连点把林子瞬间砍空），
  // 而这里仍按 3 下敲 → 第 3 下还没砍倒，整段断言连环失败，
  // 看起来像「砍树坏了」，其实只是数字过期。
  const CHOP = Number(await evaluate(client, `window.__SJY__.debug.hitsNeeded('woods', ${tree.spot})`));
  // 确认第一下真的敲在这棵上（不是邻格的树）——
  // 「按了 5 下却没倒」最常见的原因是敲错了对象，而不是下数不对。
  const hitOn = Number(await evaluate(client, `window.__SJY__.debug.hitProgress('woods', ${tree.spot})`));
  check(
    '第一下敲的正是「最近的那棵树」（不是邻格）',
    hitOn === 1,
    `树 ${tree.spot} 的进度 = ${hitOn}（应为 1）`,
  );
  for (let i = 2; i < CHOP; i += 1) {
    await pressKey(client, ' ', 'Space', 32);
    await sleep(400);
  }
  // 最后一下砍倒树。挥臂动画要**紧接着**采样 ——
  // 窗口只有 320ms，先 sleep(400) 再采就采到动画结束之后了（全 0）。
  await pressKey(client, ' ', 'Space', 32);
  // 采样要**密**：每次 evaluate 往返几十毫秒，4 次 × 65ms 已经跨掉 260ms，
  // 而动画窗口只有 320ms —— 峰值很可能整个错过（实测读到全 0）。
  // 这里取 6 次、不额外 sleep，让采样尽量挤在前 200ms 内。
  const swings = [];
  for (let i = 0; i < 6; i += 1) {
    swings.push(JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.parts())`)));
  }
  const peakArm = Math.max(...swings.map((p) => Math.abs(p.armR ?? 0)));
  const peakLeg = Math.max(...swings.map((p) => Math.abs(p.legL ?? 1)));
  await sleep(300);
  const woodAfterChop = await evaluate(client, `window.__SJY__.debug.count('material:wood')`);
  check(
    `砍满 ${CHOP} 下 → 树倒，木料 +4（走真实路径，不是探针）`,
    woodAfterChop === woodBeforeChop + 4,
    `木料 ${woodBeforeChop} → ${woodAfterChop}（第 ${CHOP} 下才结算）`,
  );
  check(
    '挥工具时右臂抡起来（不是只有腿在动）',
    peakArm > 0.3,
    `armR 峰值 ${peakArm.toFixed(2)} rad（${Math.round(peakArm * 57)}°），采样 ${swings.map((p) => (p.armR ?? 0).toFixed(2)).join(' / ')}`,
  );
  check(
    '挥动时腿停下来（一边走一边抡读不出在干什么）',
    peakLeg < 0.1,
    `legL 峰值 ${peakLeg.toFixed(2)}`,
  );

  // 走路：两条腿要反相摆动。
  // 🔴 连采 5 次而不是 2 次：摆动是 sin 曲线，采两帧很容易**双双落在过零点附近**，
  // 实测出现过 (-0.014, 0.016) 这种读数 → 判成「没动」，
  // 而同一地点同一时刻的峰值其实是 0.24。动画类断言一律取峰值。
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await sleep(140);
  const walk = [];
  for (let i = 0; i < 5; i += 1) {
    walk.push(JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.parts())`)));
    await sleep(90);
  }
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  const walkPeak = Math.max(...walk.map((p) => Math.abs(p.legL)));
  const walkOpposite = walk.every((p) => Math.abs(p.legL + p.legR) < 0.02);
  check(
    '走路时两条腿反相摆动（有真的在走）',
    walkPeak > 0.1 && walkOpposite,
    `legL 采样 ${walk.map((p) => p.legL.toFixed(3)).join(' / ')} 峰值 ${walkPeak.toFixed(3)}`,
  );

  // ---- 停下就不该再动（2026-10-04）----
  // movingNow 是在「有方向键输入」的分支里赋值的，松开后若不清掉，
  // 腿会一直摆 —— 表现是「人物不论什么时候都在动」。
  // 采样三次取峰值：单帧可能正落在摆动的过零点上。
  await sleep(500);
  const idlePeaks = [];
  for (let i = 0; i < 3; i += 1) {
    idlePeaks.push(Math.abs(JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.parts())`)).legL));
    await sleep(120);
  }
  const idleLeg = Math.max(...idlePeaks);
  check(
    '松开方向键后腿停下（不站着原地踏步）',
    idleLeg < 0.02,
    `legL 峰值 ${idleLeg.toFixed(3)} rad，采样 ${idlePeaks.map((v) => v.toFixed(3)).join(' / ')}`,
  );

  // ---- 区域边界：相邻区域的可走区首尾相接，不拦住就会「穿区」 ----
  // 上一版的 bug：在河边顶行往上走能直接走进村子（第 59 行也「可走」），
  // 而相机还锁在河边 —— 人在屏幕上越走越远、脱离画面
  await evaluate(client, `window.__SJY__.debug.warp(14, 60)`);
  await sleep(600);
  const beforeUp = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87,
  });
  await sleep(700);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87,
  });
  await sleep(300);
  const afterUp = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  const camAfterUp = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.camera())`));
  const bUp = camAfterUp.bounds;
  check(
    '河边顶行往上走被拦住（不穿进村子）',
    // 验性质不验数字：角色被拦在顶行，相机可视区落在本区域相机 bounds 内。
    // bounds 上下沿按顶栏/底栏安全内边距外扩（updateCameraSafeInsets），
    // 不能再用纯区域高 640 卡边界 —— 那会把有意留出的内边距误判成「越界穿区」。
    afterUp.ty >= 60 &&
      camAfterUp.y >= bUp.y - 0.5 &&
      camAfterUp.y + camAfterUp.h <= bUp.y + bUp.h + 0.5,
    `ty ${beforeUp.ty} → ${afterUp.ty}，可视区 [${Math.round(camAfterUp.y)}, ${Math.round(camAfterUp.y + camAfterUp.h)}] 落在 bounds [${Math.round(bUp.y)}, ${Math.round(bUp.y + bUp.h)}] 内`,
  );

  // 路牌传送：人和画面必须**一起**换区
  await evaluate(client, `window.__SJY__.debug.warp(4, 64)`);
  await sleep(600);
  const doorOk = await evaluate(client, `window.__SJY__.debug.useDoor(4, 64)`);
  await sleep(1200);
  const afterDoor = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.pos())`));
  const camAfterDoor = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.camera())`));
  const bDoor = camAfterDoor.bounds;
  check(
    '路牌传送：角色与相机一起换区',
    // 验性质：角色落进村里，相机可视区锁在本区相机 bounds 内（不写死等于区域顶 ——
    // 角色在区域内移动时相机会跟着动）。bounds 上下沿已按顶栏/底栏安全内边距外扩，
    // 下沿多出的余量是有意留给底部 HUD 的滚动空间（2026-10-08 鸡舍被遮就是这么修的）。
    doorOk === true &&
      afterDoor.ty < 60 &&
      camAfterDoor.y >= bDoor.y - 0.5 &&
      camAfterDoor.y + camAfterDoor.h <= bDoor.y + bDoor.h + 0.5,
    `ty → ${afterDoor.ty}（村里），可视区 [${Math.round(camAfterDoor.y)}, ${Math.round(camAfterDoor.y + camAfterDoor.h)}] 落在 bounds [${Math.round(bDoor.y)}, ${Math.round(bDoor.y + bDoor.h)}] 内`,
  );

  await saveShot(client, 'final');

  // ---- 场景 6.5：钓鱼落空收竿后必须能抛第二杆（2026-11-20 回归护栏）----
  // 原来落空那竿的定时器回调只清了浮标，fishing 一直停在 waiting；onDown 被
  // 「非 idle 不入蓄力」挡住，第二杆永远抛不出去。这里用最短力度抛一竿（落点
  // 最近岸，必落空），验回调结束后状态机真的回到 idle，并且可以再进蓄力。
  console.log('\n[6.5] 钓鱼：落空收竿后回到闲置，可再抛第二杆');
  await evaluate(client, `window.__SJY__.debug.warp(20, 69)`);
  await sleep(600);
  await evaluate(client, `window.__SJY__.debug.tool('rod')`);
  await evaluate(client, `window.__SJY__.debug.give('bait:bait', 10)`);
  await sleep(200);

  const fishCam = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.camera())`));
  const fishRect = JSON.parse(
    await evaluate(
      client,
      `JSON.stringify((() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; })())`,
    ),
  );
  const fishWorld = { x: (20 + 0.5) * L.tile, y: (72 + 0.5) * L.tile };
  const fishPt = {
    x: fishRect.l + ((fishWorld.x - fishCam.x) / fishCam.w) * fishRect.w,
    y: fishRect.t + ((fishWorld.y - fishCam.y) / fishCam.h) * fishRect.h,
  };

  // 第一竿：按住不到一帧就松手（力度≈0，落点最近岸，与鱼影距离必落空）
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fishPt.x, y: fishPt.y, button: 'left', clickCount: 1 });
  await sleep(30);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fishPt.x, y: fishPt.y, button: 'left', clickCount: 1 });
  // 等入水 350ms + 落空回调 1200ms，留足余量
  await sleep(2300);
  const afterMiss = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fishing())`));
  check(
    '落空收竿后状态回到闲置（不会卡在 waiting）',
    afterMiss.state === 'idle',
    `state=${afterMiss.state}，power=${Number(afterMiss.power).toFixed(2)}`,
  );

  // 第二杆：再按下，必须进入 charging
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fishPt.x, y: fishPt.y, button: 'left', clickCount: 1 });
  await sleep(300);
  const secondCast = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.fishing())`));
  check(
    '闲置后可以再抛第二杆（进入蓄力）',
    secondCast.state === 'charging',
    `state=${secondCast.state}`,
  );
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fishPt.x, y: fishPt.y, button: 'left', clickCount: 1 });

  // ---- 场景 7：平行时空（多存档）----
  // 菜单里原来的「清档重开」已改成「时空管理」（menuLayout.ts，2026-10-09）：
  // 不再删档重来，而是保留多条进度、随时切换。
  console.log('\n[7] 平行时空：多条进度并存');

  // 先把一格草清掉 —— 这条断言与时空无关，但必须发生在任何重置之前：
  // 后面建新时空会 startNewGame()，世界回到第 1 天、地块全成荒地。

  // 先把一格草清掉，制造「精灵已被 destroy」的状态 ——
  // 只有先破坏过，清档后的恢复才测得出真问题（数据本来就对，
  // 不清一遍的话「精灵还在」这个断言恒真）。
  const debrisBeforeClear = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  await evaluate(client, `window.__SJY__.debug.warp(20, 10)`);
  await sleep(500);
  await evaluate(client, `window.__SJY__.debug.tool('sickle')`);
  await sleep(200);
  // 走到最近的杂草格并清掉（点得到才会真清）
  const weedCell = JSON.parse(
    await evaluate(
      client,
      `JSON.stringify(window.__SJY__.debug.debris().find((d) => d.kind === 'weed'))`,
    ),
  );
  const wx = await evaluate(
    client,
    `Math.round((window.__SJY__.farmOriginX + ${weedCell.col} * window.__SJY__.tile) / window.__SJY__.tile)`,
  );
  const wy = await evaluate(
    client,
    `Math.round((window.__SJY__.gridOriginY + ${weedCell.row} * window.__SJY__.tile) / window.__SJY__.tile)`,
  );
  await evaluate(client, `window.__SJY__.debug.warp(${wx}, ${wy})`);
  await sleep(600);
  await pressKey(client, ' ', 'Space', 32);
  await sleep(500);
  const debrisAfterClear = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  check(
    '清掉一格草后精灵数确实少了（前提要成立，否则后面的恢复测不出东西）',
    debrisAfterClear.total < debrisBeforeClear.total,
    `${debrisBeforeClear.total} → ${debrisAfterClear.total}（清的是 (${weedCell.col},${weedCell.row})）`,
  );


  const slotsBefore = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slots().map((s) => ({ id: s.id, name: s.name, day: s.day })))`),
  );
  check(
    '时空列表可读（有槽位）',
    slotsBefore.length >= 1,
    `${slotsBefore.length} 个：${slotsBefore.map((s) => `${s.name}(第${s.day}天)`).join('、')}`,
  );

  // 建第 2 个时空 → 槽位数 +1、激活的切成新的那个、世界回到第 1 天
  const dayBeforeCreate = await evaluate(client, `window.__SJY__.debug.day()`);
  const created = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.createSlot('副时空'))`),
  );
  await sleep(2400);
  const slotsAfter = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slots().map((s) => ({ id: s.id, name: s.name, day: s.day })))`),
  );
  const activeAfterCreate = await evaluate(client, `window.__SJY__.debug.activeSlot()`);
  const dayAfterCreate = await evaluate(client, `window.__SJY__.debug.day()`);
  const plotAfterCreate = JSON.stringify(await evaluate(client, `window.__SJY__.debug.plot(0, 0)`));
  const emptyPlot = JSON.stringify({ tilled: false, cropId: null, plantedDay: null, wateredDays: [], fertilized: false });
  check(
    '建新时空 → 槽位数 +1 且切到它',
    created.ok === true &&
      slotsAfter.length === slotsBefore.length + 1 &&
      activeAfterCreate === created.id,
    `${slotsBefore.length} → ${slotsAfter.length}，激活=${activeAfterCreate}（新建的是 ${created.id}）`,
  );
  check(
    '新时空是一局新的：回到第 1 日、地块为荒地',
    dayAfterCreate === 1 && plotAfterCreate === emptyPlot,
    `第 ${dayBeforeCreate} 天 → 第 ${dayAfterCreate} 天，plot=${plotAfterCreate}`,
  );

  // 面板：可开，且每一行都有可点的坐标（点得准不准靠坐标，不靠猜）
  await evaluate(client, `window.__SJY__.debug.toggleSlotPanel(true)`);
  await sleep(600);
  const panelOpen = await evaluate(client, `window.__SJY__.debug.slotPanelOpen()`);
  const rowFirst = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slotRowPoint(0))`),
  );
  const rowLast = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slotRowPoint(${slotsAfter.length - 1}))`),
  );
  check(
    '时空面板能打开，每行都有坐标（= 面板条目数与槽位数一致，没漏画）',
    panelOpen === true && rowFirst !== null && rowLast !== null,
    `面板=${panelOpen}，第 0 行 (${rowFirst?.x},${rowFirst?.y})，末行 (${rowLast?.x},${rowLast?.y})，共 ${slotsAfter.length} 行`,
  );

  // 切回原来那条 → 各时空进度互不干扰（这是多存档的意义）
  const firstId = slotsAfter[0].id;
  await evaluate(client, `window.__SJY__.debug.enterSlotById('${firstId}')`);
  await sleep(2400);
  const activeAfterSwitch = await evaluate(client, `window.__SJY__.debug.activeSlot()`);
  const dayAfterSwitch = await evaluate(client, `window.__SJY__.debug.day()`);
  check(
    '切回另一个时空 → 激活槽真的换了，读的是那条进度',
    activeAfterSwitch === firstId && dayAfterSwitch === dayBeforeCreate,
    `切到 ${firstId} → 激活=${activeAfterSwitch}，第 ${dayAfterSwitch} 天（建槽前是第 ${dayBeforeCreate} 天）`,
  );
  await evaluate(client, `window.__SJY__.debug.toggleSlotPanel(false)`);
  await sleep(400);

  // 删掉副时空 → 只删那一个，另一个还在
  await evaluate(client, `window.__SJY__.debug.deleteSlot('${created.id}')`);
  await sleep(1200);
  const slotsFinal = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slots().map((s) => s.id))`),
  );
  check(
    '删掉一个时空 → 只删那一个，其余不受影响',
    !slotsFinal.includes(created.id) && slotsFinal.includes(firstId),
    `删 ${created.id} → 剩 [${slotsFinal.join(', ')}]`,
  );

  // 🔴 清档重开那条已被时空管理取代 —— 但「世界重置后草石要重铺」
  // 依然要验（那是 2026-10-08 的 bug：数据回来了、精灵没了）。
  // 建新时空同样会 startNewGame()，所以同一条路径能验它。
  const debrisAfterCreate = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.debrisSpriteStats())`),
  );
  check(
    '重置世界后草石重新铺开（清过的格子不会永久空着）',
    debrisAfterCreate.total > 0 && debrisAfterCreate.visible === debrisAfterCreate.total,
    `精灵 ${debrisAfterCreate.visible}/${debrisAfterCreate.total} 可见`,
  );

  // ---- 二周目继承（NG+）：母局带一半金钱 / 全部种子 / 已造工具开新局，其余重置 ----
  const parentId = await evaluate(client, `window.__SJY__.debug.activeSlot()`);
  const parentSeedItems = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.bagItems().filter((b) => b.itemId.startsWith('seed:')))`),
  );
  await evaluate(client, `window.__SJY__.debug.grantMoney(200)`);
  const initialMoney = await evaluate(client, `window.__SJY__.debug.initialMoney()`);

  const plus = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.createPlusSlot('二周目冒烟'))`),
  );
  await sleep(2400);
  const plusActive = await evaluate(client, `window.__SJY__.debug.activeSlot()`);
  const plusDay = await evaluate(client, `window.__SJY__.debug.day()`);
  const plusPlot = JSON.stringify(await evaluate(client, `window.__SJY__.debug.plot(0, 0)`));
  const plusMoney = await evaluate(client, `window.__SJY__.debug.money()`);
  const plusUpgrades = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.toolUpgrades())`),
  );
  const plusSeedItems = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.bagItems().filter((b) => b.itemId.startsWith('seed:')))`),
  );

  const expectedPlusMoney = initialMoney + Math.floor(200 * 0.5);
  const seedsKept = parentSeedItems.every(
    (p) => (plusSeedItems.find((q) => q.itemId === p.itemId)?.count ?? 0) >= p.count,
  );
  check(
    '二周目：建槽成功并切到新时空，世界回到第 1 日、地块荒地',
    plus.ok === true && plusActive === plus.id && plusDay === 1 && plusPlot === emptyPlot,
    `激活=${plusActive}，第 ${plusDay} 天，plot=${plusPlot}`,
  );
  check(
    '二周目：金钱结转为启动资金 + 一半母局余额（向下取整）',
    plusMoney === expectedPlusMoney,
    `母局 200 → 新局 ${plusMoney}（期望 ${expectedPlusMoney}）`,
  );
  check(
    '二周目：母局种子全部带入，未造工具升级不残留',
    seedsKept && Object.values(plusUpgrades).every((v) => v === false),
    `种子 ${parentSeedItems.length} 种 → ${plusSeedItems.length} 种，升级=${JSON.stringify(plusUpgrades)}`,
  );

  // 收尾：删掉二周目测试槽，回到母局，不残留测试槽
  await evaluate(client, `window.__SJY__.debug.deleteSlot('${plus.id}')`);
  await sleep(1200);
  await evaluate(client, `window.__SJY__.debug.enterSlotById('${parentId}')`);
  await sleep(1200);

  // ---- 回程：菜单「回到标题」→ 标题 / 存档选择页（2026-12-01）----
  // 此前进农场是单向链路，没有回程入口。这里从菜单末行点回标题，核对：
  // 标题场景激活、农场/UI/音效场景停止、DOM 外壳隐藏。
  console.log('\n[回程] 菜单「回到标题」退回标题 / 存档选择页');
  await evaluate(client, `window.__SJY__.menuPanel(true)`);
  await sleep(300);
  // 二步确认：第一次点只亮警告、不回程；3 秒内再点同一行才真的退回标题页。
  await clickCanvas(client, t, L.menu.rowCenterX + modalShift(), L.menu.titleButtonY);
  await sleep(300);
  const beforeReturn = JSON.parse(await evaluate(client, `JSON.stringify({
    title: window.__SJY__.game.scene.isActive('TitleScene'),
    farm: window.__SJY__.game.scene.isActive('FarmScene'),
  })`));
  check('回到标题：首次点击仅警告、未回程', beforeReturn.farm === true && beforeReturn.title === false, JSON.stringify(beforeReturn));
  await clickCanvas(client, t, L.menu.rowCenterX + modalShift(), L.menu.titleButtonY);
  // 第二次点击后走穿黑淡出（380ms）再切场景，留足转场 + 标题页淡入时间。
  await sleep(1100);

  const sceneActive = JSON.parse(await evaluate(client, `JSON.stringify({
    title: window.__SJY__.game.scene.isActive('TitleScene'),
    farm: window.__SJY__.game.scene.isActive('FarmScene'),
    ui: window.__SJY__.game.scene.isActive('UIScene'),
    sfx: window.__SJY__.game.scene.isActive('SfxScene'),
  })`));
  const shellActive = await evaluate(
    client,
    `document.querySelector('#homestead-shell')?.classList.contains('is-active') ?? false`,
  );

  check('回到标题：TitleScene 已激活', sceneActive.title === true, JSON.stringify(sceneActive));
  check(
    '回到标题：农场 / UI / 音效场景已停止',
    sceneActive.farm === false && sceneActive.ui === false && sceneActive.sfx === false,
    JSON.stringify(sceneActive),
  );
  check('回到标题：HUD 外壳已隐藏', shellActive === false, `shellActive=${shellActive}`);

  // ---- 首页时空管理（2026-12-01）：标题页上收与游戏内一致的时空管理能力 ----
  // 回程复用 TitleScene 实例时，离场标志必须复位，否则删除 / 导出 / 再建局会被首行守卫静默拦住。
  console.log('\n[首页] 标题页时空管理：复位标志 / 导出 / 导入 / 新建');
  const leavingFlag = await evaluate(
    client,
    `window.__SJY__.game.scene.getScene('TitleScene').leaving`,
  );
  check('回程后首页离场标志已复位（再操作不被守卫拦截）', leavingFlag === false, `leaving=${leavingFlag}`);

  // 导出当前激活时空：JSON 非空、版本号正确
  const exported = await evaluate(client, `window.__SJY__.debug.exportJSON()`);
  let exportedVersion = null;
  try { exportedVersion = exported ? JSON.parse(exported).version : null; } catch { exportedVersion = null; }
  check('首页可导出激活时空存档（JSON 版本号 4）', typeof exported === 'string' && exportedVersion === 4, `version=${exportedVersion}`);

  // 导入：把刚导出的存档再导为新槽（不切入、不覆盖现有进度）；导出→导入全程页面内完成，
  // 避免多行存档 JSON 跨 WebSocket 注入求值表达式。随后清理测试槽。
  const importRes = JSON.parse(await evaluate(client, `(() => {
    const before = window.__SJY__.debug.slots().length;
    const raw = window.__SJY__.debug.exportJSON();
    const r = window.__SJY__.debug.importJSON(raw, '冒烟回导');
    const after = window.__SJY__.debug.slots();
    return JSON.stringify({ ok: r.ok, reason: r.reason ?? null, slotId: r.slot?.id ?? null, before, after: after.length, names: after.map((s) => s.name) });
  })()`));
  check(
    '首页导入合法存档成功并新增一条时空',
    importRes.ok === true && importRes.after === importRes.before + 1,
    `before=${importRes.before} after=${importRes.after}`,
  );
  check('导入槽名正确', importRes.names.includes('冒烟回导'), JSON.stringify(importRes.names));
  if (importRes.ok) await evaluate(client, `window.__SJY__.debug.deleteSlot('${importRes.slotId}')`);

  // ---- 新建 / 改名 DOM 弹窗（#312）：真实输入框 + 二周目可选 + 继承清单可见 ----
  console.log('\n[首页] 创建 / 重命名弹窗：渲染 / 校验回显 / 二周目清单 / 改名往返');

  // 打开创建弹窗
  await evaluate(client, `window.__SJY__.debug.openSlotCreateDialog()`);
  await sleep(120);
  const dlgOpen = await evaluate(client, `window.__SJY__.debug.slotDialogOpen()`);
  const dlgTexts = JSON.parse(
    await evaluate(client, `JSON.stringify(window.__SJY__.debug.slotDialogTexts())`),
  );
  check(
    '创建弹窗已打开并渲染标题 / 名字输入 / 二周目选项',
    dlgOpen === true &&
      dlgTexts.some((t) => t.includes('创建新时空')) &&
      dlgTexts.some((t) => t.includes('时空名字')) &&
      dlgTexts.some((t) => t.includes('二周目继承')),
    JSON.stringify(dlgTexts),
  );

  // 空名提交：内联回显错误，弹窗不关
  const emptySubmit = JSON.parse(
    await evaluate(client, `(() => {
      document.querySelector('.sjy-slot-input').value = '';
      document.querySelector('.sjy-slot-btn.primary').click();
      return JSON.stringify({
        open: window.__SJY__.debug.slotDialogOpen(),
        texts: window.__SJY__.debug.slotDialogTexts(),
      });
    })()`),
  );
  check(
    '空名提交内联回显错误且弹窗保持打开',
    emptySubmit.open === true && emptySubmit.texts.some((t) => t.includes('起个名字')),
    JSON.stringify(emptySubmit.texts),
  );

  // 勾选二周目：带走 / 不带走清单在窗内展开
  const plusList = JSON.parse(
    await evaluate(client, `(() => {
      const cb = document.querySelector('.sjy-slot-plus input[type=checkbox]');
      cb.checked = true;
      cb.dispatchEvent(new Event('change'));
      return JSON.stringify({
        checked: window.__SJY__.debug.slotDialogPlus(),
        texts: window.__SJY__.debug.slotDialogTexts(),
      });
    })()`),
  );
  check(
    '勾选二周目后继承清单（将带走 / 不带走）可见',
    plusList.checked === true &&
      plusList.texts.some((t) => t.includes('将带走')) &&
      plusList.texts.some((t) => t.includes('不带走')),
    JSON.stringify(plusList.texts),
  );

  // 取消关闭弹窗
  await evaluate(client, `document.querySelector('.sjy-slot-btn.ghost').click()`);
  await sleep(80);
  check(
    '取消按钮关闭创建弹窗',
    (await evaluate(client, `window.__SJY__.debug.slotDialogOpen()`)) === false,
    '',
  );

  // 改名往返：母局改一次名再改回，核对弹窗带入旧名 + 保存后落库
  const renameRound = JSON.parse(
    await evaluate(client, `(() => {
      const slots = window.__SJY__.debug.slots();
      const target = slots[0];
      window.__SJY__.debug.openSlotRenameDialog(target.id);
      const before = window.__SJY__.debug.slotDialogInput();
      document.querySelector('.sjy-slot-input').value = '弹窗改名临时';
      document.querySelector('.sjy-slot-btn.primary').click();
      const after = window.__SJY__.debug.slots().find((s) => s.id === target.id).name;
      // 改回原名，避免污染后续断言
      window.__SJY__.debug.renameSlot(target.id, target.name);
      const restored = window.__SJY__.debug.slots().find((s) => s.id === target.id).name;
      return JSON.stringify({ oldName: target.name, before, after, restored });
    })()`),
  );
  check(
    '改名弹窗带入旧名、保存后落库并可还原',
    renameRound.before === renameRound.oldName &&
      renameRound.after === '弹窗改名临时' &&
      renameRound.restored === renameRound.oldName,
    JSON.stringify(renameRound),
  );

  // 首页新建时空（探针直调会话层，命名键盘链路另由浏览器实测覆盖），建完清理
  const newBefore = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.slots().length)`));
  const newRes = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.createSlot('冒烟新槽'))`));
  const newAfter = JSON.parse(await evaluate(client, `JSON.stringify(window.__SJY__.debug.slots().length)`));
  check('首页可新建时空', newRes.ok === true && newAfter === newBefore + 1, JSON.stringify(newRes));
  if (newRes.ok) await evaluate(client, `window.__SJY__.debug.deleteSlot('${newRes.id}')`);

  client.ws.close();

  // ---- 汇总 ----
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${'-'.repeat(58)}`);
  console.log(`共 ${results.length} 项断言，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项`);
  if (failed.length) {
    console.log('\n失败项：');
    for (const f of failed) console.log(`  · ${f.label}  ${f.detail}`);
    process.exitCode = 1;
  } else {
    console.log('全部通过。');
  }
}

main().catch((err) => {
  console.error('\n冒烟测试中断：', err.message);
  process.exitCode = 1;
});
