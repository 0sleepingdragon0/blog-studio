# blog-studio —— 博客维护工具

给 `D:\服务器测试\blog` 做的图形化维护工具。目标是在浏览器里写文章、点一个按钮发到线上，不用再记命令。

**当前状态（2026-11-03）：已经实现，`SPEC.md` §7 那 7 条验收全部跑过，包括真部署一次（HEAD `bf339cc8` → Cloudflare Pages，线上已取到新内容）。**

## 这个文件夹里有什么

| 文件 | 是什么 | 什么时候看 |
|---|---|---|
| `SPEC.md` | 本期要做的东西：目标、架构、接口、验收标准 | 想知道"做完长什么样" |
| `ROADMAP.md` | 以后可以加的方向，每条写了触发条件，附"每条落在哪个目录"归属表 | 本期做完想加功能 |
| `BLOG-FACTS.md` | 博客仓库的事实清单：路径、字段、构建链、已知的坑 | 写代码时当参照，别再重新摸一遍仓库 |
| `server.mjs` | 启动器（4 行），逻辑全在 `src/` | 想跑起来 |
| `src/` | 后端，按功能域分目录（`config` / `content` / `posts` / `repo` / `media` / `editor` / `deploy` / `http` / `shared`），入口 `src/main.mjs`。零 npm 依赖 | 想改行为、加接口 |
| `web/` | 前端：`index.html` 只剩骨架，CSS 在 `web/css/`，JS 模块在 `web/js/`（原生 ESM，没框架） | 想改界面 |
| `test/` | `node --test` 回归：round-trip 门禁、YAML 子集边界、路径越界、`safeHref`、快路径门禁矩阵 | 改完核心逻辑后快查 |
| `docs/` | 设计 spec 与实施计划（`docs/superpowers/`） | 想知道当初为什么这么拆 |

## 和 blog/ 的关系

```
D:\服务器测试\
├── blog\            ← 博客仓库（git repo，Astro 项目）。工具唯一的操作对象
└── blog-studio\     ← 这个文件夹。不进 git、不参与构建、不部署
```

工具放在 `blog/` 外面是刻意的：Astro 只打包 `src/` 和 `public/`，Pagefind 只索引 `dist/`，放外面就永远不会被误当成站点内容，也不会跟上游主题的更新撞车。附带好处：博客仓库的 `git status` 不会把这些文档算成脏文件，"部署前脏树检查"读到的就是真改动。

本文件夹**是**一个独立 git 仓库（2026-11-03 起，分支 `main`）。这不影响上面那条：它是 `blog/` 之外的另一个仓库，博客的 `git status` 照样读不到这里，脏树门禁看到的还是真改动。

## 怎么启动

```
node D:/服务器测试/blog-studio/server.mjs
```

然后浏览器打开 `http://127.0.0.1:4324`。零 npm 依赖，不需要 `install`。

跑回归测试：`node --test`（在 `blog-studio/` 目录下直接跑；`node --test test/` 这种写法实测失败）。
