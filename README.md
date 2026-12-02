# blog-studio —— 图形化博客维护工作台

给 Astro 博客仓库用的本地可视化工具：在浏览器里写文章、改站点配置、构建并发布到 Cloudflare Pages。一个 Node 进程 + 一个原生前端，**blog-studio 本身零 npm 依赖，不需要 `npm install`**。

> 默认只监听 `127.0.0.1:4324`，没有登录体系。这是单人本地工具，**不要暴露到局域网或公网**。

## 能做什么

- **内容**：文章新建 / 编辑（frontmatter 字段 + Markdown 正文与预览）/ 保存 / 转正发布 / 下架；固定页（关于、开源、友链、留言板）编辑；隔离区里可一键移回
- **媒体**：配图上传自动压成 WebP 落 `public/assets/images/posts/`；壁纸落 `public/assets/images/wallpaper/`；头像落 `public/assets/`；音频 ≤25MB 落 `public/assets/music/`
- **站点配置**：站点信息、公告、个人资料、页面开关、背景壁纸、音乐、友链、工具页、更新日志；任意 `src/config/*.ts` 的顶层标量（不支持的形状自动只读回退，可跳 VS Code）
- **发布**：git 脏文件查看、按文件勾选提交；完整构建 + Cloudflare Pages 部署；演练；`public/` 快路径；IndexNow 推送；Pages 历史版本与回滚；只读收录体检
- **观察**：仓库状态、文章/草稿数、`dist` / pagefind 体积、部署与 IndexNow 历史、实时日志；内置 `astro dev` 预览

## 运行前提

1. **Node.js 20+**（实测 v24，用到内置 `fetch` 与 `node --test`）。
2. **一个同主题的 Astro 博客仓库**，并且已安装依赖——构建链会直接 spawn 博客仓库 `node_modules` 里的 `astro` / `tsx` / `pagefind` / `wrangler`。首次启动会让你在设置页选它的位置。
3. 只有部署相关功能需要 Cloudflare：Pages 项目 + `wrangler` 登录；回滚另需 API token。
4. Windows 实测；macOS / Linux 未验证。

## 接上你的博客仓库

### 1. 首次启动：在设置页选目录

工具里**没有写死任何人的博客路径**。第一次启动（或设置文件缺失）时，打开 `http://127.0.0.1:4324` 会自动跳到 `/setup`：

- **博客仓库根目录**（必填）：点「浏览…」选目录，或直接粘路径。校验通过的条件是它含 `src/content/posts/`
- **Cloudflare Pages 项目名**（可选）：部署、Pages 历史、回滚要用
- **站点域名 / Pages 别名**（可选）：部署后的线上校验和收录体检要用

保存后立即生效，不用重启；之后随时可以再访问 `/setup` 改。

设置存在工具根目录的 `blog-studio.local.json`（已 gitignore，不会进版本库）。要换仓库，改这个文件或再进设置页都行；删掉它等于回到未配置状态。

### 2. 用环境变量覆盖（可选）

`BLOG_ROOT` 的优先级高于设置文件，适合 CI 或临时换库：

```bat
:: CMD
set BLOG_ROOT=D:\path\to\your-blog
node D:\path\to\blog-studio\server.mjs
```

```powershell
# PowerShell
$env:BLOG_ROOT = "D:\path\to\your-blog"
node D:\path\to\blog-studio\server.mjs
```

```bash
# Git Bash
BLOG_ROOT=/d/path/to/your-blog node /d/path/to/blog-studio/server.mjs
```

`BLOG_ROOT` 必须指向博客仓库根目录（含 `src/content/posts/`）。设置页会提示"当前以环境变量为准"。

### 3. Cloudflare 登录与 token

- 部署前工具会跑 `wrangler whoami` 预检（用博客仓库 `node_modules` 里的 wrangler），登录态不过会拦下。
- 回滚需要 Cloudflare API token（权限 `Pages:Edit`）：放进 `blog-studio/.cf-token`（一行；已 gitignore），或设 `CLOUDFLARE_API_TOKEN` 环境变量。

### 4. IndexNow

走博客仓库自己的 `scripts/indexnow.mjs`；前提是 `public/<key>.txt` 所有权文件存在（协议要求），工具不替你生成。

### 5. 编辑器逃生口

「在编辑器里打开」调 VS Code 的 `code` CLI。不在 PATH 时，用 `BLOG_STUDIO_CODE` 指定可执行文件路径。

### 6. 工具对博客仓库的假设

- 目录：`src/content/posts/`、`src/content/spec/`、`src/config/`、`public/`、`scripts/`、`dist/`
- frontmatter 只支持这个子集：标量、带引号字符串、布尔、单行数组、`YYYY-MM-DD`。写入前做 round-trip 检查（写出的键必须是原件的超集，少键就拒写）——**解析不了宁可拒写，绝不猜着写**
- 构建链用到同主题脚本：`scripts/generate-icons.js`、`generate-lqips.ts`、`generate-friend-avatar-colors.ts`、`subset-fonts.ts`、`indexnow.mjs`
- 字段表、友链 / 工具页 / 更新日志的解析都是按这套主题的文件写的；换别的主题要改 `src/` 对应模块

## 启动

### Windows：双击

双击仓库根目录的 `start-blog-studio.cmd`：

- 已在运行 → 只打开浏览器，不会再起一个实例
- 没在运行 → 最小化窗口启动服务，等端口就绪后打开 `http://127.0.0.1:4324`；**关掉那个最小化窗口即停服务**
- 首次启动（还没选博客目录）会自动跳到 `http://127.0.0.1:4324/setup`，选好目录保存后即可使用

