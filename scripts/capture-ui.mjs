/**
 * 《山间小院》界面截图回归工具（#99）
 *
 * 通过 CDP 驱动真实 Chromium，把几个关键界面状态各截一张 PNG 落盘，供人工
 * 对照或后续做像素基线回归。与 `smoke.mjs` 的区别：冒烟跑**断言**（状态/指纹
 * 必须通过），本脚本只**落图**不判对错——界面改版后先跑它，肉眼或图像比对
 * 一眼看出哪块布局歪了。
 *
 * 依赖：Node 18+（内置 fetch / WebSocket / fs / os），无需任何 npm 包。
 *
 * 用法：
 *   1. 先启动开发或预览服务：   npm run dev   或   npm run preview
 *   2. 以调试端口启动浏览器：
 *      msedge --headless=new --disable-gpu --remote-debugging-port=9222 \
 *             --user-data-dir=<临时目录> http://localhost:5173/
 *   3. 运行：                    npm run capture:ui（旧名 npm run capture 仍兼容）
 *      可选参数：页面地址 / 调试端口 / 输出目录
 *      node scripts/capture-ui.mjs [url] [port] [outDir]
 *
 * 截图默认写到系统临时目录 `sjy-capture/`，可用环境变量 `SJY_CAPTURE_DIR` 覆盖。
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL_OF_GAME = process.argv[2] ?? 'http://localhost:5173/';
const DEBUG_PORT = Number(process.argv[3] ?? 9222);
const DEBUG = `http://127.0.0.1:${DEBUG_PORT}`;
const SHOT_DIR = process.env.SJY_CAPTURE_DIR ?? join(tmpdir(), 'sjy-capture');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// 极简 CDP 客户端（与 smoke.mjs 同一套，刻意不复用其内部函数，避免截图工具
// 与断言脚本耦合在一起）
// ---------------------------------------------------------------------------

let seq = 0;

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve: ok, reject: bad } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) bad(new Error(JSON.stringify(msg.error)));
        else ok(msg.result);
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
      resolve({ ws, send });
    });
  });
}

async function evaluate(client, expression) {
  const res = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    throw new Error(
      '页面内求值异常：' + (res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails)),
    );
  }
  return res.result.value;
}

/** 带「跳过开屏 + 唯一防缓存参数」的游戏 URL（绕开 BFCache，见 smoke.mjs 同名函数） */
function gameUrl(base, salt) {
  const u = new URL(base);
  u.searchParams.set('skipSplash', '1');
  u.searchParams.set('_', String(salt));
  return u.toString();
}

const READY_EXPR = `(() => {
  const s = window.__SJY__;
  if (!s || !s.game) return { hasGame: false, farmActive: false, uiActive: false, scenes: [] };
  return {
    hasGame: true,
    farmActive: s.game.scene.isActive('FarmScene'),
    uiActive: s.game.scene.isActive('UIScene'),
    scenes: s.game.scene.getScenes(true).map((x) => x.scene.key),
  };
})()`;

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

async function saveShot(client, name) {
  const res = await client.send('Page.captureScreenshot', { format: 'png' });
  const path = join(SHOT_DIR, `${name}.png`);
  writeFileSync(path, Buffer.from(res.data, 'base64'));
  return path;
}

/**
 * 截图序列。每一项：文件名 + 打开动作（evaluate 表达式）。
 * 进入下一项前先把所有面板收掉，避免上一层面板压进下一张图。
 */
const SHOTS = [
  { name: '01-hud', setup: '0' },
  { name: '02-menu', setup: '__SJY__.menuPanel(true)' },
  { name: '03-craft', setup: '__SJY__.debug.openPanel("craft")' },
  { name: '04-fish', setup: '__SJY__.debug.openPanel("fish")' },
  { name: '05-volume', setup: '__SJY__.debug.openPanel("volume")' },
  { name: '06-shop', setup: '__SJY__.debug.shopToggle(true)' },
  { name: '07-slots', setup: '__SJY__.debug.toggleSlotPanel(true)' },
  // 农田屏：摆几株成熟小麦/玉米，供目视核对大田贴图、田垄、稻草人与干草垛陈设
  {
    name: '08-field',
    setup: `(() => {
      __SJY__.debug.warp(18, 142);
      __SJY__.debug.fieldMature(2, 1, 'C15');
      __SJY__.debug.fieldMature(3, 1, 'C15');
      __SJY__.debug.fieldMature(2, 2, 'C04');
      __SJY__.debug.fieldRefresh();
      return 1;
    })()`,
  },
];

async function closeAllPanels(client) {
  // 逐个关：菜单/说明/制造/图鉴/音量/商店/时空，关不掉的（未开）方法内部有判空
  await evaluate(client, `(() => {
    const u = __SJY__.game.scene.getScene('UIScene');
    __SJY__.menuPanel(false);
    u.toggleCraftPanel(false);
    u.toggleFishPanel(false);
    u.toggleVolumePanel(false);
    u.toggleHelpPanel(false);
    __SJY__.debug.shopToggle(false);
    __SJY__.debug.toggleSlotPanel(false);
    return 1;
  })()`);
  await sleep(180);
}

async function main() {
  console.log('\n《山间小院》界面截图回归');
  console.log(`目标页面：${URL_OF_GAME}　输出目录：${SHOT_DIR}\n`);
  mkdirSync(SHOT_DIR, { recursive: true });

  const targets = await (await fetch(`${DEBUG}/json`)).json();
  const wanted = URL_OF_GAME.replace(/\/$/, '');
  const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  const page =
    pages.find((t) => t.url.replace(/\/$/, '') === wanted) ??
    pages.find((t) => t.url.startsWith(wanted)) ??
    pages.find((t) => !t.url.startsWith('edge://') && !t.url.startsWith('chrome://'));
  if (!page) throw new Error(`未找到游戏页面标签。当前标签：\n  ${pages.map((t) => t.url).join('\n  ') || '（无）'}`);

  const client = await connect(page.webSocketDebuggerUrl);
  await client.send('Runtime.enable');
  await client.send('Page.enable');

  // 清档保证从确定状态开始；强制全新文档绕开 BFCache（见 smoke.mjs）
  await evaluate(
    client,
    `(()=>{['sjy.save.v1','sjy.slots.v1','sjy.activeSlot.v1','sjy.slotSeq.v1'].forEach(k=>localStorage.removeItem(k));return 1})()`,
  );
  await client.send('Page.navigate', { url: gameUrl(URL_OF_GAME, Date.now()) });
  await waitForGameReady(client);
  await sleep(400);

  for (const shot of SHOTS) {
    await closeAllPanels(client);
    if (shot.setup !== '0') await evaluate(client, shot.setup);
    await sleep(280);
    const path = await saveShot(client, shot.name);
    console.log(`  ✓ ${shot.name}.png`);
  }

  await closeAllPanels(client);
  console.log(`\n截图已落盘：${SHOT_DIR}`);
  client.ws.close();
}

main().catch((err) => {
  console.error('✗ 截图失败：', err.message ?? err);
  process.exit(1);
});
