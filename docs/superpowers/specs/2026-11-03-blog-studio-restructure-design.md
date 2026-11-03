# blog-studio 目录重构设计

日期 2026-11-03　状态：已与用户逐节确认（四节全过）　分支：在 `dev` 上做，`main` 不动

---

## 1. 要解决的问题

`server.mjs` 1510 行单文件、`web/index.html` 1211 行单文件。功能已经全部跑通（`SPEC.md` §7 七条验收 2026-11-03 全过，含一次真部署），问题是**加功能没地方加**：`ROADMAP.md` 那 8 条里任何一条落地，都要在两个巨型文件里见缝插针，而 §5.2 那个 round-trip 门禁、路径校验、部署门禁的正确性靠"整份代码在脑子里"维持——文件再长下去就维持不住了。

实际体积分布（复核过的准确行数，搬迁时按这个对齐）：

| `server.mjs` 分节 | 行范围 | 行数 |
|---|---|---|
| 1. 字段表 FIELDS | 34-75 | 42 |
| 2. frontmatter 编解码 + round-trip 门禁 | 82-455 | **374** |
| 3. 路径校验 | 460-516 | 57 |
| 4. 进程调用（binEntry / runOnce / git） | 522-605 | 84 |
| 5. HTTP 基础设施 | 611-712 | 102 |
| 6. 编辑器逃生口 | 720-741 | 22 |
| 7. 读接口 | 747-829 | 83 |
| 8. 写接口 | 835-1054 | 220 |
| 9. 构建 / 部署 | 1060-1405 | **346** |
| 10. 路由 + 启动 | 1411-1510 | 100 |

`web/index.html`：CSS 7-232（226 行）、body 234-398（165 行）、JS 399-1209（811 行）。

**这不是从零设计架构**——那 10 个注释分节已经是垂直切好的，本次是把注释墙变成真目录。

---

## 2. 三条已确认的边界

1. **零依赖不破。** 纯 Node ESM，不装 `node_modules`、不引 TypeScript、不引框架、不引打包器。"企业级"落在模块边界、依赖方向、错误契约、可测试性上，不落在工具链上。AGENTS.md 硬规则 3 与 ROADMAP 约定 2 原样有效——它的价值恰恰是"博客环境崩了还打得开"。
2. **前后端一起拆。** 前端用原生 `<script type="module">`，无构建步骤。
3. **抽接口不抽实现。** 真正会变的抽契约（codec、pipeline 步骤），不变的不抽。**不建空壳文件、不写没人调用的代码**。ROADMAP 每条在目录里有明确归属（见 §8），靠约定而不是靠空实现。

切法选**垂直切片（按功能域）**，不选水平分层。理由：ROADMAP 那 8 条全是"新增一个功能域"，垂直切片让"加功能 = 加目录"；水平分层会让一个功能的逻辑被劈成 `api/` + `domain/` + `infra/` 三片，读的时候来回跳。

---

## 3. 目录结构

```
blog-studio/
├── server.mjs              薄启动器：只 import ./src/main.mjs（README 里那条启动命令不变）
├── src/
│   ├── main.mjs            组装：建 server、合成路由、preflight()（端口 / 博客目录检查）
│   ├── config.mjs          纯常量：BLOG_ROOT、PORT、各目录路径。★ 顶层不许有任何 fs / 网络 / exit
│   ├── content/         ★ 编解码内核。只处理"一段文本"，不知道博客路径、不知道 HTTP
│   │   ├── codec.mjs         codec 契约（§4）
│   │   ├── frontmatter.mjs   YAML 子集实现（现 82-455 那块）
│   │   ├── roundtrip.mjs     键超集门禁，独立函数
│   │   └── atomic-write.mjs  临时文件 + rename
│   ├── posts/              文章域
│   │   ├── schema.mjs        FIELDS 25 字段表（唯一真相）
│   │   ├── service.mjs       列表 / 读 / 存 / 新建 / 下架 / 移回，纯对象进出
│   │   └── routes.mjs        /api/posts /api/post /post/new /post/quarantine /post/restore /api/fields
│   ├── deploy/             构建部署域
│   │   ├── steps.mjs         BUILD_STEPS + 步骤接口（§5）
│   │   ├── build-mark.mjs    §5.4 标记读写与过期判断（含"历史被 rebase 过"那条）
│   │   ├── pipeline.mjs      门禁 → whoami → 构建/快路径 → 上传 → 线上校验
│   │   ├── runner.mjs        spawn 一个步骤，日志推给 emit
│   │   ├── lock.mjs          取代裸全局 busy（现 server.mjs:1075）
│   │   └── routes.mjs        /api/build /deploy /deploy/fast /indexnow /dev
│   ├── repo/               git 域：porcelain / HEAD / branch / commit（逐文件 add，不缓存 sha）
│   ├── media/              /api/images 配图列表（ROADMAP B 的家）
│   ├── editor/             逃生口：findCodeExe + /api/open
│   ├── http/               传输层，不含业务
│   │   ├── server.mjs        createServer + 顶层错误处理 + 路由合成
│   │   ├── respond.mjs       sendJson / apiError / sseOpen / sseSend / readBody
│   │   └── static.mjs        web/** 受限静态服务（§7）★ 新增
│   └── shared/             准入受规则 4 限制
│       ├── paths.mjs         realpath + inside 越界校验（SPEC §4 那个共用函数）
│       ├── proc.mjs          binEntry / runOnce / childEnv
│       └── net.mjs           portBusy
├── web/
│   ├── index.html          只剩骨架 + <link> + <script type="module" src="/js/boot.mjs">
│   ├── css/                base.css / layout.css / components.css
│   └── js/                 api.mjs state.mjs markdown.mjs form.mjs toast.mjs log.mjs gates.mjs
│                           panels/{posts,editor,deploy,quarantine}.mjs  boot.mjs
└── test/                   *.test.mjs，`node --test` 跑
```

