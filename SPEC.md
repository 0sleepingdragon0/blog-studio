# SPEC —— blog-studio 本期设计

日期 2026-11-03 状态：**待你确认后才开始写代码**

---

## 1. 这一期只解决两件事

**写作**：在浏览器里新建/编辑文章，改完直接落盘到 `blog/src/content/posts/`。
**一键部署**：一个按钮跑完 构建 → 上传 Cloudflare Pages → 推送 IndexNow，全程日志看得见。

其余一律不做，但每条都写进了 `ROADMAP.md`，加的时候不用重新设计。

明确不做：配置编辑、图片上传/压缩、友链管理、数据统计面板、评论、主题更新。
**还有一个要说清的空白**：`src/content/spec/` 下那 4 个固定页（关于、开源、友链、留言板）本期**不进界面**。注意别误判成"它们没 frontmatter"——schema 确实是空的 `z.object({})`，但实测 4 个文件**都写了 `title:`**（`关于` / `开源` / `友链` / `留言板`）。schema 不校验不等于可以丢：谁要是重写这些文件时没保住 `title`，页面标题就没了。要纳进来时复用同一套读写层和 §5.2 检查，已列进 `ROADMAP.md` 的 A2。
给这些留的逃生口：界面上任何"本期不支持"的地方，都提供一个 **"在编辑器里打开这个文件"** 的按钮，直接调 `code <绝对路径>`。这样即使不表单化，你也不用去翻目录。

---

## 2. 为什么不用现成的上游 Post Studio

`blog/scripts/post-studio.js`（566 行，上游主题带的，`npm run post-studio`，端口 4323）已经是一个跑起来能用的编辑器。它有一个致命问题，实测出来的：

它的 `buildPost()` 从一份**写死的 17 个键**重新拼 frontmatter（`post-studio.js:451-473`，18 个 `lines.push` 里最后一个是闭合的 `---`）。数对得上：schema 的 25 个字段 = 它覆盖的 17 个 + 它漏掉的 4 个 + 4 个构建内部键（`prev*` / `next*`，本来就不该由它写）。漏的那 4 个是：

| 丢掉的字段 | 后果 |
|---|---|
| `imageColor` | 文章卡片的取色没了 |
| `aiPolished` | 回到默认 `true`，等于偷偷改了"这篇润色过没有"的声明 |
| `aiSummary` | 摘要清空 |
| `pinnedOrder` | 置顶顺序丢失 |

`grep -c imageColor scripts/post-studio.js` = 0。而现在 **3 篇文章全都写了 `imageColor`**（`hello-world.md` 是 `#1b2340`，`how-this-blog-works.md` 是 `#151a30`，两个值都是手调的）。也就是说：用上游编辑器随便打开哪一篇、存一次，就毁掉一篇的取色，界面上完全看不出异常，只有 `git diff` 能发现。

这是自己写的唯一硬理由，不是"想要更好看的界面"。

---

## 3. 架构

```
浏览器 (单文件 HTML，localhost:4324)
   │  fetch / SSE
   ▼
server.mjs  ← Node 内置 http，零依赖
   │
   ├─ 读写 blog/src/content/posts/*.md      （内容）
   ├─ spawn blog/node_modules/.bin/*        （构建 / 部署 / 推送）
   └─ spawn git                             （状态 / 提交）
```

**没有数据库。** 磁盘上的 `.md` 文件就是唯一真相，工具挂了数据还在，你随时能用手边编辑器接着改。

两个补充说明，免得实现时各凭想象：

- **博客根目录怎么找**：没有默认值。首次启动在 `/setup` 设置页选目录，存到工具根目录 `blog-studio.local.json`（已 gitignore）；`BLOG_ROOT` 环境变量优先级最高。设置保存后通过 `applySettings()` 重算 config 的 live binding，立即生效、不用重启。公开仓库不指向任何人的本机路径。
- **前端怎么发**：`web/index.html` 由 server 每次请求现读磁盘再返回，所以改前端只要刷新浏览器，不用重启服务。配合 §8 的 `no-store`，不给缓存留机会。

### 为什么零依赖

`blog/` 里没有 `gray-matter`（查过 package.json，没有）。frontmatter 解析自己写，只支持本项目真正用到的子集：标量、带引号字符串、布尔、单行数组 `[a, b]`、`YYYY-MM-DD` 日期。**不支持**多行字符串、锚点、注释、嵌套对象——用不到，写进去只会制造"看起来支持其实不支持"的坑。

理由不是怕麻烦，是维护工具的宿命：装了依赖，某天换机器/清 node_modules 就打不开，而它恰恰是你最需要它的时候。

### 为什么不塞进 blog/

