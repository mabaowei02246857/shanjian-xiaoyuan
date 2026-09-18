# 山间小院（Shanjian Xiaoyuan）

> 人机交互课程设计 · 可玩 Web 原型
> 以二十四节气中的 **八个节气** 替代四季的本土化农场模拟游戏。

本仓库是四大交付物中 **D1（可玩 Web 原型）** 的工程实现。设计依据见同目录下的
《山间小院-立项文档.docx》《游戏设定.docx》《技术栈.docx》。

---

## 一、环境要求

| 工具 | 版本要求 | 说明 |
| --- | --- | --- |
| Node.js | **≥ 24.0.0**（建议 24 LTS） | 已在 `package.json` 的 `engines` 中声明；Node 20 已于 2026-04-30 EOL |
| npm | 随 Node 自带（≥ 10） | 本项目仅用 npm，不引入 pnpm / yarn |
| 浏览器 | 支持 ES2022 的现代浏览器 | Chrome / Edge / Firefox 均可 |

版本纪律：`package.json` 中的依赖全部 **写死到补丁号**（不用 `^` / `~`），
以避免不同成员机器上解析出不同版本导致行为漂移。

## 二、常用命令

```bash
npm install          # 安装依赖（首次执行）

npm run dev          # 启动开发服务器
                     #   → 本机  http://localhost:5173/
                     #   → 局域网 http://<本机IP>:5173/   （可用性测试用，被试连同一 WiFi 即可）

npm run typecheck    # 仅做类型检查，不产出文件
npm run build        # 类型检查 + 生产构建，产物在 dist/
npm run preview      # 本地预览已构建的产物

npm test             # 运行系统层单元测试（Vitest，一次性）
npm run test:watch   # 单元测试监听模式
npm run test:e2e     # 端到端冒烟测试（需先按 §4.2 启动浏览器）
```

### 关于开发服务器与可用性测试

`vite.config.ts` 中已设置 `server.host: true`，开发服务器监听全部网卡。
组织可用性测试时 **不需要公网**：被试在局域网内直接访问开发机的 IP 地址即可，
启动速度最快、网络最稳定，符合立项文档「被试在现场等待加载」的场景设定。

## 三、目录结构

```
山间小院/
├── index.html                # 页面外壳，仅一个 #game-root 挂载点
├── vite.config.ts            # Vite + Vitest 共用配置
├── tsconfig.json             # TS 严格模式
├── src/
│   ├── main.ts               # 游戏入口：Phaser.Game 配置、场景注册
│   ├── config.ts             # 画布尺寸、初始金钱、字体等全局常量
│   ├── context.ts            # 跨场景共享的 time / analytics / bus 单例
│   ├── style.css
│   ├── types/
│   │   ├── game.ts           # SeasonId / CropStage / PlotState 等领域类型
│   │   └── events.ts         # GameEventMap：事件总线上的全部事件与载荷
│   ├── bus/
│   │   ├── EventBus.ts       # 泛型类型安全事件总线（零 Phaser 依赖，可在 Node 下测试）
│   │   └── index.ts          # 全局单例 bus
│   ├── data/                 # 数据层：纯 JSON 式配置，调平衡只改这里
│   │   ├── seasons.ts        # 八节气 × 每节气 5 日 = 40 游戏日
│   │   └── crops.ts          # 十二种作物 C01–C12
│   ├── systems/              # 系统层：纯逻辑，零渲染代码
│   │   ├── cropSystem.ts     # getStage() —— 核心纯函数
│   │   ├── timeSystem.ts     # 时间推进与流速调节（6 / 12 / 24 分钟每游戏日）
│   │   └── analyticsSystem.ts# 埋点：只订阅事件，被动记录
│   └── scenes/               # 场景层
│       ├── FarmScene.ts      # 农场主场景：地块网格、玩家、输入
│       └── UIScene.ts        # HUD，与 FarmScene 并行运行
├── tests/
│   └── cropSystem.test.ts    # 系统层单元测试
├── scripts/
│   └── smoke.mjs             # 端到端冒烟测试（CDP 驱动真实浏览器）
└── public/
```

## 四、测试

本项目有两层测试，分别对应架构里的两层边界。

### 4.1 系统层单元测试（`npm test`）

`tests/` 下的用例全部在 Node 环境运行，**不启动浏览器**。这正是约束二
（生长为纯函数）想要换来的能力：规则可以脱离界面被独立验证，界面改版不会打破这些测试。
当前覆盖 `getStage` / `getProgress` / `isSeasonFit`，含纯度与无副作用用例，共 12 项。

### 4.2 端到端冒烟测试（`npm run test:e2e`）

`scripts/smoke.mjs` 通过 Chrome DevTools Protocol 驱动真实浏览器，跑完
「整地 → 播种 → 浇水 → 推进日历 → 成熟 → 收获结算 → 断水枯萎」整条闭环，
并对每一步做断言（含「同日重复浇水应幂等」这类反向用例）。
它零第三方依赖 —— 只用 Node 内置的 `fetch` / `WebSocket` / `zlib`。

运行方式：