### 四条依赖规则（要写进 AGENTS.md 硬规则区）

1. `routes.mjs` 只做"解请求 → 调 service → 发响应"，**不许出现 `fs` / `spawn` / `git`**。
2. `service` 层不 import `http`、不拿 `req` / `res`，签名是"纯对象进、纯对象出"。
3. `content/` 不许 import `config.mjs` 里的博客路径。这是 A2 固定页和 E 配置表单能挂同一个 codec 的前提。
4. `shared/` 准入 = **被 ≥2 个域用 且 不含业务语义**。字段表、round-trip 门禁、构建标记、部署 URL 正则一律不许进（它们都有唯一归属）。这条是防"shared 变垃圾桶"的唯一有效手段。

---

## 4. codec 契约

现状语义要原样保留：**`parse` 不抛异常**，解析不了的记进 `doc.bad`，由调用方决定拒写（`server.mjs:855`）。改成抛异常会把"哪些输入算脏"的判断散到各处。

```js
parse(text)                  → { eol, hasFrontmatter, entries:[{key,value,line}], keys:Set, body, bad:[] }
apply(doc, data, body, ctx)  → { text, entries, cleared, problems }
serialize(entries, body, eol)→ text                       // 键顺序与原始引号风格照搬
guard(before, after)         → { ok, reason?, detail? }   // 键超集 + 每个值能原样读回
```

`ctx = { schema, now(), defaults }`。

目前只有一个实现（frontmatter）。契约的价值在第三参数：**现在的 `applyFields` 直接读模块级常量 `FIELD_MAP` / `FIELD_INDEX`（`server.mjs:369`、`393`）**，一旦要服务 A2 固定页（schema 是空的 `z.object({})`，但实测 4 个文件都写了 `title`）和 E 配置表单，"字段表从全局拿"就是死结。改成注入后：posts 传 25 字段表，A2 传 `{ fields: [title] }`，E 传各自的表。**同样的输入走同样的分支，行为不变。**

---

## 5. pipeline 契约

一个步骤是数据不是代码：

```js
{ label, pkg | script, tail: [...], timeoutMs? }   // pkg → binEntry(pkg)；script → BLOG_ROOT 下绝对路径
```

`runner.runStep(step, emit)` 统一负责 spawn（`process.execPath` + 参数数组 + `shell:false`）、UTF-8、退出码、日志推给 `emit`。ROADMAP C 部署回滚 = 往数组里加步骤。

`apiDeploy` 那个 120 行函数拆成**门禁 / 构建 / 上传 / 线上校验**四阶段，编排层只剩一条直线。

---

## 6. 错误契约（"行为不变"靠这张表验收）

现状两种通道混用：`throw apiError(status,msg,extra)`（`server.mjs:876`）和就地 `sendJson(res, 422, {...})`（`server.mjs:856`、`864`、`881`、`886`）。拆分后 `service` 只抛**领域错误**，`routes` 查表映射。**状态码与 JSON 形状一个都不许变**：

| 领域错误 | 现在产生于 | 映射 |
|---|---|---|
| `UnsupportedStructure` | `doc.bad` 非空 | 422 + `detail`（行号列表）+ `contentHash` |
| `ConflictWrite` | `contentHash` 对不上 | 409 + `conflict:true` + `loadedHash` + `currentHash` + `current` 摘要 |
| `Unserializable` | `result.problems` | 422 + `detail: problems` |
| `RoundTripFailed` | `gate.ok === false` | 422 + `reason` + `detail` |
| `OutsideRoot` / `NotFound` | `resolvePost` / `resolveAny` | 403 / 404 |
| `ValidationError` | `title` 空、`published` 非 `YYYY-MM-DD` | 400 |