见 `README.md`。附带一条：`blog-studio/` 自己是另一个独立仓库（2026-11-03 `git init` 的），所以博客仓库的 `git status` 永远不会被这些文档文件污染——脏树门禁（§5.3）读到的就是"你真的改了内容"，不掺杂噪音。

---

## 4. 前后端接口

全部 `127.0.0.1` 监听，无鉴权（本机工具，不开外网口）。

| 方法 与 路径 | 作用 | 关键点 |
|---|---|---|
| `GET /api/setup` | 读本机设置状态 | 返回真实生效的博客根 / 站点常量、设置文件路径、`ready`；未配置时不报错，交给设置页显示 |
| `POST /api/setup` | 保存设置 | 校验目录含 `src/content/posts/`；原子写 `blog-studio.local.json`；成功后 live binding 立即生效 |
| `POST /api/setup/pick-folder` | 弹 Windows 选目录对话框 | PowerShell `-STA` FolderBrowserDialog；非 Windows 返 501，让用户手填 |
| `GET /api/posts` | 文章列表 | 返回 `file / title / published / updated / draft / pinned / tags / wordCount / hasImageColor` |
| `GET /api/post?file=` | 读单篇 | 返回 `data`（解析出的键）**＋ `rawOrder`（原始键顺序）＋ `contentHash`** ＋ `body` |
| `POST /api/post` | 存单篇 | **文件必须已存在**（新建走 `/new`）。入参带 `contentHash`，服务端先比对再落盘，见 §5.2 |
| `POST /api/post/new` | 新建 | 校验文件名合法、不重名；用 schema 默认值生成完整 frontmatter |
| `POST /api/post/quarantine` | 下架 | **移到 `src/content/posts/_quarantine/`，不删**。见 §5.5 |
| `GET /api/images` | 列可选配图 | 扫 `public/assets/images/**` 和 `public/images/**` 两处（实测图确实分散在两边），只列 webp/png/jpg，供 `image` 字段选 |
| `GET /api/git/status` | 脏文件 / HEAD sha / 当前分支 | 部署面板要显示它 |
| `POST /api/git/commit` | 提交 | 只提交本次改动的文件，不用 `git add -A` |
| `POST /api/build` | 只构建 | SSE 流式日志 |
| `POST /api/deploy` | 构建 + 上传 Pages | SSE；见 §5.4 门禁 |
| `POST /api/deploy/fast` | 只改过 `public/` 时的快路径 | 拷进 `dist/` 后直接 `wrangler pages deploy dist` |
| `POST /api/indexnow` | 推送 URL | 复用 `blog/scripts/indexnow.mjs`，不重写 |
| `POST /api/open?file=` | 逃生口 | `spawn` 调 `code` 打开仓库内文件。**必须先把路径规范化并断言它落在 `BLOG_ROOT` 里面**，否则这就是个任意外部命令执行 / 任意路径打开的口子；参数走数组不走 shell |

SSE 用 `text/event-stream`，每条消息 `{step, stream, text, code}`。不用轮询、不用 websocket（内置 http 上写 SSE 是十行代码，websocket 要自己处理握手）。

**未配置时只放设置页。** 博客目录未选（或指向的目录已不可用）时，`/` 302 到 `/setup`，`/api/setup*` 之外的接口一律 409 并带 `{setup: true}`；前端据此跳设置页。这样公开版本第一次打开不会拿空路径去碰任何文件。

**路径校验只写一次。** 上表凡是带 `file` 参数的接口共用同一个解析函数：拼绝对路径 → `realpath` → 断言仍在 `BLOG_ROOT` 内、且不在 `_quarantine/` 里（除了那个专门做下架的接口）。上游 `post-studio.js:420-430` 已经是正确的思路（先 `path.resolve` 再 `path.relative` 判 `..`，不是裸字符串检查），我们只差一步：多做一次 `realpath`，把符号链接这种绕过 `..` 判断的情况也堵掉。

---

## 5. 六条设计约束（每条都有理由，别在实现时"优化"掉）

### 5.1 部署调用绝对路径的二进制，不跑 npm scripts

```
blog/node_modules/.bin/tsx  scripts/generate-lqips.ts
blog/node_modules/.bin/astro  build
...
```

**不用** `pnpm build`：它的 `build` 脚本中段有个裸 `pnpm friend-colors`，这台机 pnpm 不在 PATH，会以 GBK 乱码 "不是内部或外部命令" 失败，且是在 icons/LQIP 已经跑完**之后**才炸，看着像构建本身坏了。
**不直接** `npm run deploy:cf`：整条链一个退出码，中间哪步挂了要翻日志猜。逐步 spawn，每步单独退出码 + 单独耗时。

`spawn` 一律 `shell: false` + 参数数组。路径含中文（`D:\服务器测试`），走 shell 会再吃一次编码转换。

### 5.2 保存 = 键不许掉 + 内容哈希比对

