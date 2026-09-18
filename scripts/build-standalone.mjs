/**
 * 把 Vite 的构建产物打成一个「双击即可打开」的自包含 HTML。
 *
 * 为什么需要这一步：
 *   项目根目录的 index.html 是**开发期入口**，里面是
 *   `<script type="module" src="/src/main.ts">`。用 file:// 双击打开它必然白屏，
 *   原因有三层：
 *     1. `.ts` 文件浏览器不会执行，必须先经 Vite 编译；
 *     2. `src="/src/main.ts"` 是绝对路径，在 file:// 下会指向磁盘根目录；
 *     3. `type="module"` 的脚本在 file:// 下会被 CORS 拦掉（origin 为 null）。
 *   即使打开 dist/index.html 也不行 —— 它同样是 `type="module"` + 外链 JS。
 *
 * 本脚本产出的单文件版绕开了全部三条：把 JS 与 CSS 直接内联进 HTML，
 * 并用**经典 script**（不带 type="module"、不带 src）承载，
 * 浏览器无需发起任何网络/文件请求，因此 file:// 下可正常工作。
 *
 * 之所以能这么做，是因为 Vite 对单入口应用的产出自带一个完整 chunk：
 * 没有顶层 import/export、没有 import.meta、没有动态 import。
 * 脚本会先校验这一点，不满足就明确报错而不是产出一个坏文件。
 *
 * 依赖：Node 18+，无第三方包。
 * 用法：node scripts/build-standalone.mjs [输出路径]
 */

import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const DIST = resolve('dist');
const OUT = resolve(process.argv[2] ?? '山间小院.html');

function fail(msg) {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}

if (!existsSync(join(DIST, 'index.html'))) {
  fail('未找到 dist/index.html。请先执行 `npm run build`。');
}

const distHtml = readFileSync(join(DIST, 'index.html'), 'utf8');

// ---------------------------------------------------------------------------
// 0. 移除「开发入口兜底提示」
//
// index.html 里有一段经典脚本：检测到 file: 协议就把游戏隐藏、显示
// 「这是开发入口，双击会白屏」的说明。它只对开发期入口有意义。
//
// 而单文件版**恰恰就是给 file:// 用的** —— 留着这段，双击单文件版就会看到
// 「请改用单文件版」的提示页，而游戏被藏起来，正好和本脚本的目的相反。
// （这个坑真实发生过：兜底提示是在单文件版生成之后才加进 index.html 的，
//   当时那份产物侥幸能用，但一旦重新生成就会坏。）
//
// 用 id 精确定位而不是靠正则猜结构，避免误伤其它 div / script。
// ---------------------------------------------------------------------------
const devFallbackMarker = 'dev-entry-fallback';
const hasFallback = distHtml.includes('file-protocol-notice') || distHtml.includes(devFallbackMarker);

const cleanedHtml = distHtml
  .replace(/<div\b[^>]*id="file-protocol-notice"[^>]*>[\s\S]*?<\/div>/i, '')
  .replace(/<script\b[^>]*id="dev-entry-fallback"[^>]*>[\s\S]*?<\/script>/i, '');

if (hasFallback && cleanedHtml.includes('file-protocol-notice')) {
  fail(
    '未能完全移除开发入口兜底提示（仍残留 file-protocol-notice）。\n' +
      '单文件版若保留该段，在 file:// 下会隐藏游戏 —— 请检查 index.html 中\n' +
      '<div id="file-protocol-notice"> 与 <script id="dev-entry-fallback"> 的结构是否被改动。',
  );
}

// ---------------------------------------------------------------------------
// 1. 从产物 HTML 里找出资源路径
// ---------------------------------------------------------------------------

const scriptMatch = cleanedHtml.match(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/script>/i);
const styleMatch = cleanedHtml.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/i);

if (!scriptMatch) fail('dist/index.html 里没有找到外链脚本，产物结构可能已变化。');

const assetPath = (href) => join(DIST, href.replace(/^\.?\//, ''));
const jsPath = assetPath(scriptMatch[1]);
const cssPath = styleMatch ? assetPath(styleMatch[1]) : null;

if (!existsSync(jsPath)) fail(`脚本文件不存在：${jsPath}`);
if (cssPath && !existsSync(cssPath)) fail(`样式文件不存在：${cssPath}`);

let js = readFileSync(jsPath, 'utf8');
const css = cssPath ? readFileSync(cssPath, 'utf8') : '';

// ---------------------------------------------------------------------------
// 2. 校验可以安全内联（这是本方案成立的前提）
// ---------------------------------------------------------------------------

const problems = [];
if (/(?:^|\n)\s*import\s*[{'"*]/.test(js)) problems.push('产物含顶层 import 语句');
if (/(?:^|\n)\s*export\s*[{*]/.test(js)) problems.push('产物含顶层 export 语句');
if (js.includes('import.meta')) problems.push('产物使用了 import.meta');
if (/\bimport\s*\(/.test(js)) problems.push('产物含动态 import()');

if (problems.length > 0) {
  fail(
    '产物不是单个自包含 chunk，无法用经典 script 内联：\n  - ' +
      problems.join('\n  - ') +
      '\n请改用 IIFE 输出（rollupOptions.output.format = "iife"）后重试。',
  );
}

// `</script` 出现在内联脚本里会提前闭合标签。JS 源码中字符串内的
// `<\/script` 与 `</script` 等价，因此可以安全转义。
const before = js.length;
js = js.replace(/<\/script/gi, '<\\/script');
const escaped = js.length !== before;
if (js.includes('<!--')) {
  // 经典脚本里的 `<!--` 会被当作单行注释起点，必须拆开
  js = js.replace(/<!--/g, '<\\!--');
}

// ---------------------------------------------------------------------------
// 3. 组装单文件 HTML
// ---------------------------------------------------------------------------

const sizeKB = (n) => `${(n / 1024).toFixed(1)} KB`;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>山间小院</title>
    <!--
      《山间小院》单文件版 —— 双击本文件即可直接游玩，无需 Node、无需本地服务器。
      由 scripts/build-standalone.mjs 从 dist/ 自动生成，请勿手工修改。
      开发时请使用 npm run dev，改这个文件不会生效。
    -->
    <style>
${css}
    </style>
  </head>
  <body>
    <div id="game-root"></div>
    <noscript>本游戏需要启用 JavaScript 才能运行。</noscript>
    <script>
${js}
    </script>
  </body>
</html>
`;

writeFileSync(OUT, html, 'utf8');

const bytes = Buffer.byteLength(html, 'utf8');
console.log('\n✓ 单文件版已生成');
console.log(`  输出：${OUT}`);
console.log(`  体积：${sizeKB(bytes)}（JS ${sizeKB(Buffer.byteLength(js, 'utf8'))} + CSS ${sizeKB(Buffer.byteLength(css, 'utf8'))}）`);
console.log(`  转义：${escaped ? '脚本内含 </script 字样，已转义' : '无需转义'}`);
console.log('  用法：直接双击打开即可\n');

// 顺带报告产物目录里还有哪些文件，便于确认单文件不依赖它们
const leftover = existsSync(join(DIST, 'assets')) ? readdirSync(join(DIST, 'assets')) : [];
if (leftover.length > 0) {
  console.log(`  说明：单文件版不依赖 dist/assets/ 下的 ${leftover.length} 个外部资源（${leftover.map((f) => basename(f)).join(', ')}）。`);
}