### 命令行

```
node server.mjs
```

然后在浏览器打开 `http://127.0.0.1:4324`。没配置过博客目录时会被带到 `/setup`；配置好之前，其它接口一律返回 409，不会去碰任何文件。

端口默认 4324；被占用会报错退出（**不会静默换端口**，不然就找不到界面了），要换用 `BLOG_STUDIO_PORT` 显式指定。

回归测试：在 `blog-studio/` 目录下跑 `node --test`。注意不要写成 `node --test test/`（实测会假失败）。

## 功能怎么用

### 文章、固定页、隔离区

- 「新建」填好字段后生成 `.md`；点列表进入中间编辑器
- 编辑器里 frontmatter 分「核心 / 更多」两组逐项渲染，正文 Markdown 可切预览；「保存」先过 round-trip 检查，文件在打开后被外部改过会弹冲突对话框（重载 / 强行覆盖 / 取消）
- 「转正发布」= `draft: false` + 发布/更新日期填今天；「下架」把文件移到 `src/content/posts/_quarantine/`（Astro 不构建 `_` 开头的目录，移过去即下线）
- 隔离区列出下架文件，可「移回 posts/」或直接打开。**工具没有真删按钮**
- 固定页（关于 / 开源 / 友链 / 留言板）编辑方式同文章；正文含 MDX 组件时预览会自动关掉（渲染会丢组件）

### 站点外观与配置

- 站点配置 / 公告 / 个人资料 / 页面开关 / 背景壁纸：表单化编辑对应 `src/config/*.ts` 的标量，保存前同样有冲突与门禁检查
- 壁纸支持上传并加入桌面/移动轮播数组；个人资料支持头像上传（自动压成 WebP）
- 配置文件卡片：任选 `src/config/*.ts`，能解析成顶层标量的给表单；函数调用 / 数组 / 再导出这类形状只读，写明原因，可跳 VS Code

### 友链 / 音乐 / 工具页 / 更新日志

- 友链：增删改；「探测延迟」批量测可达性；「头像取色」调博客脚本批量提取主题色
- 音乐：播放列表增删改、音频上传（≤25MB，Pages 单文件上限）、音量 / 播放模式 / 歌词 / 导航栏入口开关
- 工具页：管理「本人 / 非本人」两个工具数组；更新日志：条目增删改，新条目置顶。两者都只动目标数组，文件其余字节不动

### Git 与提交

- 「仓库状态」显示 HEAD、分支、脏文件、固定页/配置文件数、上游领先/落后
- 「提交」只提交你勾选的文件（**不使用 `git add -A`**），提交信息必填
- **工具从不自动提交**，只在你点提交时按文件名逐个 `git add`

### 构建与部署

- 「只构建」：图标 → LQIP → 友链取色 → `astro build` → 字体子集 → pagefind，完成后写 `dist/.blog-studio-build.json` 构建标记
- 「部署上线」：完整构建链后 `wrangler pages deploy dist`
- 「演练」：只跑门禁判断，不构建不动线上
- 「快路径」：只把 `public/` 下未提交的改动拷进现有 `dist/` 再上传。要求 `dist` 与构建标记存在、标记里的提交仍可达、自那次构建以来只动过 `public/`（含未提交的脏文件）；不满足会被拒并自动改走完整构建
- 脏树门禁：工作区有未提交改动时先拦下，给三个选择：提交后部署 / 强行带着脏改动部署 / 取消
- 「推送 IndexNow」：调博客仓库的脚本重推 URL
- 「Pages 历史版本」：列历史部署可回滚（需 token）；「收录体检」：只读对比线上 robots / sitemap / IndexNow 所有权文件和 `dist/`，不写仓库、不需要账号
- 「跑 astro dev 开预览」：在 4321 起博客的开发服务器（日志里能看到输出）

### 保存 ≠ 发布

界面里所有「保存」都只写本地文件。要让线上变化：**提交 → 部署**（或按你的仓库配置 push 触发 CI）。改完发现页面没变，先看「仓库状态」里有没有脏文件。

## 安全边界

- 只监听 `127.0.0.1`，无鉴权；不要改 host、不要做端口转发
- 所有带路径的接口都会 `realpath` 校验，文件必须落在 `BLOG_ROOT` 内；「在编辑器里打开」只拉起本机 VS Code
- `.cf-token`、`history/` 和 `blog-studio.local.json` 已 gitignore，不要提交；token 泄露等于把 Pages 写权限交出去，设置文件则只暴露你的本机路径

## 目录与文档

| 文件 | 是什么 |
|---|---|
| `SPEC.md` | 设计约束、接口、验收标准 |
| `ROADMAP.md` | 后续方向与归属表 |
| `BLOG-FACTS.md` | 博客仓库的事实清单（字段、构建链、坑） |
| `AGENTS.md` | 给 agent 的操作手册（硬规则与环境事实） |
| `src/` | 后端，按功能域分目录；入口 `src/main.mjs`，`server.mjs` 只是 4 行启动器 |
| `web/` | 前端骨架 + 原生 ESM 模块（`web/js/`），无框架 |
| `test/` | `node --test` 回归：round-trip 门禁、路径越界、快路径矩阵等 |

开发时注意：改 `web/` 下任何文件刷新浏览器即生效（响应 `no-store`）；改 `src/` 下任何文件必须重启进程。

工具刻意放在博客仓库外面：Astro 只打包 `src/` 和 `public/`，放外面永远不会被误当成站点内容，博客仓库的 `git status` 也不会被工具文件弄脏。

## License

MIT