两条独立的保险，都在**写盘之前**跑，任何一条不过就拒写并把差异显示出来：

1. **键集合检查（下面都叫它 round-trip 检查）**。把即将写出的那段文本再解析一遍（不是读回磁盘，此刻还没落盘），得到的键必须是**载入时那份的超集**。想少一个键只有一条路：那个键在界面上可见、且你主动清空了它——界面外的键永远原样带走。这条直接针对 §2 那个上游 bug，也是验收标准第 3 条的内容。
2. **并发写入检查**。`GET /api/post` 返回一个 `contentHash`（文件内容哈希），`POST /api/post` 必须带回来；服务端保存前重读文件比一次。对不上说明这文件在我读它之后被别人（或另一个会话、你的手边编辑器）动过 → 拒写，让你选"重载再看一遍 / 强行覆盖"。**不拿 sha 当这个凭据**，理由见 §5.3。

### 5.3 部署前显示 HEAD 和脏树状态

今天出过两回事。一次是另一个会话在 4 分钟内往同一仓库部署了 Pages 和 ECS；另一次更说明问题：**写这份文档的二十分钟里 `main` 被整体改写过**——我先前记下的 4 个 commit sha 全部失效（提交信息一字未改，是 rebase / amend），期间还夹着一次删掉 `deploy/` 整个目录、改写 2 篇文章的提交。工具不能假设自己是唯一在动这个仓库的人，甚至不能假设五分钟前读到的状态现在还成立。

所以：

- 点部署 → 先 `git status --porcelain`，**非空则阻断**，给三个选择：提交后部署 / 我确定要带着未提交改动部署 / 取消。
- **不缓存 sha，也别拿 sha 当并发凭据**——历史能被改写，同一个逻辑 commit 的 sha 就不是稳定值（今天就是这么失效的）。界面顶部显示当前 sha 仅供人看，每次操作现拿现比。
- 工具**只在明确点击"提交"时**才 commit，绝不自动提交；提交时按文件名逐个 `git add`，不用 `git add -A`。
- 部署完成 → 日志最后一行打印 `HEAD <sha>` 和 Pages 的 deployment URL，让你能确认发出去的是哪一版。

### 5.4 快路径要自己判断能不能走

只改过 `public/` 里的单个文件时（比如又一个搜索引擎验证文件），全套重建是浪费。快路径 = 拷进 `dist/` + `wrangler pages deploy dist`，wrangler 会报 `Uploaded 1 files (359 already uploaded)`，这个数字本身就是"结果等价"的证明。

**但它只在 `dist/` 是从当前 HEAD 构建的、且树是干净的时候成立。** 而"看起来有 `dist/`"完全没有说服力——实测现在就撞上了：`dist/index.html` 是 11-02 21:32 构建的，`src/content/posts/how-this-blog-works.md` 在 11-03 00:05 被改写过，新文案在 `dist/` 里 grep 不到。**`dist/` 存在 ≠ `dist/` 可用。**

所以判断方式不能靠目录存在，也不能只靠 mtime（checkout 会改 mtime，且跨文件系统不可信）。做法：**每次构建完由工具往 `dist/.blog-studio-build.json` 写 `{ head, builtAt }`**，快路径用之前跟当前 HEAD 现拿值比。没有这个标记文件的 `dist/`（手工 `astro build` 出来的、或上一版工具留下的）一律当过期，退回完整构建。这个 json 会随上传进 Pages——几百字节，不值得为它加复杂度。

### 5.5 删除永远是移到 `_quarantine/`

Astro 不构建下划线开头的目录，所以移过去就等于下线，且随时能移回来。仓库里已有 `quarantine-bad-posts.mjs` 这个先例，但**它有个真 bug**：注释说移到 `src/content/posts/_quarantine/`，常量写的却是 `src/content/_quarantine`（第 12 行）。工具跟注释说的那条——放在 posts 里面，移回来时路径关系还看得见。

任何情况下都不给"真删"按钮。

### 5.6 wrangler 登录态过期要认得出来

部署是 Pages 侧唯一可能失败的环节，而它失败时 wrangler 打的是 OAuth 提示，不像错误。build 之前先跑一次 `wrangler whoami`，不通过就直接提示"去 Cloudflare 重新登录"，而不是让 `astro build` 白跑十几秒（单步实测约 15 s）再报一个看不懂的错。

阿里云那侧照旧完全不碰。

---

## 6. 界面

左侧文章列表（按 `published` 倒序，草稿标灰），右侧编辑区两块：上半 frontmatter 表单，下半 Markdown 正文 + 实时预览。

frontmatter 表单按 25 个字段分三档：

