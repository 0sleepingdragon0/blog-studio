# AGENTS.md — blog-studio

给在这个仓库里干活的 agent 的操作手册。**这里只放"不知道就会做错"的东西**，设计细节在 `SPEC.md` / `BLOG-FACTS.md` / `ROADMAP.md`，不要复制粘贴过来。

## 当前状态（2026-11-04 核实）

**代码已经写完、实跑过一轮、并完成目录重构**：`server.mjs` 只剩 4 行启动器，逻辑全在 `src/` 下按功能域分目录（`config` / `content` / `posts` / `repo` / `media` / `editor` / `deploy` / `http` / `shared`），入口是 `src/main.mjs`；前端 `web/index.html` 只剩骨架，逻辑在 `web/js/`（api / state / markdown / form / toast / log / gates / boot + `panels/` 四面板）。回归测试在 `test/`，`node --test` 跑。零 npm 依赖，本文件夹里没有 `node_modules`。界面起在 `http://127.0.0.1:4324`。

`SPEC.md` §7 那 7 条**全部实跑通过**（2026-11-03）。第 4 条真部署已用户点头后跑完：HEAD `bf339cc8` → 六步构建退出码全 0 → `wrangler pages deploy` 0 → 本次部署 URL `https://00ee343d.darknight-alp.pages.dev`，`darknight.website` 上取到的字节和新 `dist/` 一致，IndexNow 重推 `20 条 URL → 200 OK`。真实部署过一遍之后修掉两个 bug：`wrangler whoami` 的 spawn 少了 `process.execPath`（报成"登录有问题"，误导），和 `deployUrl()` 的正则按"hex + 短横线"找（实际是 hex + 点，见 `BLOG-FACTS.md` §4）。

改东西要知道的三件事：

- 前端是每次请求从磁盘重读（响应带 `no-store`），**改 `web/` 下任何文件刷新浏览器就生效，不用重启**；改 `src/` 下任何文件必须重启进程。
- 界面上的"演练（不动线上）"走 `dryRun`，只发一条 `verdict`，不构建不上传——验证门禁逻辑用它，别拿真部署试。
- 部署往 `dist/.blog-studio-build.json` 写标记，删掉它快路径就必须被拒（§5.4）；这个文件在 `blog/` 的 gitignore 里，不会脏树。
- 博客路径与站点常量**不在代码里给默认值**：本机值在 `blog-studio.local.json`（已 gitignore），首次启动走 `/setup`；`src/config.mjs` 只保留空的 live binding + `applySettings()`。别把 `D:\服务器测试\blog` 或 `darknight` 加回去。

本文件夹是独立 git 仓库（2026-11-03 `git init`），`README.md` / `SPEC.md` §3 里"不是 git 仓库"的旧说法已经改掉。改东西前以 `git status` 现拿的状态为准。

## 三份文档怎么读

| 文件 | 读它当你要 |
|---|---|
| `SPEC.md` | 本期做什么、接口长什么样、六条设计约束（§5）、7 条验收（§7） |
| `BLOG-FACTS.md` | 博客仓库的路径 / 25 个 frontmatter 字段 / 构建链 / 坑——**当参照，别重新摸仓库** |
| `ROADMAP.md` | 用户提新功能时先看这里：多半已经想过并故意没做，写了触发条件 |

`SPEC.md` §5 那六条约束每条都带理由。**实现时不许"优化"掉任何一条**——它们各自对应一次真实踩坑。

## 和 blog/ 的关系（重要：那边也有一份 AGENTS.md）

```
D:\服务器测试\
├── blog\          ← Astro 站点仓库，本工具唯一的操作对象
└── blog-studio\   ← 这里
```

`blog/AGENTS.md` 和 `blog/CLAUDE.md` 是给博客仓库本身写的（"Use `pnpm`"、Biome 格式、Conventional Commits）。**改 `blog/` 里的文件时那两份生效，但下面三条覆盖它们**：

1. **blog-studio 调博客工具时不跑 `pnpm` / `npm run`**，直接 spawn `blog/node_modules/.bin/` 里的二进制，逐步拿退出码（`SPEC.md` §5.1）。博客文档说"用 pnpm"是指人手工开发博客，不是指工具该怎么调。
2. **pnpm 根本不在 PATH**（实测 `pnpm: command not found`）。要用只能 `corepack pnpm …`。
3. 工具永远不自动 commit、不自动格式化博客代码。写盘只写 `.md` 内容文件。

## 环境事实（本机实测，别猜）

| 项 | 值 |
|---|---|
| PATH 上的 node | `v24.21.0`（内置 `fetch` 可用；Qoder 运行时自带的 node 是另一个版本，别混） |
| pnpm / python | **都不在 PATH** |
| `code` CLI | 在 PATH：`D:\Microsoft VS Code\bin\code`（"在编辑器里打开"那个逃生口直接能用） |
| 平台 | win32 + Git Bash，路径含中文 `D:\服务器测试` |
| 端口 | 工具用 **4324**（4323 = 上游 Post Studio，4321 = `astro dev`）；启动前探测占用并报错，**不许静默换端口** |

中文路径 + GBK 控制台是双重坑：`spawn` 一律 `shell: false` + 参数数组，所有日志按 UTF-8 处理。实测 `where python` 失败时打的就是 GBK 乱码。

## 硬规则（违反任何一条等于做错）