```bash
# 1) 启动产物预览服务（另开一个终端）
npm run preview

# 2) 以调试端口启动浏览器并打开游戏页。以 Edge 为例，路径按本机情况调整
"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
  --headless=new --disable-gpu --remote-debugging-port=9222 \
  --user-data-dir="%TEMP%/sjy-edge-profile" \
  "http://localhost:4173/"

# 3) 运行冒烟测试
npm run test:e2e
```

> **关于「如何判断画面真的变了」**：不要试图在页面里 `drawImage` 读画布。
> Phaser 用的是 WebGL 渲染器，而 WebGL 画布在未开启 `preserveDrawingBuffer` 时，
> 外部读回的是**过期缓冲区** —— 表现为「无论怎么操作指纹都不变」，会让测试假阴性。
> 因此脚本改走 CDP 截图（经合成器，反映真实呈现结果），再用内置的 PNG 解码器
> 算出精确的像素指纹。过程截图默认写入系统临时目录，不落在项目里。

## 五、架构约束（改动代码前请先读）

本项目的分层不是风格偏好，而是为了让 H1 / H2 / H3 三条假设可被实验验证。
以下三条为硬约束，与《技术栈.docx》§3 一致：

1. **状态与渲染分离**
   调用方向固定为 `Scenes → EventBus → Systems → Data`，层与层之间只允许通过事件总线通信。
   `Systems` 层不得 `import` 任何 Phaser 符号。

2. **作物生长必须是纯函数**
   ```ts
   getStage(crop, plantedDay, wateredDays, today) → Stage
   ```
   函数内不允许出现随机数、`this.scene`、贴图引用或任何 I/O。
   换来的能力是：生长规则可以在 Node 下直接被单元测试（见 `tests/`），
   且 H2 / H3 的对照实验只需替换参数、不必改写代码。

3. **埋点只挂在事件总线上**
   玩法代码里不得出现任何 `analytics.*` 调用。`AnalyticsSystem` 单向订阅事件，
   因此删掉整个埋点模块不会影响任何玩法逻辑 —— 这是保证埋点不污染实验的前提。

另外两条实现纪律：

- **`UIScene` 与 `FarmScene` 并行运行**，HUD 不塞进主场景，避免相机移动影响界面。
- **`base: './'`** 使用相对路径，使 `dist/` 可部署在任意子路径下。

## 六、数值设定速查

| 项目 | 取值 | 来源 |
| --- | --- | --- |
| 节气数 × 每节气天数 | 8 × 5 = **40 游戏日** | 立项文档 · 时间系统 |
| 1 游戏日 | 现实 12 分钟（可调 6 / 12 / 24） | 立项文档 · 时间系统 |
| 作物 | 12 种（C01 黄瓜 … C12 白菜） | 立项文档 · 作物系统 |
| NPC | 3 位：陈伯（功能）/ 阿云（经济）/ 小满（情感） | 立项文档 · 角色系统 |
| 初始金钱 | 120 文 | 立项文档 · 经济系统 |
| 连续断水枯萎阈值 | 3 天（**已成熟的作物不枯萎**） | 交互决策 D7「零惩罚失败」 |
| 终局条件 | 秋分丰收宴：交付 30 份作物（含白菜 ≥5）+ 三人好感 ≥3 级 + 修水车 | 立项文档 · 终局设计 |

> 已成熟作物不再枯萎，是对立项文档的 **有意收口**：原设计允许成熟后断水枯萎，
> 与 D7「零惩罚失败」和 H3「降低时间焦虑」相冲突。此处以设计决策为准。

## 七、当前进度

- [x] 工程脚手架（Vite + TS + Phaser）与版本锁定
- [x] 五层架构落地：类型 / 事件总线 / 数据 / 系统 / 场景
- [x] 核心纯函数 `getStage` 及其单元测试（12 项全通过）
- [x] 最小可玩闭环：整地 → 播种 → 浇水 → 成熟 → 收获 → 推进日历 → 断水枯萎
- [x] 类型检查与生产构建通过
- [x] 端到端冒烟测试通过（12 项断言，真实浏览器）
- [ ] NPC 对话与关系阶段制
- [ ] 经济系统（买卖、工具升级、修水车）
- [ ] 场景化引导（H1 实验用）
- [ ] 多通道反馈（H2 实验用）
- [ ] 存档 / 读档（localStorage）

## 八、部署

按立项文档保持 **Vercel** 作为课程交付渠道（Hobby 免费额度对本课设足够：
100 GB 传输 / 月、100 次部署 / 天，超额只暂停服务、不产生费用）。

> ⚠️ **`*.vercel.app` 在中国大陆多数网络下无法直接访问**（Vercel 无大陆 CDN 节点，
> 默认域名受 DNS 污染）。因此交付前 **必须实测老师侧网络能否打开**；
> 若打不开，改用国内可访问的静态托管作为兜底镜像（如腾讯云 EdgeOne Pages）。

推荐部署方式：**Git 集成**（推送到 GitHub 后由 Vercel 自动构建），
无需在本地安装 CLI。