- **常改的 9 项**（`title` / `published` / `description` / `tags` / `category` / `image` / `imageColor` / `draft` / `pinned`）——展开成正常控件。`image` 是 `GET /api/images` 出来的下拉，不让手打路径。`imageColor` 用原生 `<input type="color">` + 十六进制文本框**并存**，因为要能精确回填手调过的值；以后接 `ROADMAP.md` B 那条自动取色时，也只能当"建议值"填进去，不许覆盖你已经手调好的。
- **偶尔改的 12 项**（`updated` / `aiSummary` / `aiPolished` / `lang` / `author` / `sourceLink` / `licenseName` / `licenseUrl` / `comment` / `password` / `passwordHint` / `pinnedOrder`）——收在"更多设置"里，但**必须逐条渲染出来**，否则就是重犯 §2 的错。
- **绝不碰的 4 项**（`prevTitle` `prevSlug` `nextTitle` `nextSlug`）——schema 注释写着 `For internal use`，是构建时算的。界面上不出现，存盘时原样保留。

9 + 12 + 4 = 25，正好是 schema 的全部字段。加字段时这个和数要跟着变，别漏。

预览用简版渲染（标题/段落/列表/代码/引用/链接/图片），只求"看得出排版崩没崩"，不追平 Astro 的最终样式。真要看线上效果，界面给一个"跑 `astro dev` 并打开 4321"的按钮。

---

## 7. 验收标准（跑完这 7 条才算做完）

1. 启动 → 列表里是现有的 3 篇（`hello-world` / `how-this-blog-works` / `how-to-write-and-publish`），标题、日期、置顶态和文件里一致。
2. 新建一篇 → 保存 → 文件真的出现在 `src/content/posts/`，frontmatter 25 个键该有的都在。
3. **回归门禁**：打开 `hello-world.md`，只改正文一个字，保存 → `git diff` 里 frontmatter 必须**一行为都不动**。这条专打上游丢字段的问题，不过就不算做完。
4. 部署 → 每一步日志有退出码 → `https://darknight.website` 能取到新内容 → IndexNow 返回 200 或 202。
5. 手动造一个脏树（改一个文件不提交）→ 点部署必须被阻断并给三个选项，而不是直接开始构建。
6. 删掉 `dist/.blog-studio-build.json`（或手动 `astro build` 一次造出没有标记的 `dist/`）→ 点快路径必须被拒并说明原因，自动转完整构建。这条验证 §5.4 的判断不是摆设。
7. 关掉服务，`blog-studio/` 里除 `.md` 文档、`src/`、`web/`、`test/` 外没有别的东西，`node_modules` 一个不装。

---

## 8. 风险清单

| 风险 | 怎么办 |
|---|---|
| wrangler OAuth 过期，报错看不懂 | §5.6 先 `whoami` |
| 两个会话同时动仓库，甚至改写历史（今天真实发生过：4 个 sha 全部失效） | §5.3 脏树门禁 + 处处现拿 HEAD + 不缓存 sha；工具绝不自动 commit |
| `dist/` 存在但内容是旧的（今天实测撞上一次） | §5.4 构建标记 `dist/.blog-studio-build.json`，对不上就退回完整构建 |
| 自己写的 YAML 子集解析不了某种输入 | §5.2 round-trip 校验兜底：解析不了就拒写，绝不"猜着写" |
| 端口 4323 被上游 Post Studio 占 | 固定 4324，启动前先探测占用并报错，不静默换端口（换了就找不到界面） |
| 中文路径 + GBK | `spawn` 不走 shell；所有日志输出用 UTF-8 |
| 浏览器缓存了旧的前端 | HTML 响应带 `Cache-Control: no-store`，从服务端解决 |
| Pages 部署成功但域名访问到的还是旧版，看着像失败 | 校验**不打域名**，改打 wrangler 每次部署输出的**本次部署 URL**（Pages 给每次部署独立 URL，不经域名那层缓存）。域名那条只做"公网也通了"的二次确认，界面写清两者可能差几秒。**待核项已核（2026-11-03 第一次真部署）**：真实形态是 `https://<8 位 hex>.<项目别名>.pages.dev`，点分隔不是短横线；结论在 `BLOG-FACTS.md` §4 |

---

## 9. 我打算怎么开工（批准后）

一次做完，不切小步——文件少、接口简单，切成 8 个任务只会让上下文反复重建。顺序：解析/序列化层 → 读接口 → 写接口 → 前端 → 构建部署 → 第 7 节那 7 条验收。

解析层先写，因为 §5.2 那个 round-trip 校验是其余一切的前提。

有 `node --test` 回归（内置 runner，零依赖），覆盖 round-trip 门禁、YAML 子集边界、路径越界、`safeHref`、快路径门禁矩阵。**但第 7 节那 7 条人工验收才是完成定义**——测试绿不等于做完，真实部署和界面行为只有跑一遍才算数。