搬迁时要保留的两个刻意写法：

- `apiNewPost` 用一份"空的前身"做自检：`roundTripCheck({entries:[],keys:new Set(),bad:[]}, result)`（`server.mjs:966`）。不许"顺手规范化"。
- 保存接口里 `data` 允许是 JSON 字符串或对象（`server.mjs:875`），两条路都得留。

---

## 7. 三处行为中性改动

除搬迁外只改这三处，每处都是"行为不变、可测性变强"，改动面单独成 commit：

1. **schema 注入**（§4）：`applyFields(doc,data,body)` → `codec.apply(doc,data,body,ctx)`。
2. **`res` → `emit` 回调**：现在 `runStep(res,step)`、`apiDeploy(req,res)` 把 `res` 传进部署逻辑深处（`server.mjs:1094`、`1174`），违反规则 2 且 pipeline 完全没法测。事件对象形状不变，改用假 emitter 就能跑完整个门禁矩阵。
3. **★ `config.mjs` 去副作用**：现在 `server.mjs:16` 在模块顶层 `fs.realpathSync(BLOG_ROOT)`，`server.mjs:1495-1501` 在顶层 `assertPortFree()` 并 `process.exit(1)`。任何模块只要 import config 就碰磁盘、可能干掉进程，**测试一 import 就炸**。这一步不做，§9 那张测试表一条都跑不了。校验逻辑挪进 `main.mjs` 的 `preflight()`。

---

## 8. ROADMAP 8 条的归属位置

这是"留位置"的具体交付物——**只是约定，不建空文件**。

| ROADMAP | 落在哪 | 动什么 |
|---|---|---|
| A 草稿转正 | `posts/service.mjs` 加 `promote()` + `posts/routes.mjs` 一个端点 + `panels/editor.mjs` 一个按钮 | 无新目录 |
| A2 固定页 | 新 `src/spec-pages/`，复用 `content/`，`ctx.schema` 传 `{fields:[title]}` | §7 改动 1 的收益兑现处；§5.2 门禁**照样必须跑** |
| B 配图流水线 | 扩 `src/media/`，`sharp` 从 `blog/node_modules` 拿 | `imageColor` 只能当建议值，不许覆盖手调值 |
| C 部署回滚 | `src/deploy/` 加步骤 + 新增 `src/deploy/cloudflare.mjs` | pipeline 加阶段 |
| D 友链管理 | 新 `src/friends/`，spawn 现成三个脚本 | 新目录 |
| E 配置表单 | 新 `src/config-forms/` + `content/` 下挂 TS codec | codec 契约的第二个实现 |
| F 数据面板 | 新 `src/stats/`，历史写 `blog-studio/history/deploy.json` | 不进博客仓库 |
| G 搜索引擎补齐 | 扩 `src/deploy/` 的 indexnow + 新 `src/search/` | |
| H 上游主题更新 | **不做成 GUI**，做成检查清单脚本 | 明确不占结构 |

---

## 9. 测试策略（`node --test`，内置，不违反零依赖）

只测纯函数层。**一条铁律：测试只读 `blog/` 的真文章，绝不写**——要写的用例一律在 `os.tmpdir()` 造临时目录。AGENTS.md"工具永不自动 commit 博客"同样适用于测试。

| 测什么 | 为什么值得测 |
|---|---|
| round-trip：拿 `blog/` 3 篇真文章过 `parse → apply(空改动) → guard` | §7 第 3 条回归门禁的自动化版本，本项目存在的理由 || 解析子集边界：多行串 `\|` `>`、锚点 `&`、注释、重复键 → 必须进 `doc.bad` | 硬规则 6"绝不猜着写"，重构中最容易悄悄变成"能解析了" |
| `paths` 越界：`../`、绝对路径、符号链接 | 硬规则 7，`/api/open` 是任意外部命令执行的口子 |
| `markdown.safeHref`：`javascript:` / `data:` 必须被挡 | 前端唯一的安全边界 |
| 部署门禁矩阵：假 `emit` + 假 git，跑脏树 / 标记缺失 / sha 不可达 / 快路径可用 4 种组合 | §5.3、§5.4 分支多，最容易改错 |

不测真实部署、真实 `wrangler`、UI 点击——那些只有 §7 人工验收能盖。