1. **任何写文件的动作，必须先过 `SPEC.md` §5.2 的 round-trip 键检查**——即将写出的文本再解析一遍，键必须是载入时那份的超集。少键就拒写并显示差异。加新字段、新文件类型同理，没有例外。这是本项目存在的理由（上游 `post-studio.js` 就是这么静默吃掉 `imageColor` / `aiPolished` / `aiSummary` / `pinnedOrder` 四个键的）。
2. **删除永远是移到 `src/content/posts/_quarantine/`，不给"真删"按钮**，也不给配置项。Astro 不构建下划线开头的目录，移过去即下线。
3. **工具继续零 npm 依赖。** 要图像/压缩等重活就借 `blog/node_modules`（`sharp` 现成），本文件夹不装 `node_modules`。它的价值恰恰在"博客环境崩了还打得开"。
4. **不缓存 commit sha。** 每次操作现拿 HEAD。实测：2026-11-03 那二十分钟里 `main` 被整体 rebase 过，先前记的 4 个 sha 全失效、提交信息一字未改。sha 只拿来给人看，并发保护用 §5.2 的 `contentHash`。
5. **绝不自动 commit**，只在用户明确点"提交"时按文件名逐个 `git add`（不用 `git add -A`）。
6. **frontmatter 解析只支持文档里写明的那个子集**（标量 / 带引号字符串 / 布尔 / 单行数组 / `YYYY-MM-DD`）。不支持多行串、锚点、注释、嵌套对象——解析不了就拒写，**绝不猜着写**。
7. 带 `file` 参数的接口共用一个路径校验函数：拼绝对路径 → `realpath` → 断言仍在 `BLOG_ROOT` 内。`/api/open` 是任意外部命令执行的口子，不能省。
8. `src/content/spec/` 那 4 个固定页本期不进界面，但 schema 空 ≠ 可以丢 `title`（实测 4 个都写了）。要重写它们时 §5.2 照样跑。
9. 依赖方向四条规则：`routes.mjs` 不出现 `fs`/`spawn`/`git`；`service` 不 import `node:http`、不拿 `req`/`res`；`content/` 不 import 博客路径（schema 走参数注入）；`shared/` 只放"被 ≥2 个域用且无业务语义"的东西（字段表、门禁、构建标记、部署 URL 正则**一律不许进**）。

## 会骗你的四件事

- **`dist/` 存在 ≠ `dist/` 可用。** 实测 `dist/index.html` 是 11-02 21:32 的，而 `how-this-blog-works.md` 11-03 00:05 被改过，新文案在 `dist/` 里 grep 不到。mtime 也不能信（checkout 会改）。判断办法：构建后往 `dist/.blog-studio-build.json` 写 `{head, builtAt}`，用时跟**当前** HEAD 比。这个标记文件**现在还不存在**，所以当前 `dist/` 一律按过期处理。
- **`pnpm build` 跑不通**：脚本中段有裸 `pnpm friend-colors`，pnpm 不在 PATH，且是在 icons / LQIP 已跑完之后才炸，看着像构建坏了。
- **`pnpm type-check` 在干净树上本来就是红的**：`src/config/backgroundWallpaper.ts` 有 3 个既存 `TS9010`。不是你改坏的；验证自己的改动用 `git diff --name-only`。
- **`quarantine-bad-posts.mjs` 现在跑不了**（缺 `gray-matter`），而且注释和常量路径不一致（常量写 `src/content/_quarantine`，少了 `posts/`）。按**注释**那条实现。

## 内容红线

写进仓库的文字必须是用户自己的；风格可参考 `rainzt.cn`，内容不许搬。内部标识符用 `darknight` 前缀，但**仓库里 20 条 `rainzt.cn` 链接是主题署名，必须留着**。图片路径一律 `/assets/images/...`（public 树）。**Waline 和 Umami 是故意不开的**——不要提供它们的勾选入口。评论用 **Giscus**（`commentConfig.ts` 的 `type: "giscus"`，仓库 `0sleepingdragon0/darknightBlog`），8 篇旧文 `comment` 全是 `true`；工具「新建」表单的默认值仍是 `newDef: false`（`src/posts/schema.mjs`），博客端 schema 缺省 `comment: true`——改不改是用户决策，不许 agent 擅自改。

## 完成定义

按 `SPEC.md` §7 那 7 条逐条实跑，特别是第 3 条回归门禁（改 `hello-world.md` 正文一个字，`git diff` 里 frontmatter 必须一行为都不动）和第 6 条（删掉构建标记后快路径必须被拒）。`node --test` 回归（round-trip 门禁、路径越界、`safeHref`、快路径矩阵）是快查手段，**完成定义仍是那 7 条人工验收**。

上线渠道只有 Cloudflare Pages（项目 `darknight`，生产 URL `https://darknight-alp.pages.dev`，域名 `https://darknight.website`）。阿里云 ECS **2026-11-03 已下线**：`server` 这个 git remote 还留在配置里但已经死了——别碰、别提、别"顺手恢复"。

## 往 `BLOG-FACTS.md` 回写

这份文档的价值是"每条都实测过"。新会话踩到新事实（尤其 `SPEC.md` §8 最后那条待核项：Pages 每次部署的独立 URL 真实形态），把结论连同**实测日期**写回 `BLOG-FACTS.md`，别只留在对话里。推断和实测要分清——写"实测"就得真跑过。
