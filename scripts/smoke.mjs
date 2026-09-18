/**
 * 《山间小院》端到端冒烟测试
 *
 * 通过 CDP 驱动真实 Chromium：点击画布地块、按键推进日历，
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
 *   1. 先启动预览服务：            npm run preview
 *   2. 以调试端口启动浏览器：
 *      msedge --headless=new --disable-gpu --remote-debugging-port=9222 \
 *             --user-data-dir=<临时目录> http://localhost:4173/
 *   3. 运行：                      npm run test:e2e
 */

import { inflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const URL_OF_GAME = process.argv[2] ?? 'http://localhost:4173/';
const DEBUG_PORT = Number(process.argv[3] ?? 9222);
const DEBUG = `http://127.0.0.1:${DEBUG_PORT}`;
// 过程截图写到系统临时目录，不污染项目目录
const SHOT_DIR = process.env.SJY_SHOT_DIR ?? tmpdir();

// 与 FarmScene / UIScene 保持一致的网格参数（14 × 9，格子 48px，画布 960 × 640）
const TILE = 48;
const ORIGIN_X = (960 - 14 * TILE) / 2; // 144
const ORIGIN_Y = (640 - 9 * TILE) / 2 + 16; // 120
const cellX = (col) => ORIGIN_X + col * TILE + TILE / 2;
const cellY = (row) => ORIGIN_Y + row * TILE + TILE / 2;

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
    throw new Error('页面内求值异常：' + (res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails)));
  }
  return res.result.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        return { left: r.left, top: r.top, scale: r.width / c.width }; })())`,
    ),
  );
}

const toViewportRect = (t, gx, gy, gw, gh) => ({
  x: t.left + gx * t.scale,
  y: t.top + gy * t.scale,
  w: gw * t.scale,
  h: gh * t.scale,
});

async function clickGame(client, t, gx, gy) {
  const p = toViewportRect(t, gx, gy, 0, 0);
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

/** 以画布坐标取一块地块的像素指纹 */
async function plotHash(client, t, col, row) {
  const img = await capture(client);
  const r = toViewportRect(t, cellX(col) - TILE / 2, cellY(row) - TILE / 2, TILE, TILE);
  return regionHash(img, r.x, r.y, r.w, r.h);
}

/** 以画布坐标取 HUD 某区域的像素指纹 */
const HUD_REGIONS = {
  money: [850, 8, 100, 34],
  day: [295, 10, 320, 30],
};

async function hudHash(client, t, name) {
  const img = await capture(client);
  const [gx, gy, gw, gh] = HUD_REGIONS[name];
  const r = toViewportRect(t, gx, gy, gw, gh);
  return regionHash(img, r.x, r.y, r.w, r.h);
}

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

  const href = await evaluate(client, 'location.href');
  const title = await evaluate(client, 'document.title');
  check('已连接到游戏页面', href.startsWith(wanted), `${title || '(无标题)'} @ ${href}`);

  // 回到确定状态：新开一局（第 1 日 / 120 文 / 空地）
  await client.send('Page.reload', { ignoreCache: true });
  await sleep(2600);
  await evaluate(client, 'document.readyState');
  for (let i = 0; i < 40; i += 1) {
    if (await evaluate(client, `!!document.querySelector('canvas')`)) break;
    await sleep(150);
  }
  await sleep(700);

  const renderer = await evaluate(
    client,
    `(() => { const c = document.querySelector('canvas');
       return c.getContext('2d') ? 'Canvas2D' : 'WebGL'; })()`,
  );
  check('canvas 已挂载并完成初始化', await evaluate(client, `!!document.querySelector('canvas')`), `渲染器：${renderer}`);

  const t = await viewportTransform(client);
  console.log(`  视口映射：left=${t.left} top=${t.top} scale=${t.scale.toFixed(4)}`);

  // ---- 场景 1：整地 → 播种 → 浇水 → 同日重复浇水 ----
  console.log('\n[1] 单块地的玩法动作链');

  const P = [0, 0]; // 选一块远离玩家出生点的地，避免角色遮挡判定区域
  const soilRaw = await plotHash(client, t, ...P);

  await clickGame(client, t, cellX(P[0]), cellY(P[1]));
  const soilTilled = await plotHash(client, t, ...P);
  check('点击空地 → 完成整地', soilRaw !== soilTilled, `${soilRaw} → ${soilTilled}`);

  await clickGame(client, t, cellX(P[0]), cellY(P[1]));
  const afterSow = await plotHash(client, t, ...P);
  check('再次点击 → 完成播种（出现幼苗）', soilTilled !== afterSow, `${soilTilled} → ${afterSow}`);

  await clickGame(client, t, cellX(P[0]), cellY(P[1]));
  const afterWater = await plotHash(client, t, ...P);
  check('再次点击 → 完成浇水（土壤色变深）', afterSow !== afterWater, `${afterSow} → ${afterWater}`);

  await clickGame(client, t, cellX(P[0]), cellY(P[1]));
  const afterWaterAgain = await plotHash(client, t, ...P);
  check('同一天重复浇水 → 状态不再变化（幂等）', afterWater === afterWaterAgain, `${afterWater} → ${afterWaterAgain}`);

  // ---- 场景 2：推进日历 ----
  console.log('\n[2] 时间推进');
  const dayBefore = await hudHash(client, t, 'day');
  await pressKey(client, 't', 'KeyT', 84);
  const dayAfter = await hudHash(client, t, 'day');
  check('按 T → 游戏日推进，HUD 日期刷新', dayBefore !== dayAfter, `${dayBefore} → ${dayAfter}`);

  // ---- 场景 3：灌溉至成熟 → 收获结算 ----
  // 当前节气为芒种，适播作物为 C03 黄豆（需 9 个有效生长日）
  console.log('\n[3] 灌溉至成熟 → 收获 → 结算');
  const GROW_DAYS = 9;
  const moneyBefore = await hudHash(client, t, 'money');

  // 第 1 日已浇过 1 次；此后每日「浇水 → 推进一日」，累计达成 9 个有效生长日
  for (let i = 1; i < GROW_DAYS; i += 1) {
    await pressKey(client, 't', 'KeyT', 84);
    await clickGame(client, t, cellX(P[0]), cellY(P[1]));
  }

  const ripe = await plotHash(client, t, ...P);
  check('灌溉达标 → 作物进入成熟状态（外观变化）', ripe !== afterWaterAgain, `${afterWaterAgain} → ${ripe}`);

  await saveShot(client, 'mature');

  await clickGame(client, t, cellX(P[0]), cellY(P[1])); // 收获
  const moneyAfter = await hudHash(client, t, 'money');
  const afterHarvest = await plotHash(client, t, ...P);
  check('点击成熟作物 → 收获并结算（HUD 金钱变化）', moneyBefore !== moneyAfter, `${moneyBefore} → ${moneyAfter}`);
  check('收获后地块回到已整地的空地', afterHarvest !== ripe, `${ripe} → ${afterHarvest}`);

  // ---- 场景 4：断水枯萎 ----
  console.log('\n[4] 断水枯萎路径');
  const Q = [1, 1];
  await clickGame(client, t, cellX(Q[0]), cellY(Q[1])); // 整地
  await clickGame(client, t, cellX(Q[0]), cellY(Q[1])); // 播种
  const qPlanted = await plotHash(client, t, ...Q);
  for (let i = 0; i < 3; i += 1) await pressKey(client, 't', 'KeyT', 84); // 连续 3 日不浇水
  const qWilted = await plotHash(client, t, ...Q);
  check('连续 3 日断水 → 作物枯萎（外观变化）', qPlanted !== qWilted, `${qPlanted} → ${qWilted}`);

  // ---- 场景 5：运行时健康检查 ----
  console.log('\n[5] 运行时健康检查');
  const problems = client.consoleEvents.filter((e) => e.level === 'error' || e.level === 'exception');
  check('运行期间无 JS 异常或 error 级日志', problems.length === 0, problems.map((p) => p.text).join(' | ') || '无');

  await saveShot(client, 'final');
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