**依赖博客仓库的用例必须能优雅跳过。** 上表第一行要读 `blog/src/content/posts/` 里的真文章，而 `BLOG_ROOT` 不保证存在（换机器、博客仓库被挪走）。这类用例先探测目录，拿不到就 `t.skip()` 并打印原因，**不许直接判红**——否则 `node --test` 全绿这条完成定义在别的机器上永远无法满足，而工具本身照样是能用的。纯逻辑用例（解析边界、`safeHref`、门禁矩阵）不碰磁盘，无条件跑。

命令：`node --test`（仓库根目录跑，自动发现 `test/*.test.mjs`）。实测 `node --test test/` 这种写法在本机 node v24.21.0 上**失败**，README 里要写对。

---

## 10. 静态服务（新增能力，有个会骗人的坑）

Node 内置 `http` **没有 MIME 表**。`.mjs` 若按 `application/octet-stream` 发出，浏览器直接拒绝执行模块（报 `Failed to load module script`），界面白屏且看不出是服务端问题。所以 `http/static.mjs` 必须：

- 显式映射 `.html` / `.css` / `.mjs` / `.js`，未知扩展名一律 404，**不猜**；
- 路径复用 `shared/paths.inside()` 锁死在 `web/` 内，越界 403；
- 每个响应带 `Cache-Control: no-store`——否则"改前端刷新即生效"这条会在拆分当天悄悄失效；
- `GET /` 仍走 `index.html`，`/favicon.ico` 保持 204。

一次加载十几个请求，本机无所谓。

---

## 11. 文档要跟着改（不改就是给下一个会话埋雷）

| 位置 | 原文 | 改成 |
|---|---|---|
| `SPEC.md:176` 验收第 7 条 | "除几份 `.md` 和两个代码文件（`server.mjs` + `web\index.html`）外没有别的东西" | "除 `.md` 文档、`src/`、`web/`、`test/`、`docs/` 外没有别的东西，`node_modules` 一个不装"（`docs/` 必须列进去——本 spec 自己就落在 `docs/superpowers/specs/`，漏了它这条验收会把设计文档判成脏文件） |
| `SPEC.md:201` | "不写测试文件" | "有 `node:test` 回归，但 §7 那 7 条人工验收才是完成定义" |
| `AGENTS.md` 当前状态 | "单文件后端 + 单文件前端" | 目录结构 + 四条依赖规则进硬规则区；**硬规则 3 零依赖原样保留** |
| `README.md` 文件表 | 只列 `server.mjs` / `web/index.html` | 加 `src/` `web/` `test/` 三行；启动命令不变；加 `node --test` |

---

## 12. 迁移顺序与回退点

两阶段，都在 `dev` 上，各自是可回退点：

1. **后端搬迁** + §7 三处改动 → 跑 `node --test` + `SPEC.md` §7 七条 → 提交。
2. **前端拆分** + `static.mjs` → 浏览器实测：起服务、开文章、改正文保存后看 `git diff` frontmatter 一行为不动、演练部署（`dryRun`）、越界路径要 404、改一个 js 文件刷新即生效不重启 → 提交。

每阶段内部**"先纯移动"和"后改引用"分成两个 commit**。一次性 `git mv` 加改 import 会让 diff 糊成一团，回头分不清是搬坏了还是改坏了。

---

## 13. 风险

| 风险 | 怎么办 |
|---|---|
| 搬迁中改坏 §5.2 门禁，界面上完全看不出 | round-trip 测试拿真文章跑；§7 第 3 条人工回归照跑 |
| `.mjs` MIME 漏配导致前端白屏 | §10 写死映射表；阶段 2 验收第一眼看 Network 面板 |
| `config.mjs` 残留顶层副作用，测试 import 即炸 | §7 改动 3 优先做，做完立刻写一个"只 import config"的测试确认 |
| 拆完文件多到找不着东西 | 目录树写进 AGENTS.md；四条依赖规则可 grep 检查 |
| 一次提交太大没法 review | §12 的"先移动后改引用"两个 commit |
| 与 `SPEC.md` §9"一次做完不切小步"冲突 | 那条针对的是"实现新功能时别切成 8 个任务"；本次是重构，两阶段各自可回退更稳，不冲突 |

---

## 14. 完成定义

`SPEC.md` §7 那 7 条逐条实跑全过，**外加**：

- `node --test` 全绿；
- 四条依赖规则零违反（`routes.mjs` 里 grep 不到 `fs` / `spawn` / `git`；`service` 里 grep 不到 `node:http`；`content/` 里 grep 不到 `BLOG_ROOT`）；
- 浏览器 Network 面板确认所有模块 200 且带 `no-store`；
- 改 `web/js/` 任一文件，刷新即生效不重启；
- 关掉服务后 `blog-studio/` 里除 `.md`、`src/`、`web/`、`test/`、`docs/` 外没有别的东西，`node_modules` 一个不装。
