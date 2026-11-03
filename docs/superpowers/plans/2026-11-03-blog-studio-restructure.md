# blog-studio 目录重构 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `server.mjs`（1510 行）和 `web/index.html`（1211 行）拆成按功能域垂直切片的目录结构，功能一个不减，为 `ROADMAP.md` 那 8 条待加功能留出明确归属位置。

**Architecture:** 纯 Node ESM，零 npm 依赖、无构建步骤。后端按功能域切（`content/` `posts/` `deploy/` `repo/` `media/` `editor/` `http/` `shared/`），依赖方向单向：routes → service → 基础设施。前端用原生 `<script type="module">`，新增一个受限静态服务。

**Tech Stack:** Node v24.21.0（PATH 上那个，`D:\NodeJS\node.exe`）、`node:http` / `node:fs` / `node:child_process`、内置 `node:test` + `node:assert/strict`、原生 ESM、无框架。

**Spec:** `docs/superpowers/specs/2026-11-03-blog-studio-restructure-design.md` —— 本计划逐节实现它，两份文件一起读。

---

## Global Constraints

每个任务的隐含要求，违反任何一条就是做错：

- 零 npm 依赖。本文件夹**永不**出现 `node_modules`、`package.json`、`package-lock.json`。不装 TypeScript、不引框架、不引打包器。
- 全程在 `dev` 分支。`main` 不动。
- 任何写博客文件的动作，必须先过 round-trip 键检查（AGENTS.md 硬规则 1）。这条逻辑本身不许在重构中被削弱。
- 删除永远是移到 `src/content/posts/_quarantine/`，不给"真删"按钮（硬规则 2）。
- 绝不自动 commit **博客仓库**。本仓库（blog-studio）的提交按文件名逐个 `git add`，不用 `git add -A`。
- frontmatter 解析只支持已写明子集（标量 / 带引号字符串 / 布尔 / 单行数组 / `YYYY-MM-DD`）。解析不了就进 `doc.bad` 让调用方拒写，**绝不猜着写**（硬规则 6）。
- `spawn` 一律 `shell: false` + 参数数组 + `process.execPath`。漏掉 `process.execPath` 在 Windows 上报 `EFTYPE` + 退出码 `-1`，会被误认成"登录态坏了"（BLOG-FACTS §3）。
- 带 `file` 参数的接口共用同一个路径校验：拼绝对路径 → `realpath` → 断言仍在 `BLOG_ROOT` 内（硬规则 7）。
- 端口固定 4324，占用即报错退出，**不许静默换端口**。
- 前端每个响应带 `Cache-Control: no-store`，改完刷新即生效不重启。
- 不缓存 commit sha，每次操作现拿 HEAD。
- 测试命令是 `node --test`（仓库根目录，自动发现）。**`node --test test/` 在本机实测失败**，别写进文档。
- 测试只读 `blog/` 的真文章，**绝不写**。要写的用例一律在 `os.tmpdir()` 造临时目录。
- 依赖方向四条规则（spec §3）：`routes` 不出现 `fs`/`spawn`/`git`；`service` 不 import `node:http`；`content/` 不 import 博客路径；`shared/` 只放"≥2 个域用且无业务语义"的东西。

**搬迁总原则：** 逐个模块抽出来，旧 `server.mjs` 当场改成 import——**每次提交后工具都必须能启动、能打开界面**。禁止"先把文件全 mv 完再统一改 import"的大爆炸式搬家。

**每个任务里的 commit 数按搬动量分档**（spec §12 说"先纯移动、后改引用"分两个 commit，但没给阈值；小模块硬拆两个 commit 只会造出一个"新文件没被任何地方 import"的中间态，那正是本计划要避免的孤儿文件。这里定死阈值）：

- **搬动 > 150 行 → 拆两个 commit。** 只有 **Task 2**（`server.mjs:82-455`，374 行）和 **Task 9**（`1060-1405`，346 行）进这一档。第一个 commit 只 `cp` 出模块 + 在新文件头加 `export`，`server.mjs` 一行不动（此时工具仍从旧文件跑，行为完全不变）；第二个 commit 才删旧代码、加 import。
- **≤ 150 行 → 一个 commit**，搬代码和改引用同时做完，中间态不允许存在。
- 两个 commit 都要落在"工具能起、`node --test` 全绿"之后。做不到就别提交——先修。

---

## 文件结构（最终态）

```
blog-studio/
├── server.mjs                          薄启动器（3 行）
├── src/
│   ├── config.mjs   main.mjs
│   ├── content/     codec.mjs frontmatter.mjs roundtrip.mjs atomic-write.mjs
│   ├── posts/       schema.mjs service.mjs errors.mjs routes.mjs
│   ├── deploy/      steps.mjs build-mark.mjs runner.mjs lock.mjs pipeline.mjs routes.mjs
│   ├── repo/        git.mjs service.mjs routes.mjs
│   ├── media/       images.mjs routes.mjs
│   ├── editor/      find-code.mjs routes.mjs
│   ├── http/        server.mjs respond.mjs static.mjs
│   └── shared/      paths.mjs proc.mjs net.mjs
├── web/
│   ├── index.html
│   ├── css/         base.css layout.css components.css
│   └── js/          api.mjs state.mjs markdown.mjs form.mjs toast.mjs log.mjs gates.mjs boot.mjs
│                    panels/posts.mjs panels/editor.mjs panels/deploy.mjs panels/quarantine.mjs
└── test/            config.test.mjs frontmatter.test.mjs roundtrip.test.mjs paths.test.mjs
                     build-mark.test.mjs respond.test.mjs routes.test.mjs markdown.test.mjs
                     static.test.mjs
```

---

## 阶段一：后端

### Task 1: `src/config.mjs` 去顶层副作用

这是 spec §7 改动 3 的前半，必须第一个做——不做完，后面每个测试文件一 `import` 就碰磁盘、就可能被 `process.exit(1)` 干掉。

**Files:**
- Create: `src/config.mjs`
- Modify: `server.mjs:13-27`（删掉常量定义，改成 import）
- Test: `test/config.test.mjs`

**Interfaces:**
- Consumes: 无（这是第一个模块）
- Produces: `BLOG_ROOT` `POSTS_DIR` `QUARANTINE_DIR` `DIST_DIR` `BUILD_MARK` `PUBLIC_DIR` `WEB_DIR` `HOST` `PORT` `PAGES_PROJECT` `EXT_RE` —— 全部是纯常量，**import 它不产生任何磁盘 / 网络 / 进程副作用**。

- [x] **Step 1: 写失败的测试**

创建 `test/config.test.mjs`。这个测试的用意是"证明 import 安全"，所以断言的是**没有副作用**，不是常量值：

```js
import { test } from "node:test";
import assert from "node:assert/strict";

test("import config 不碰博客目录也能成功", async () => {
	// BLOG_ROOT 指向一个必然不存在的目录：现在的 server.mjs:16 会在这里 realpathSync 抛错
	const prev = process.env.BLOG_ROOT;
	process.env.BLOG_ROOT = "D:\\__blog_studio_config_probe_missing__";
	try {
		const mod = await import("../src/config.mjs");
		assert.equal(typeof mod.PORT, "number");
		assert.equal(mod.HOST, "127.0.0.1");
		assert.equal(mod.PAGES_PROJECT, "darknight");
		assert.equal(mod.BLOG_ROOT, "D:\\__blog_studio_config_probe_missing__");
	} finally {
		if (prev === undefined) delete process.env.BLOG_ROOT;
		else process.env.BLOG_ROOT = prev;
	}
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `node --test`
Expected: FAIL —— `Cannot find package` 之类的模块缺失错误（`src/config.mjs` 还不存在）。

- [x] **Step 3: 写 `src/config.mjs`**

从 `server.mjs:13-27` 原样搬常量，**关键差别是去掉 `fs.realpathSync`**（它挪到 Task 10 的 `preflight()`）：

```js
// src/config.mjs —— 纯常量。顶层不许有 fs / 网络 / spawn / process.exit。
// 校验博客目录存在是 main.mjs 的 preflight() 的活，不是这里的。
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_DIR = path.join(HERE, "..");
export const WEB_DIR = path.join(REPO_DIR, "web");

export const BLOG_ROOT = process.env.BLOG_ROOT || "D:\\服务器测试\\blog";
export const POSTS_DIR = path.join(BLOG_ROOT, "src", "content", "posts");
export const QUARANTINE_DIR = path.join(POSTS_DIR, "_quarantine");
export const DIST_DIR = path.join(BLOG_ROOT, "dist");
export const BUILD_MARK = path.join(DIST_DIR, ".blog-studio-build.json");
export const PUBLIC_DIR = path.join(BLOG_ROOT, "public");

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.BLOG_STUDIO_PORT || 4324);
export const PAGES_PROJECT = "darknight";
export const EXT_RE = /\.(md|mdx)$/i;
```

- [x] **Step 4: 让 `server.mjs` 用它**

删掉 `server.mjs:13-27` 那段常量，在 import 区末尾加：

```js
import {
	BLOG_ROOT, POSTS_DIR, QUARANTINE_DIR, DIST_DIR, BUILD_MARK, PUBLIC_DIR,
	WEB_DIR, HOST, PORT, PAGES_PROJECT, EXT_RE,
} from "./src/config.mjs";
```

注意：`server.mjs:16` 原本是 `fs.realpathSync(...)`，现在不 realpath 了。**这一摘就留下了一个洞**——`resolvePost` 里 `inside(BLOG_ROOT, target)` 的根变成未规范化的值，而目标是 realpath 过的，`BLOG_ROOT` 是符号链接时会误判越界。补法在 **Task 5**（`paths.mjs` 里惰性 realpath 一次），因为那才是唯一做这个比较的地方；`POSTS_DIR` 的启动存在性检查（`server.mjs:1497`）本来就不依赖规范化，留在 Task 10 的 `preflight()`。本任务只要工具还能起、`node --test` 还绿就行。

- [x] **Step 5: 跑测试 + 手工确认工具还能起**

Run: `node --test`
Expected: PASS（1 test）

Run: `node server.mjs` （后台起，或另开一个 shell）
Expected: 打印 `blog-studio  http://127.0.0.1:4324` 和四行状态，浏览器打开能列出 3 篇文章。

- [x] **Step 6: 提交**

```bash
git add src/config.mjs test/config.test.mjs server.mjs
git commit -m "refactor: 抽出纯常量 config，去掉 import 即碰磁盘的顶层副作用"
```

---

### Task 2: 抽出 `src/content/frontmatter.mjs`

`server.mjs:82-455` 那 374 行是本项目的心脏（AGENTS.md 硬规则 1 说的"本项目存在的理由"）。先整体搬成纯函数模块，**不改任何逻辑**，下一步才有东西可测。

**Files:**
- Create: `src/content/frontmatter.mjs`
- Modify: `server.mjs`（删 82-455，改成 import）
- Test: `test/frontmatter.test.mjs`

**Interfaces:**
- Consumes: `src/config.mjs`（**不用**——本模块不许知道任何博客路径，spec §3 规则 3）
- Produces:
  - `parse(text) → { eol, hasFrontmatter, entries:[{key,value,line}], keys:Set, body, bad:[{line,text}] }`（原 `parseDoc`，**不抛异常**）
  - `serialize(entries, body, eol) → string`（原 `entriesToText`）
  - `decodeValue(raw)`、`isEmptyValue(v)`、`sameValue(a,b)`、`scalarToText(def,value,original)`、`normalizeIncoming(def,raw)`、`decodeComparable(v)`
  - 常量 `DATE_RE`
  - **不导出**（没有外部调用者，导出就是死代码）：`unquote` `needsQuote` `quoteString` `normalizeForCompare` `docEndsHere` `decodeInlineItem` `splitListItems` 和常量 `KEY_LINE_RE` `NUMBER_RE` `UNSUPPORTED_START`。执行本任务时按 spec §2"不写没人调用的代码"收窄了原计划的导出清单——`server.mjs` 接线后真正引用的是 8 个（`parse` `serialize` `isEmptyValue` `sameValue` `scalarToText` `normalizeIncoming` `decodeComparable` `DATE_RE`），`decodeValue` 的调用者是 `test/frontmatter.test.mjs`。

- [x] **Step 1: 写失败的测试**

创建 `test/frontmatter.test.mjs`。这一批用例钉的是"解析子集的边界"（硬规则 6），重构中最容易被"顺手支持一下"悄悄改掉：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, serialize, decodeValue } from "../src/content/frontmatter.mjs";

test("空改动逐字节还原：parse 后 serialize 必须等于原文", () => {
	const src = '---\ntitle: "你好"\ndraft: false\ntags: [a, b]\npublished: 2026-11-03\n---\n\n正文。\n';
	const doc = parse(src);
	assert.equal(doc.bad.length, 0);
	assert.equal(serialize(doc.entries, doc.body, doc.eol), src);
});

test("多行字符串 | 必须进 bad，不许猜着解析", () => {
	const doc = parse('---\nbody: |\n  第一行\n  第二行\n---\n\nx\n');
	assert.ok(doc.bad.length > 0, "解析不了的结构必须被记进 bad");
});

test("锚点 & 与别名 * 必须进 bad", () => {
	assert.ok(parse("---\na: &anchor 1\n---\n\nx\n").bad.length > 0);
	assert.ok(parse("---\nb: *anchor\n---\n\nx\n").bad.length > 0);
});

test("重复键必须进 bad", () => {
	const doc = parse('---\ntitle: A\ntitle: B\n---\n\nx\n');
	assert.ok(doc.bad.some((b) => /重复/.test(b.text)));
});

test("frontmatter 未闭合必须进 bad", () => {
	assert.ok(parse("---\ntitle: A\n\n正文\n").bad.length > 0);
});

test("CRLF 文件还原后仍是 CRLF", () => {
	const src = "---\r\ntitle: A\r\n---\r\n\r\n正文\r\n";
	const doc = parse(src);
	assert.equal(doc.eol, "\r\n");
	assert.equal(serialize(doc.entries, doc.body, doc.eol), src);
});

test("单行数组与带引号字符串能正确解码", () => {
	const doc = parse('---\ntags: ["a, b", c]\n---\n\nx\n');
	assert.deepEqual(doc.entries[0].value, ["a, b", "c"]);
});

test("decodeValue 对布尔 / 数字 / 日期的判断", () => {
	assert.equal(decodeValue("true").value, true);
	assert.equal(decodeValue("2026-11-03").value, "2026-11-03");
	assert.equal(decodeValue("null").value, null);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `node --test test/frontmatter.test.mjs` 不行就用 `node --test`
Expected: FAIL —— 模块 `src/content/frontmatter.mjs` 不存在。

- [x] **Step 3: 搬代码**

把 `server.mjs:82-455` 整段复制进 `src/content/frontmatter.mjs`，然后：
- 删掉分节注释墙 `// ---...--- 2. frontmatter ...`；
- 每个函数前加 `export`；
- **把 `applyFields` 和 `roundTripCheck` 留在 `server.mjs` 里别搬**——`applyFields` 读 `FIELD_MAP` / `FIELD_INDEX`（模块级常量），Task 3 才处理这个耦合；`roundTripCheck` 归 `roundtrip.mjs`，Task 4 搬。
- 搬过来的函数里凡是引用 `FIELD_MAP` / `FIELD_INDEX` 的（只有 `applyFields`，已留下）不用管。

文件头写：

```js
// frontmatter 的 YAML 子集：只支持标量 / 带引号字符串 / 布尔 / 单行数组 / YYYY-MM-DD。
// 解析不了的结构进 doc.bad 交给调用方拒写，绝不猜。
```

- [x] **Step 4: 让 `server.mjs` 用它**

删掉搬走的那些函数，在 import 区加：

```js
import {
	parse as parseDoc, serialize as entriesToText,
	isEmptyValue, sameValue, scalarToText, normalizeIncoming, decodeComparable, DATE_RE,
} from "./src/content/frontmatter.mjs";
```

`applyFields` 内部调用的 `entriesToText` / `parseDoc` 名字靠上面的 `as` 对上了，函数体一行都不用改。

- [x] **Step 5: 跑测试 + 起服务**

Run: `node --test`
Expected: PASS —— Task 1 的 1 个 + 本任务 8 个。

Run: `node server.mjs`，浏览器打开 `http://127.0.0.1:4324`，点开 `hello-world`，**不改任何东西直接点保存**。
Expected: 保存成功，界面显示"键数 25"（或该篇实际键数）。

- [x] **Step 6: 提交（本任务搬 374 行，按 Global Constraints 的阈值拆成两个 commit）**

```bash
# commit 1：只加新模块和它的测试，server.mjs 一行没动，工具仍从旧文件跑
git add src/content/frontmatter.mjs test/frontmatter.test.mjs
git commit -m "refactor: 新增 frontmatter YAML 子集模块（暂不接线）"

# commit 2：删旧代码 + 改 import，这一步才是"引用变了"
git add server.mjs
git commit -m "refactor: server.mjs 改用 frontmatter 模块，删掉原地副本"
```

两个 commit 都要在 `node --test` 全绿、`node server.mjs` 起得来之后才落。commit 1 之后工具行为**必须和搬之前逐字节一致**（旧代码还在原地），这就是"先纯移动"这个回退点的意义。

---

### Task 3: codec 契约 + schema 注入（spec §7 改动 1）

本任务是全计划唯一改后端**逻辑**的地方之一，但行为必须不变。

**Files:**
- Create: `src/content/codec.mjs`
- Modify: `server.mjs`（`applyFields` → `applyFields(doc, data, body, ctx)`）
- Test: `test/roundtrip.test.mjs`（新建，Task 4 补门禁用例）

**Interfaces:**
- Consumes: `src/content/frontmatter.mjs` 的 `parse` / `serialize` / `scalarToText` / `normalizeIncoming` / `isEmptyValue` / `sameValue`
- Produces:
  - `applyFields(doc, data, body, ctx) → { text, entries, cleared, problems }`，其中 `ctx = { fields: [...], byKey: Map, index: Map }`
  - `src/content/codec.mjs` 用一段**注释**把 codec 契约钉死（四件事：`parse` / `apply` / `serialize` / `guard`）。**本任务不建工厂函数**——spec §2 明令"不写没人调用的代码"，现在只有 frontmatter 这一种格式，`createCodec` 建了没人调，等 A2 真动手时再抽。

- [x] **Step 1: 写失败的测试**

创建 `test/roundtrip.test.mjs`，先用**真文章**钉住"空改动不掉键"这个核心不变量：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { POSTS_DIR } from "../src/config.mjs";
import { parse } from "../src/content/frontmatter.mjs";
import { applyFields } from "../src/content/codec.mjs";
import { FIELDS } from "../src/posts/schema.mjs";

const byKey = new Map(FIELDS.map((f) => [f.key, f]));
const index = new Map(FIELDS.map((f, i) => [f.key, i]));
const ctx = { fields: FIELDS, byKey, index };

// 用 config 的 POSTS_DIR，不要写死路径——换机器时只要设 BLOG_ROOT，测试跟着走
const files = fs.existsSync(POSTS_DIR)
	? fs.readdirSync(POSTS_DIR).filter((f) => /\.(md|mdx)$/i.test(f))
	: [];

test("真文章：空改动保存后 frontmatter 一行为都不动", { skip: files.length ? false : `找不到 ${POSTS_DIR}，跳过` }, () => {
	for (const f of files) {
		const before = fs.readFileSync(path.join(POSTS_DIR, f), "utf8");
		const doc = parse(before);
		assert.equal(doc.bad.length, 0, `${f} 有本工具解析不了的结构`);
		const r = applyFields(doc, {}, doc.body, ctx);
		assert.deepEqual(r.problems, [], `${f} 有空改动却序列化不了的值`);
		assert.deepEqual(r.cleared, [], `${f} 空改动不该清掉任何键`);
		assert.equal(r.text, before, `${f} 空改动后文本变了`);
	}
});
```

**若这个用例在真文章上失败**：不要放宽断言、不要改测试让它绿。那说明现状就有逐字节差异，是一个新事实——按 AGENTS.md 最后一条，连同实测日期写回 `BLOG-FACTS.md`，并把它变成 `SPEC.md` §7 的新验收项，然后再继续。

- [x] **Step 2: 跑测试确认失败**

Run: `node --test`
Expected: FAIL —— `src/content/codec.mjs` 与 `src/posts/schema.mjs` 不存在。

- [x] **Step 3: 建 `src/posts/schema.mjs`**

把 `server.mjs:34-75` 那 42 行字段表整段搬过去，加 `export`，并把 `FIELD_MAP` / `FIELD_INDEX` 一起导出（它们本来就是这张表的派生物，属于同一个域）：

```js
// src/content.config.ts 的 25 个字段，一个不多一个不少。
// tier: core(常改 9) / more(偶尔 12) / internal(绝不碰 4)。加字段时这个和数要跟着变。
export const FIELDS = [ /* 原 server.mjs:34-73 内容 */ ];
export const FIELD_MAP = new Map(FIELDS.map((f) => [f.key, f]));
export const FIELD_INDEX = new Map(FIELDS.map((f, i) => [f.key, i]));
```

- [x] **Step 4: 建 `src/content/codec.mjs`，把 `applyFields` 搬进来并注入 schema**

从 `server.mjs:361-411` 搬 `applyFields`，三处引用改成走 `ctx`：

```js
// codec 契约（四件事，A2 固定页与 E 配置表单将来复用这一层，靠 ctx 挂不同的字段表）：
//   parse(text)                  → { entries, keys, body, bad, eol }   解析不了进 bad，不抛
//   apply(doc, data, body, ctx)  → { text, entries, cleared, problems }
//   serialize(entries, body, eol) → text
//   guard(before, after)         → { ok, reason?, detail? }
// ctx = { fields, byKey, index }
// 现在只有 frontmatter 一个实现；等 A2 真动手要第二种格式时再抽工厂，现在抽了没人调。
import { parse, serialize, scalarToText, normalizeIncoming, isEmptyValue, sameValue } from "./frontmatter.mjs";

/** 把表单值合进磁盘上那份：没动的键原样带走，动过的键重新编码。
 *  ctx = { fields, byKey, index } —— schema 是参数不是全局，A2 固定页和 E 配置表单靠这个挂钩子。 */
export function applyFields(doc, data, body, ctx) {
	const { fields, byKey, index } = ctx;
	// …… 原函数体，仅把 FIELD_MAP.get(e.key) 换成 byKey.get(e.key)，
	//     FIELD_INDEX 换成 index，FIELDS 换成 fields。其余分支一字不改。
}
```

- [x] **Step 5: 改 `server.mjs` 的调用点**

`server.mjs:879` 改成传 ctx；文件顶部 import `schema`：

```js
import { FIELDS, FIELD_MAP, FIELD_INDEX } from "./src/posts/schema.mjs";
import { applyFields } from "./src/content/codec.mjs";

const POST_CTX = { fields: FIELDS, byKey: FIELD_MAP, index: FIELD_INDEX };

// apiSavePost 里 server.mjs:879 那一行改成：
const result = applyFields(doc, data, body, POST_CTX);
```

`POST_CTX` 是模块级常量，只在这一次构造——它是参数注入的落点，不是新的全局状态（值全部来自 `schema.mjs` 的派生物，且永不改写）。

`applyFields` 内部原来读的 `FIELD_MAP` / `FIELD_INDEX` / `FIELDS`（`server.mjs:369`、`392`、`404`）改读 `ctx` 的三个字段。其余引用点（`apiPost` 的 `759`/`774`、`apiNewPost` 的 `936`/`952`、`apiFields` 的 `1404`、启动横幅的 `1509`）**不用改**——它们本来就在 `server.mjs`，import 进来就能直接用。

- [x] **Step 6: 跑测试 + 起服务**

Run: `node --test`
Expected: PASS —— 含真文章那 3 篇的逐字节还原。

Run: `node server.mjs`，打开 `hello-world`，只改正文一个字，保存。
Run（在博客仓库里）: `git -C "D:/服务器测试/blog" diff -- src/content/posts/hello-world.md`
Expected: diff 里**只有正文那一行**，frontmatter 零改动。这就是 `SPEC.md` §7 第 3 条，提前跑一遍。

- [x] **Step 7: 提交**

```bash
git add src/posts/schema.mjs src/content/codec.mjs test/roundtrip.test.mjs server.mjs
git commit -m "refactor: schema 从全局常量改为注入参数，为固定页/配置表单复用 codec 铺路"
```

---

### Task 4: `src/content/roundtrip.mjs` + `atomic-write.mjs`

**Files:**
- Create: `src/content/roundtrip.mjs`, `src/content/atomic-write.mjs`
- Modify: `server.mjs`（删 `roundTripCheck` 414-449、`writeAtomically` 835-847）
- Test: `test/roundtrip.test.mjs`（追加）

**Interfaces:**
- Consumes: `frontmatter.mjs` 的 `parse` / `sameValue` / `decodeComparable`
- Produces:
  - `guard(before, after) → { ok:true, keys } | { ok:false, reason, detail }`（原 `roundTripCheck`，签名不变，只改名）
  - `writeAtomically(absPath, text) → void`（原样）
  - 调用方直接从 `content/roundtrip.mjs` import `guard`。**`codec.mjs` 不做再导出、不做工厂**——契约注释已经在 Task 3 写进 `codec.mjs` 头部，那一份是文档不是代码。

- [x] **Step 1: 写失败的测试（追加到 `test/roundtrip.test.mjs`）**

```js
import { guard } from "../src/content/roundtrip.mjs";

test("门禁：写出后少一个键必须拒", () => {
	const before = parse('---\ntitle: A\nimageColor: "#1b2340"\n---\n\nx\n');
	const forged = { entries: before.entries.slice(1), cleared: [], text: "---\ntitle: A\n---\n\nx\n" };
	const g = guard(before, forged);
	assert.equal(g.ok, false);
	assert.match(g.reason, /丢掉这些键/);
	assert.deepEqual(g.detail, ["imageColor: 载入时有、写出后没有"]);
});

test("门禁：主动清空且已登记在 cleared 里，允许掉键", () => {
	const before = parse('---\ntitle: A\naiSummary: 旧摘要\n---\n\nx\n');
	const after = { entries: [{ key: "title", value: "A", line: 'title: A' }], cleared: ["aiSummary"], text: "---\ntitle: A\n---\n\nx\n" };
	assert.equal(guard(before, after).ok, true);
});

test("门禁：新增键必须能原样读回", () => {
	const before = parse('---\ntitle: A\n---\n\nx\n');
	const after = {
		entries: [
			{ key: "title", value: "A", line: "title: A" },
			{ key: "aiSummary", value: "新摘要", line: "aiSummary: 新摘要" },
		],
		cleared: [],
		text: "---\ntitle: A\naiSummary: 新摘要\n---\n\nx\n",
	};
	assert.equal(guard(before, after).ok, true);
});

test("门禁：写出的值和读回的值不一致必须拒", () => {
	const before = parse('---\ntags: [a, b]\n---\n\nx\n');
	const after = { entries: [{ key: "tags", value: ["a", "b"], line: "tags: [a, b" }], cleared: [], text: "---\ntags: [a, b\n---\n\nx\n" };
	const g = guard(before, after);
	assert.equal(g.ok, false);
	assert.match(g.reason, /解析不回去|不一致/);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `node --test`
Expected: FAIL —— `src/content/roundtrip.mjs` 不存在。

- [x] **Step 3: 建 `roundtrip.mjs`**

搬 `server.mjs:414-449`，改名 `roundTripCheck` → `guard`，函数体零改动。它内部调 `parseDoc`，改成 `parse`。

- [x] **Step 4: 建 `atomic-write.mjs`**

搬 `server.mjs:835-847` 原样，加 `export`。临时文件名 `.blog-studio-tmp-${process.pid}` 这条约定不许改——它靠 `path.dirname(abs)` 落在目标同目录，跨盘 rename 会 EXDEV。

- [x] **Step 5: 把 `server.mjs` 的调用点改名**

`roundTripCheck(...)` 的三处调用（`server.mjs:884`、`966`）改成 `guard(...)`，`writeAtomically` 改成从 `content/atomic-write.mjs` import：

```js
import { guard } from "./src/content/roundtrip.mjs";
import { writeAtomically } from "./src/content/atomic-write.mjs";
```

**`server.mjs:966` 那句 `guard({ entries: [], keys: new Set(), bad: [] }, result)` 是刻意用"空前身"自检新文件，照搬保留，不许"顺手规范化"。**

- [x] **Step 6: 跑测试 + 起服务**

Run: `node --test` → Expected: PASS（Task 2/3/4 全部用例）
Run: `node server.mjs` → 打开界面、新建一篇测试文章再下架移回，确认写盘路径没坏。

- [x] **Step 7: 提交**

```bash
git add src/content/roundtrip.mjs src/content/atomic-write.mjs test/roundtrip.test.mjs server.mjs
git commit -m "refactor: round-trip 门禁与原子写盘独立成模块"
```

---

### Task 5: `src/shared/`（paths / proc / net）

**Files:**
- Create: `src/shared/paths.mjs`, `src/shared/proc.mjs`, `src/shared/net.mjs`
- Modify: `server.mjs`（删 460-516、522-605、1388-1401）
- Test: `test/paths.test.mjs`

**Interfaces:**
- Consumes: `src/config.mjs`
- Produces:
  - `paths`: `inside(rootDir, target)`、`resolvePost(file)`、`resolveAny(file)`、`realExisting(abs,msg)`、`repoRel(absPath)`、`slugFromName(name)`、`validSlug(slug)`
  - `proc`: `binEntry(pkg)`、`childEnv()`、`runOnce(cmd,args,opts)`、`git(...args)`、`gitHead()`、`gitPorcelain()`、`gitBranch()`
  - `net`: `portBusy(port)`
- 依赖规则 4 的落点：这三个是**唯一**允许进 `shared/` 的东西（被 ≥2 个域用 + 无业务语义）。

- [x] **Step 1: 写失败的测试**

创建 `test/paths.test.mjs`。硬规则 7 说 `/api/open` 是任意外部命令执行的口子，这几个用例就是它的防线：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { inside } from "../src/shared/paths.mjs";

const ROOT = path.resolve("D:\\服务器测试\\blog");

test("inside：根目录内为真", () => {
	assert.equal(inside(ROOT, path.join(ROOT, "src", "content", "posts", "a.md")), true);
});

test("inside：.. 越界为假", () => {
	assert.equal(inside(ROOT, path.resolve(ROOT, "..", "etc", "passwd")), false);
});

test("inside：另一个盘的绝对路径为假", () => {
	assert.equal(inside(ROOT, "C:\\Windows\\System32\\config\\sam"), false);
});

test("inside：根目录自身算在内（realpath 后相等）", () => {
	assert.equal(inside(ROOT, ROOT), true);
});

test("inside：前缀同名兄弟目录不算在内", () => {
	// D:\服务器测试\blog-evil 以 blog 开头但不是 blog 的子目录，靠分隔符判断堵掉
	assert.equal(inside(ROOT, path.resolve(ROOT + "-evil", "x.md")), false);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `node --test`
Expected: FAIL —— `src/shared/paths.mjs` 不存在。

- [x] **Step 3: 搬 `paths.mjs`**

搬 `server.mjs:460-516` 全部 7 个函数，原样加 `export`。`inside` 的实现（`460-463`）本来就是 `path.relative` 判法，`..` 和同名兄弟目录都盖得住——**别改它**，测试只是把它的行为钉住。

**但有一处必须补，这是 Task 1 埋下的洞**：重构前 `server.mjs:16` 对 `BLOG_ROOT` 做过一次 `realpathSync`，Task 1 把它摘掉后，`resolvePost` 里 `inside(BLOG_ROOT, target)` 变成"未规范化的根 vs 已 realpath 的目标"——用户把 `BLOG_ROOT` 设成符号链接时，`path.relative` 会算出越界，正常文件反而被 403。修法是在 `paths.mjs` 里**惰性**拿一次规范值，config 保持纯净：

```js
let blogRootReal = null;
/** 只在第一次校验时 realpath，不在模块顶层碰磁盘——config  purity 是 spec §7 改动 3 的前提 */
function root() {
	return (blogRootReal ??= fs.realpathSync(BLOG_ROOT));
}
```

然后把 `resolvePost` / `resolveAny` 里的 `inside(BLOG_ROOT, …)` 和 `path.resolve(base, …)` 换成走 `root()`。**测试仍然直接测 `inside(root, target)` 这个纯函数**（不碰磁盘），realpath 只在集成路径上生效。

- [x] **Step 4: 搬 `proc.mjs`**

搬 `server.mjs:522-605`。`binEntry` 里那条 `process.execPath` 相关的坑要在文件头写清（这是踩过的）：

```js
// spawn 必须用 process.execPath + 入口 js 的绝对路径。
// 直接 spawn blog/node_modules/.bin/<pkg> 在 Windows 上 ENOENT（那是 POSIX shim 脚本）；
// 少了 process.execPath 会报 EFTYPE + 退出码 -1，长得像"wrangler 登录态坏了"，其实是没起进程。
```

`runOnce` 返回的 `{ code, stdout, stderr, spawnError }` 形状不许变——`server.mjs:1219` 靠 `spawnError` 区分"spawn 写错"和"真没登录"。

- [x] **Step 5: 搬 `net.mjs`**

搬 `server.mjs:1388-1401` 的 `portBusy`。

- [x] **Step 6: 改 `server.mjs` 引用并全量验证**

import 三个模块，删掉原函数。

Run: `node --test` → Expected: PASS
Run: `node server.mjs` → Expected: 正常起；浏览器打开列表、`GET http://127.0.0.1:4324/api/git/status` 返回 HEAD/branch/dirty。
Run: `curl -s "http://127.0.0.1:4324/api/post?file=../../etc/passwd"` → Expected: 403/404 类的 `OutsideRoot` 拒绝，**不是**读到仓库外文件。

- [x] **Step 7: 提交**

```bash
git add src/shared/paths.mjs src/shared/proc.mjs src/shared/net.mjs test/paths.test.mjs server.mjs
git commit -m "refactor: 路径校验 / 进程调用 / 端口探测收进 shared，越界行为钉进测试"
```

---

### Task 6: `src/http/respond.mjs`

**Files:**
- Create: `src/http/respond.mjs`
- Modify: `server.mjs`（删 611-665）
- Test: `test/respond.test.mjs`

**Interfaces:**
- Consumes: 无业务依赖，只用 `node:crypto`
- Produces: `apiError(status,message,extra)`、`sendJson(res,status,obj)`、`sseOpen(res)`、`sseSend(res,event)`、`readBody(req,limit)`、`sha256(buf)`、**`mapError(err) → { status, body }`**
- 同时把 `server.mjs:670-712` 的 `wordCount` / `postSummary` / `toDateString` / `listPostFiles` 归到 **Task 7 的 `posts/service.mjs`**（它们有业务语义，按规则 4 不许进 `shared/`）。本任务不动它们。

**`mapError` 是全局唯一的错误出口**，这是 spec §6 那条"service 只抛领域错误"能落实的关键。它只做结构判断，**不 import 任何领域错误类**——所以放在 HTTP 层而不是 `posts/errors.mjs`：

```js
/** service / 路径校验抛出来的一切，在这里变成 { status, body }。
 *  领域错误自带 toJSON()（形状由 posts/errors.mjs 保证）；
 *  apiError 造的 OutsideRoot / NotFound / 413 / 400 走下面那条分支，形状与重构前逐字一致。 */
export function mapError(err) {
	const status = err?.status || 500;
	if (typeof err?.toJSON === "function") return { status, body: err.toJSON() };
	return {
		status,
		body: { error: String(err?.message || err), ...(err?.extra ? { detail: err.extra } : {}) },
	};
}
```

**这条决定要记牢：路由处理函数里不写 `try/catch`，错误一律冒泡到 `http/server.mjs` 顶层那一个 `catch`。** 现状就是这么跑的（`server.mjs:1470-1482`，四个 `api*` 里没有一个自带 catch）。Task 8 会测它。

- [x] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiError, sha256, mapError } from "../src/http/respond.mjs";

test("apiError 带上 status 与 extra，供统一出口映射", () => {
	const e = apiError(422, "拒写", ["a: 载入时有、写出后没有"]);
	assert.equal(e.status, 422);
	assert.equal(e.message, "拒写");
	assert.deepEqual(e.extra, ["a: 载入时有、写出后没有"]);
});

test("sha256 对同一份字节给出同一串", () => {
	assert.equal(sha256(Buffer.from("abc")), sha256(Buffer.from("abc")));
	assert.notEqual(sha256(Buffer.from("abc")), sha256(Buffer.from("abd")));
});

test("mapError 对 apiError 造的错保持 { error, detail } 形状（OutsideRoot / NotFound 靠它）", () => {
	// 文案取自 server.mjs:471，措辞不许在重构中改写——它是给人看的
	const { status, body } = mapError(apiError(403, "路径越出了博客仓库"));
	assert.equal(status, 403);
	assert.deepEqual(body, { error: "路径越出了博客仓库" });
	const b = mapError(apiError(413, "请求体过大", ["a"]));
	assert.deepEqual(b.body, { error: "请求体过大", detail: ["a"] });
});

test("mapError 对没有 status 的错给 500", () => {
	assert.equal(mapError(new Error("炸了")).status, 500);
});
```

- [x] **Step 2: 跑测试确认失败** → Expected: FAIL，模块不存在。

- [x] **Step 3: 搬 `respond.mjs`**

搬 `server.mjs:611-665` 原样加 `export`。`sseSend` 里 `if (res.writableEnded) return;` 那句是防止部署中途客户端断开后继续写——保留。

- [x] **Step 4: 改引用 + 验证**

Run: `node --test` → PASS
Run: `node server.mjs` → 界面能开；点一次"演练（不动线上）"，SSE 日志正常滚出 `verdict`。

- [x] **Step 5: 提交**

```bash
git add src/http/respond.mjs test/respond.test.mjs server.mjs
git commit -m "refactor: JSON / SSE / 请求体读取抽成 http/respond"
```

---

### Task 7: `src/repo/` + `src/posts/service.mjs`

把"读接口 + 写接口"里属于业务的部分抽出来。这是最大的一次抽离（`server.mjs:679-712`、`747-829`、`835-1054`）。

**Files:**
- Create: `src/repo/git.mjs`, `src/repo/service.mjs`, `src/posts/service.mjs`, `src/posts/errors.mjs`
- Modify: `server.mjs`
- Test: 无新增（这些函数要碰磁盘/git，靠 Task 15 的 §7 人工验收；`mapError` 的形状测试已在 Task 6，领域错误的在 Task 8）

**关于 `repo/routes.mjs`：本任务不建。** Task 7 只把逻辑剥到 service，`server.mjs` 里的 `apiGitStatus` / `apiCommit` 先改成调 service 的两行壳；**建路由文件的动作和"接进路由表"的动作必须在同一个 commit 里**，否则会出现一个建好却没人 import 的文件。那一步是 Task 8。

**Interfaces:**
- Consumes: `shared/paths.mjs`、`shared/proc.mjs`、`content/codec.mjs`、`content/roundtrip.mjs`、`posts/schema.mjs`、`http/respond.mjs` 的 `sha256`
- Produces:
  - `repo/git.mjs`：从 `shared/proc.mjs` 再导出 `git` / `gitHead` / `gitPorcelain` / `gitBranch`，加 `commit(files, message)`（逐文件 `git add`，**不用 `git add -A`**）
  - `repo/service.mjs`：`status()` → `{ head, branch, dirty }`；`commitChanges(files, message)` → `{ ok, sha, files }`
  - `posts/service.mjs`：`list()`、`read(file)`、`save(payload)`、`create(payload)`、`quarantine(payload)`、`restore(payload)`、`listQuarantine()` —— 全部"纯对象进、纯对象出"，**不 import `node:http`、不拿 `res`**（规则 2）
  - `posts/errors.mjs`：`UnsupportedStructure` / `ConflictWrite` / `Unserializable` / `RoundTripFailed` / `ValidationError`，各带 `status` 与 `toJSON()`，形状见 spec §6 那张表。`OutsideRoot` / `NotFound` **不新建类**——`shared/paths.mjs` 里那几句 `throw apiError(403|404, …)`（`server.mjs:471-474`）已经自带 `.status`，直接走 `mapError` 的 `apiError` 分支。

- [x] **Step 1: 建 `posts/errors.mjs`**

```js
// 领域错误。service 只抛这些，routes 查表映射成 HTTP 状态码 + JSON 形状。
// 状态码与 detail 字段名必须和重构前一致，否则前端 savePost 的冲突/门禁分支会静默失效。
export class UnsupportedStructure extends Error {
	constructor(detail, contentHash) {
		super("frontmatter 里有这个工具解析不了的结构，拒写");
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail, contentHash });
	}
}
export class ConflictWrite extends Error {
	constructor(loadedHash, currentHash, current) {
		super("这个文件在你读它之后又被改过了，拒写");
		this.status = 409;
		this.toJSON = () => ({ error: this.message, conflict: true, loadedHash, currentHash, current });
	}
}
export class Unserializable extends Error {
	constructor(problems, contentHash) {
		super("有字段序列化不了，拒写");
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail: problems, contentHash });
	}
}
export class RoundTripFailed extends Error {
	constructor(gate, contentHash) {
		super(`round-trip 检查不通过：${gate.reason}`);
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail: gate.detail, contentHash });
	}
}
export class ValidationError extends Error {
	constructor(message) { super(message); this.status = 400; }
}
```

对照 `server.mjs:856-892` 逐个核过：422/409/422/422/400 和 `detail` / `conflict` / `loadedHash` / `currentHash` / `current` / `contentHash` 这些键名一个都不能变。

**`ValidationError` 和 `apiError(400, …)` 二选一，本计划选前者并要求统一**：service 层校验失败一律 `throw new ValidationError("title 不能为空")`（`server.mjs:876`），不再在 service 里造 `apiError`。`apiError` 只在 `shared/paths.mjs`（403/404/400）和 `readBody`（413/400）里继续用——那两处属于基础设施，不是业务校验。

- [x] **Step 2: 建 `repo/git.mjs` 和 `repo/service.mjs`**

`git.mjs` 从 `shared/proc.mjs` 再导出，加 `commit(files, message)`（把 `server.mjs:1019-1043` 的 `apiCommit` 里那段逐文件 add 的逻辑搬进来，去掉所有 `res`）。`service.mjs` 提供 `status()` 返回 `{ head, branch, dirty }`（对应 `apiGitStatus`，`server.mjs:802-829`）和 `commitChanges(files, message)`。

返回形状照 `server.mjs:802-829` 和 `1019-1043` 逐字对——前端 `loadGit()` 和提交对话框读的是 `head` / `branch` / `dirty` 这几个键名。这两个 service 建好后，`server.mjs` 里的 `apiGitStatus` / `apiCommit` 立刻改成 Task 7 Step 4 那种两行壳调它们，**本任务不建 `repo/routes.mjs`**。

- [x] **Step 3: 建 `posts/service.mjs`**

把 `postSummary` / `toDateString` / `wordCount` / `listPostFiles`（`server.mjs:670-712`）和 `apiSavePost` / `apiNewPost` / `apiQuarantine` / `apiRestore` / `apiQuarantineList` 的**函数体**搬进来，剥掉 `readBody` 和 `sendJson`：

```js
export async function save(payload) {
	const abs = resolvePost(payload.file);
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	const doc = parse(buf.toString("utf8"));
	if (doc.hasFrontmatter && doc.bad.length) {
		// 文案逐字照 server.mjs:857-859，行号 +1 是把 0-based 换成人看的 1-based
		throw new UnsupportedStructure(doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`), currentHash);
	}
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, postSummary(abs));
	}
	// …… 原逻辑：applyFields(doc, data, body, POST_CTX) → guard(doc, result) → writeAtomically
	//     最后 return { ok:true, file, contentHash:newHash, keysPreserved, cleared, changedKeys, addedKeys, summary }
}
```

`server.mjs:875` 那句 `typeof payload.data === "string" ? JSON.parse(payload.data) : payload.data || {}` 是**刻意兼容两种发法**（spec §6 明令保留），搬过去时不许"统一成一种"。

返回值字段名照 `server.mjs:900-909` 那份 JSON 一字不改——前端 `savePost` 读 `j.changedKeys` / `j.cleared` / `j.contentHash`。

- [x] **Step 4: `server.mjs` 的 handler 改成薄壳，错误一律冒泡**

每个 `api*` 只剩两行。**壳里不写 `try/catch`**——现状的四个写接口本来就靠顶层那一个 catch（`server.mjs:1470-1482`），把它改成调 Task 6 的 `mapError`，全项目就只剩一个错误出口：

```js
// 壳：读 body → 调 service → 发 200。失败就让它抛上去。
async function apiSavePost(req, res) {
	sendJson(res, 200, await postsService.save(await readBody(req)));
}

// 顶层 catch 改成（原来那段 status / extra / detail 的判断全搬进 mapError）：
catch (err) {
	const { status, body } = mapError(err);
	if (res.headersSent) {
		sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
		res.end();
		return;
	}
	sendJson(res, status, body);
	if (status === 500) console.error("[blog-studio]", err);
}
```

`res.headersSent` 那条分支是部署 SSE 中途出错时唯一的出路，**位置不能挪、条件不能省**——`mapError` 只管形状，不管这个。

- [x] **Step 5: 验证**

Run: `node --test` → PASS
Run: `node server.mjs` → 依次点：打开文章 / 改正文一个字保存 / 看 `git -C blog diff`（frontmatter 零改动）/ 新建一篇 / 下架 / 移回 / 删掉刚建的文件（用 `git -C blog` 查状态确认没留下垃圾）。

- [x] **Step 6: 提交**

```bash
git add src/repo src/posts/service.mjs src/posts/errors.mjs server.mjs
git commit -m "refactor: git 域与文章读写服务脱离 req/res，领域错误对齐 spec §6 映射表"
```

**执行时记下的三处偏差（都已核实，后面的任务按这个走）**：

1. 多建了一个 `src/repo/errors.mjs`，里面只有 `CommitFailed`。原 `apiCommit` 在 `git commit` 非 0 时发的是 500 + `{error, detail, files}` 三个键，`apiError` 的 extra 只能落进 `detail`，`files` 会丢——所以给它一个带 `toJSON()` 的领域错误，形状逐字保住。
2. spec §6 那张表没枚举到的 plain 拒绝（409 已存在、422 序列化不了/自检不过、403 越界、404 隔离区没这个文件）继续用 `apiError(status, msg, extra)`。它们 mapError 出来就是 `{error}` / `{error, detail}`，和重构前逐字一致；为每个再建一个类是空转。service 层的**业务校验**（400）仍按规则换成 `ValidationError`。
3. `POST_CTX` 从 `server.mjs` 搬进了 `src/posts/service.mjs`——它是 schema 的派生物，属于文章域；`server.mjs` 里已经没有 codec 调用，留着会成为没人用的死值。

---

### Task 8: 路由表落地（`posts/routes.mjs` + `repo/routes.mjs`）与错误映射测试

**Files:**
- Create: `src/posts/routes.mjs`, `src/repo/routes.mjs`
- Modify: `server.mjs`（`GET_ROUTES` / `POST_ROUTES` 改成合并各域路由表）
- Test: `test/routes.test.mjs`

**Interfaces:**
- Consumes: `posts/service.mjs`、`http/respond.mjs`（`sendJson` / `readBody` / `mapError`）、`repo/routes.mjs`
- Produces:
  - `GET = { "/api/posts", "/api/post", "/api/fields", "/api/quarantine" }`（四个键，逐字对 `server.mjs:1411-1418`）
  - `POST = { "/api/post", "/api/post/new", "/api/post/quarantine", "/api/post/restore" }`（四个键，对 `server.mjs:1420-1432`）

- [x] **Step 1: 写失败的测试**

两件事要钉：**端点一个都不能少**（拆分最容易漏的就是某条路由），和**领域错误的 JSON 形状不变**（前端 `savePost` 的冲突/门禁分支靠它）。映射表是"行为不变"的验收锚点：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { GET as postsGET, POST as postsPOST } from "../src/posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "../src/repo/routes.mjs";
import { mapError } from "../src/http/respond.mjs";
import { ConflictWrite, UnsupportedStructure, RoundTripFailed } from "../src/posts/errors.mjs";

test("路由表覆盖重构前那 6 个 GET / 5 个 posts+repo POST，一个不漏", () => {
	assert.deepEqual(Object.keys(postsGET).sort(), ["/api/fields", "/api/post", "/api/posts", "/api/quarantine"]);
	assert.deepEqual(Object.keys(postsPOST).sort(), [
		"/api/post", "/api/post/new", "/api/post/quarantine", "/api/post/restore",
	]);
	assert.deepEqual(Object.keys(repoGET), ["/api/git/status"]);
	assert.deepEqual(Object.keys(repoPOST), ["/api/git/commit"]);
});

test("ConflictWrite → 409 且保留 conflict/loadedHash/currentHash/current", () => {
	const e = new ConflictWrite("aaa", "bbb", { title: "T" });
	const { status, body } = mapError(e);
	assert.equal(status, 409);
	assert.equal(body.conflict, true);
	assert.equal(body.loadedHash, "aaa");
	assert.equal(body.currentHash, "bbb");
	assert.deepEqual(body.current, { title: "T" });
});

test("UnsupportedStructure → 422 且带 detail 与 contentHash", () => {
	const e = new UnsupportedStructure(["第 3 行：a: &x 1"], "ccc");
	const { status, body } = mapError(e);
	assert.equal(status, 422);
	assert.deepEqual(body.detail, ["第 3 行：a: &x 1"]);
	assert.equal(body.contentHash, "ccc");
});

test("RoundTripFailed → 422 且 error 里带 reason、detail 带差异", () => {
	const e = new RoundTripFailed({ ok: false, reason: "会丢掉这些键", detail: ["imageColor: 载入时有、写出后没有"] }, "ddd");
	const { status, body } = mapError(e);
	assert.equal(status, 422);
	assert.match(body.error, /round-trip 检查不通过：会丢掉这些键/);
	assert.deepEqual(body.detail, ["imageColor: 载入时有、写出后没有"]);
	assert.equal(body.contentHash, "ddd");
});

test("未知错误 → 500", () => {
	const { status } = mapError(new Error("炸了"));
	assert.equal(status, 500);
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `node --test`
Expected: FAIL —— `Cannot find module .../src/posts/routes.mjs`（`mapError` 已在 Task 6 建好并测过，所以挂的是"路由表还不存在"这一条，不是错误映射）。

- [x] **Step 3: 建两张路由表**

`posts/routes.mjs`：把 `apiPosts` / `apiPost` / `apiFields` / `apiQuarantineList` / `apiSavePost` / `apiNewPost` / `apiQuarantine` / `apiRestore` 的壳搬进来，每个都是 Task 7 Step 4 那种两行式、**自带不写 catch**。`/api/fields`（handler 在 `server.mjs:1403`）也归这里——它服务的是文章 schema，属于 posts 域。

`repo/routes.mjs` 是**规则 1 在 repo 域的落点**：只碰 `req`/`res`/`sendJson`，一行 `fs` / `spawn` / `git` 都不许出现（Task 15 的 grep 就是查这个）。

```js
// src/repo/routes.mjs
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/git/status": async (req, res) => sendJson(res, 200, await service.status()),
};
export const POST = {
	"/api/git/commit": async (req, res) => {
		const p = await readBody(req);
		sendJson(res, 200, await service.commitChanges(p.files, p.message));
	},
};
```

- [x] **Step 4: `server.mjs` 合成路由表**

```js
import { GET as postsGET, POST as postsPOST } from "./src/posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "./src/repo/routes.mjs";

const GET_ROUTES = { ...postsGET, ...repoGET };
const POST_ROUTES = { ...postsPOST, ...repoPOST };
```

`/api/images`（media 域）和 `/api/open`（editor 域）此刻还留在 `server.mjs`，Task 10 才抽走——本步只搬 posts 和 repo，别让一次 commit 动两个域。

- [x] **Step 5: 验证 + 提交**

Run: `node --test` → PASS
Run: `node server.mjs` → 手工造一次冲突：开两个浏览器标签，A 改正文保存，B 不重载也保存。Expected: B 得到 409 且界面弹出"重载再看一遍 / 强行覆盖"两个选择（这条是 §5.2 第二道保险，必须实测）。

```bash
git add src/posts/routes.mjs src/repo/routes.mjs test/routes.test.mjs server.mjs
git commit -m "refactor: posts 与 repo 路由各自成表，端点覆盖和错误形状都有测试钉住"
```

**执行时记下的一处偏差 + 一个真踩到的坑**：Step 4 的合并表达式实际长这样——本任务还留在 `server.mjs` 里的三个 handler 得一起拼进去，否则它们从路由表里消失：

```js
const GET_ROUTES = { ...postsGET, ...repoGET, "/api/images": (req, res) => apiImages(res) };
const POST_ROUTES = { ...postsPOST, ...repoPOST, "/api/open": apiOpen, "/api/build": apiBuild, /* … */ };
```

坑在 `apiImages`：它的签名是 `(res)`，而路由表回调拿到的是 `(req, res, query)`。第一版我写成 `"/api/images": apiImages`，`res` 位上进来的是 `req`，线上表现是 `/api/images` 500 `res.writeHead is not a function`，而且**前端整页看起来是空的**——`boot()` 用 `Promise.all([/api/posts, /api/images])`（`index.html:1198`），一个 reject 就让文章列表一行都不渲染，症状离病因隔了两个模块。`node --test` 抓不到（路由键集合是对的），是浏览器里看到的。Task 10 把它抽成 `media/routes.mjs` 时按标准签名写，这层适配就消失了。

**Step 5 实测记录**（2026-11-04，scratch 实例 `BLOG_STUDIO_PORT=4325`，因为 4324 上跑着用户自己那个进程，没去动它）：浏览器打开 `http://127.0.0.1:4325/` 点进 `hello-world.md`（记下哈希 `02d64929…`），正文尾部加字让保存键可用；再用 curl 直接 POST 一次模拟"另一个标签已经写过"（磁盘变 `2c3b9b9d…`）；回浏览器点保存 → `POST /api/post` **409**，对话框 `#dlg-conflict` 打开，文案是"磁盘上现在这份的哈希是 2c3b9b9d3020…，你手上是 02d64929aa74…"，三个按钮 `重载再看一遍` / `强行覆盖` / `取消` 都在。点"重载再看一遍"窗关掉且不写盘。最后用工具自己的保存路径把正文改回原样，`git -C blog status --porcelain` 空。

---

### Task 9: `src/deploy/`（steps / build-mark / runner / lock / pipeline / routes）

`server.mjs:1060-1405` 那 346 行是第二大块，也是 spec §7 改动 2（`res` → `emit`）的落点。

**Files:**
- Create: `src/deploy/steps.mjs`, `src/deploy/build-mark.mjs`, `src/deploy/runner.mjs`, `src/deploy/lock.mjs`, `src/deploy/pipeline.mjs`, `src/deploy/routes.mjs`
- Modify: `server.mjs`
- Test: `test/build-mark.test.mjs`

**Interfaces:**
- Consumes: `shared/proc.mjs`、`http/respond.mjs`、`repo/git.mjs`
- Produces:
  - `steps.mjs`: `BUILD_STEPS`、`UPLOAD_STEP`、`stepArgs(step)`、`INDEXNOW_STEP`、`DEV_STEP`
  - `build-mark.mjs`: `writeMark(head, via, copied)`、`readMark()`、**`evaluateFastPath({ distExists, mark, markHeadReachable, head, changedSinceMark, diffError, dirtyPaths }) → string|null`**（**同步纯函数，七条分支全覆盖**）、`fastPathReason(head, dirty)`（负责采集：`fs.existsSync` / `commitReachable` / `git diff`，再把数据喂给纯函数）
  - `runner.mjs`: `runStep(step, emit)`、`runBuildSteps(emit)`、`streamLine(emit, step, stream, text, code)`、`makeStreamer(emit, label)`
  - `lock.mjs`: `acquire(label) → boolean`、`release()`、`held()`（取代 `server.mjs:1075` 那个裸全局 `busy`）
  - `pipeline.mjs`: `deploy({ mode, force, dryRun, files }, emit)`、`build(emit)`、`indexnow(emit)`、`dev(emit)`；**内部私有**：`verdict`、`checkWranglerAuth`、`runBuildSteps` 的调用点、`copyPublicFiles`（`server.mjs:1293-1315`）、`fetchWithTimeout`（`1317-1324`）、`verifyOnline`（把 `1268-1285` 那两段探测合成一个）
  - `routes.mjs`: 五条 POST 路由 + `sseTask(res, label, fn)` 接线

**`fetchWithTimeout` 留在 `pipeline.mjs`，不进 `shared/net.mjs`。** 它只有部署校验用（规则 4 要求"≥2 个域用"），而且 `verifyOnline` / `checkWranglerAuth` / `copyPublicFiles` 同理——它们是 deploy 域的内部细节，别为了"看起来整洁"预先抽走。

**`evaluateFastPath` 的参数为什么长这样**（别在实现时"简化"回 `markHead`）：`commitReachable(sha)` 要 spawn git（`server.mjs:1141-1145`），是异步的。纯函数一旦自己判可达性就得变 async，测试里就得真跑 git——这个函数之所以值得单测，正因为它同步、不吃磁盘。所以可达性由采集层算好，作为 `markHeadReachable: boolean` 传进来。`mark` 直接传解析后的对象或 `null`（"文件不存在"和"存在但没有 head 字段"在现网是同一句话，见 `server.mjs:1151`）。`diffError` 对应 `git diff` 退出码非 0 那条分支（`server.mjs:1155`）。

- [ ] **Step 1: 写失败的测试**

门禁矩阵是 §5.4 最容易改错的地方。真实函数一共 7 个出口，7 个用例全打：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateFastPath } from "../src/deploy/build-mark.mjs";

const base = {
	distExists: true,
	mark: { head: "aaaa111" },
	markHeadReachable: true,
	head: "aaaa111",
	changedSinceMark: [],
	diffError: null,
	dirtyPaths: [],
};

test("一切对得上 → 快路径可用（返回 null）", () => {
	assert.equal(evaluateFastPath(base), null);
});

test("没有 dist 目录 → 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, distExists: false }), /没有 dist 目录/);
});

test("构建标记缺失 → 拒绝（§7 第 6 条要看这句）", () => {
	assert.match(evaluateFastPath({ ...base, mark: null }), /blog-studio-build\.json 不存在/);
});

test("标记指向的 sha 已不在历史里（被 rebase 过）→ 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, mark: { head: "deadbeef" }, markHeadReachable: false }), /不在这条历史里/);
});

test("git diff 拿不动 → 拒绝并带上 mark..HEAD", () => {
	assert.match(evaluateFastPath({ ...base, head: "bbbb222", diffError: "fatal: bad object" }), /拿不到 aaaa111\.\.HEAD 的差异/);
});

test("HEAD 变了但只动 public/ → 允许", () => {
	assert.equal(evaluateFastPath({ ...base, head: "bbbb222", changedSinceMark: ["public/x.txt"] }), null);
});

test("HEAD 变了且动过 posts/ → 拒绝并列出越界路径", () => {
	assert.match(evaluateFastPath({ ...base, head: "bbbb222", changedSinceMark: ["src/content/posts/a.md"] }), /动过 dist 会受影响的路径/);
});

test("工作区有 public/ 之外的脏文件 → 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, dirtyPaths: ["src/config/siteConfig.ts"] }), /public\/ 之外的未提交改动/);
});
```

**注意 `dirtyPaths` 传的是字符串数组**，而现网 `gitPorcelain()` 返回的是 `{ path, index, worktree }` 对象数组（`server.mjs:1160` 读的是 `d.path`）。这层 `.map(d => d.path)` 属于采集层 `fastPathReason`，不许塞进纯函数。

- [ ] **Step 2: 跑测试确认失败** → Expected: FAIL，模块不存在。

- [ ] **Step 3: 建 `steps.mjs` + `build-mark.mjs`**

`evaluateFastPath` 是把 `fastPathReason`（`server.mjs:1148-1163`）里的**判断**和**采集**拆开：`fs.existsSync(DIST_DIR)`、`readBuildMark()`、`commitReachable(mark.head)`、`git("diff","--name-only",...)` 四次上移到采集层，纯函数只吃已经算好的数据，按 Step 1 那 7 个分支顺序原样返回文案。

**七个返回文案的措辞逐字照旧**（`没有 dist 目录` / `dist/.blog-studio-build.json 不存在或没有 head 字段` / `已经不在这条历史里了（历史被改写过）` / `拿不到 …..HEAD 的差异：` / `动过 dist 会受影响的路径：` / `工作区里有 public/ 之外的未提交改动：`）——`SPEC.md` §7 第 6 条的验收要看其中一句，前端演练面板也在把这串原样显示给人。截断 `.slice(0, 5)` 同样保留。

- [ ] **Step 4: 建 `runner.mjs` + `lock.mjs`**

`runStep(step, emit)`：把 `server.mjs:1094-1113` 里所有 `streamLine(res, ...)` 换成 `emit(...)`，事件对象形状不变。`lock.mjs` 用模块级变量实现，但**接口是显式的**：

```js
let current = null;
export function acquire(label) { if (current) return false; current = label; return true; }
export function release() { current = null; }
export function held() { return current; }
```

- [ ] **Step 5: 建 `pipeline.mjs`**

`apiDeploy`（`server.mjs:1174-1291`）拆成编排 + 四个小函数。**它现在不再自己碰 `res`**，只吃 `emit`；`busy` 的检查也不在里面，归 Task 9 Step 6 的 `sseTask`：

```js
export async function deploy({ mode = "full", force = false, dryRun = false, files = [] }, emit) {
	const head = await gitHead();
	const dirty = await gitPorcelain();

	if (dryRun) return verdict({ mode, head, dirty }, emit);   // 只发一条 verdict，不动线上
	if (!force && dirty.length) {
		return emit({ type: "gate", step: "脏树门禁", code: null, text: `工作区有 ${dirty.length} 处未提交改动`, dirty });
	}
	if (force && dirty.length) streamLine(emit, "脏树门禁", "note", `你选了带着 ${dirty.length} 处未提交改动部署`);

	const auth = await checkWranglerAuth(emit);   // §5.6：先 whoami，且认得 EFTYPE（工具的 spawn 问题）与真没登录的区别
	if (!auth.ok) return;

	let copied = [];
	if (mode === "fast") {
		const reason = await fastPathReason(head, dirty);
		if (reason) {
			streamLine(emit, "快路径门禁", "note", `快路径被拒绝：${reason}`);
			emit({ type: "fallback", step: "快路径门禁", code: null, text: `快路径不可用（${reason}），改走完整构建` });
			if (!(await runBuildSteps(emit))) return;
			await writeMark(head, "full");
		} else {
			copied = await copyPublicFiles(emit, files);
			if (!copied.length) {
				return emit({ type: "failed", step: "快路径", code: null, text: "public/ 里没有要拷贝的改动，走完整构建更安全" });
			}
			await writeMark(head, "fast", copied);
		}
	} else {
		if (!(await runBuildSteps(emit))) return;
		await writeMark(head, "full");
	}

	const up = await runStep(UPLOAD_STEP, emit);
	if (up.code !== 0) return emit({ type: "failed", step: UPLOAD_STEP.label, code: up.code, text: "上传失败" });

	const url = deployUrl(up.stdout + up.stderr);
	emit({ type: "result", step: "Pages", code: 0, text: `本次部署 URL ${url || "(没从日志里认出来)"}`, url, head, copied });
	streamLine(emit, "收尾", "note", `HEAD ${head}`);
	await verifyOnline(url, emit);   // 打本次部署 URL；域名那条只作"公网也通了"的二次确认，两句措辞照 server.mjs:1269-1284
	emit({ type: "done", step: "部署", code: 0, text: "完成", head, url });
}
```

七件事一件都不许在搬迁中丢：`result` 事件里的 `copied`（前端快路径完成后要显示拷了哪几个文件）、`force` 那句 note、`fallback` 与 `gate` 是**不同**的事件类型、`writeMark` 的三个参数、以及"每步失败就 `return`，绝不继续跑下一步"。`dryRun` 的 `verdict` 载荷有 `dirty` / `reason` / `head` / `buildMark` 四个键（`server.mjs:1192-1206`），演练面板在读它们。

`deployUrl`（`server.mjs:1165-1172`）那条正则**必须按点分隔**（`https://<8位hex>.<别名>.pages.dev`）——按短横线找是实测踩过的 bug，`server.mjs:1168-1169` 那两行注释留着别删。

- [ ] **Step 6: 建 `routes.mjs` 并接线（五条 POST 路由，全列出，不留省略号）**

```js
// src/deploy/routes.mjs
import * as pipeline from "./pipeline.mjs";
import * as lock from "./lock.mjs";
import { sseOpen, sseSend, readBody } from "../http/respond.mjs";

/** SSE 任务的公共外壳：开流 → 抢锁 → 跑 → 放锁收尾。label 只用于锁的显示文案。 */
async function sseTask(res, label, run) {
	sseOpen(res);
	if (!lock.acquire(label)) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${lock.held()}` });
		res.end();
		return;
	}
	try {
		await run((e) => sseSend(res, e));
	} finally {
		lock.release();
		res.end();
	}
}

export const POST = {
	"/api/build": (req, res) => sseTask(res, "构建", (emit) => pipeline.build(emit)),
	"/api/deploy": async (req, res) => {
		const p = await readBody(req);
		return sseTask(res, "部署", (emit) => pipeline.deploy(p, emit));
	},
	"/api/deploy/fast": async (req, res) => {
		const p = await readBody(req);
		return sseTask(res, "快路径部署", (emit) => pipeline.deploy({ ...p, mode: "fast" }, emit));
	},
	// ↓ 这两条**故意不抢锁**，别"顺手统一"
	"/api/indexnow": (req, res) => plainTask(res, (emit) => pipeline.indexnow(emit)),
	"/api/dev": (req, res) => plainTask(res, (emit) => pipeline.dev(emit)),
};
```

**锁的适用范围是行为，不是风格。** 现状 `server.mjs:1075` 那个 `busy` 只被 `apiDeploy`（`1182`）和 `apiBuild`（`1329`）检查；`apiIndexNow`（`1346-1357`）和 `apiDev`（`1359-1386`）**从来不带锁**。所以 `plainTask(res, run)` 就是 `sseTask` 去掉 acquire/release 的那一段（`sseOpen` → `run(e => sseSend(res, e))` → `res.end()`）。

给 `/api/dev` 加锁会把工具自己锁死：`astro dev` 是长驻进程，只要它活着锁就不放，之后所有部署都会收到"已经有一个任务在跑"。`/api/indexnow` 加锁则会让"推一次 URL"莫名其妙挡住部署。**这两条必须保持无锁。**

`mode: "fast"` 是在路由层塞进 payload 的（对应 `server.mjs:1429` 的 `apiDeploy(req, res, { mode: "fast" })`），`pipeline.deploy` 只认 payload 一个入参——少一个位置参数，测试里就不用构造 `req`/`res`。

- [ ] **Step 7: 验证**

Run: `node --test` → PASS
Run: `node server.mjs` → 点**"演练（不动线上）"**（`dryRun`，只发一条 `verdict`，不构建不上传，AGENTS.md 明令用它验证门禁，别拿真部署试）。Expected: 完整部署和快路径两种演练都出 `verdict`。
Run: `rm "D:/服务器测试/blog/dist/.blog-studio-build.json"` 后再点快路径演练 → Expected: 明确拒绝并说明标记不存在（§7 第 6 条）。**演练完把标记文件恢复**（重新跑一次完整构建，或按 `BLOG-FACTS.md` 记的 `{head, builtAt, via, by}` 结构写回去）。

- [ ] **Step 8: 提交（本任务搬 346 行，按阈值拆两个 commit）**

```bash
# commit 1：纯搬迁，不碰 res。steps / build-mark 两个模块建好并被 server.mjs import，
#          runStep 仍然收 res，busy 那个全局也还在，行为与重构前逐字一致。
git add src/deploy/steps.mjs src/deploy/build-mark.mjs test/build-mark.test.mjs server.mjs
git commit -m "refactor: 部署步骤表与构建标记判定独立成模块（emit 与锁留在下一步）"

# commit 2：spec §7 改动 2 落地 —— res 换成 emit，路由成表，busy 换成显式锁。
git add src/deploy/runner.mjs src/deploy/lock.mjs src/deploy/pipeline.mjs src/deploy/routes.mjs server.mjs
git commit -m "refactor: 部署链改用 emit 回调，res 只出现在 deploy/routes，裸全局 busy 换成显式锁"
```

拆点选在"纯搬迁"和"改行为"之间，而不是按文件数量随便切——`emit` 与 `lock` 是仅有的两处会改函数签名/替换全局的改动，单独一个 commit 才好出问题时 `git revert` 它而不动搬过来的步骤表。`lock.mjs` 放进 commit 2 而不是 commit 1，因为 commit 1 里没有任何东西 import 它（本计划不允许建好没人用的文件）。

---

### Task 10: `src/media/` + `src/editor/` + `src/main.mjs` + `server.mjs` 变薄

**Files:**
- Create: `src/media/images.mjs`, `src/media/routes.mjs`, `src/editor/find-code.mjs`, `src/editor/routes.mjs`, `src/http/server.mjs`, `src/main.mjs`
- Modify: `server.mjs`（改成 3 行启动器）

**Interfaces:**
- Consumes: 前面所有模块
- Produces:
  - `media`: `listImages() → string[]`（扫 `public/assets/images/**` 和 `public/images/**` 两处）、`GET = { "/api/images": fn }`
  - `editor`: `findCodeExe() → string|null`、`POST = { "/api/open": fn }`
  - `http/server.mjs`: `createApp({ GET, POST, serveIndex, staticHandler }) → http.Server`（`staticHandler` 本任务不传，Task 11 才用上）
  - `main.mjs`: `preflight()`（**把 Task 1 摘掉的端口检查和 `POSTS_DIR` 存在性检查放回来**，语义与 `server.mjs:1485-1501` 完全一致，含 `process.exit(1)`）+ `start()`

- [ ] **Step 1: 搬 media 与 editor**

`server.mjs:778-800`（`IMAGE_EXT_RE` / `walkImages` / `apiImages`）→ `media/`；`server.mjs:714-741`（`CODE_EXE` / `findCodeExe`）和 `1045-1054`（`apiOpen`）→ `editor/`。`apiOpen` 里对 `resolveAny` 的调用必须保留——那是硬规则 7 的落点。

搬完，`main.mjs` 里的路由合成应当是**唯一**一张总表，且端点数与重构前完全对齐——**6 个 GET / 11 个 POST**：

```js
import { GET as postsGET, POST as postsPOST } from "./posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "./repo/routes.mjs";
import { GET as mediaGET } from "./media/routes.mjs";
import { POST as editorPOST } from "./editor/routes.mjs";
import { POST as deployPOST } from "./deploy/routes.mjs";

const GET = { ...postsGET, ...repoGET, ...mediaGET };            // 6
const POST = { ...postsPOST, ...repoPOST, ...editorPOST, ...deployPOST };  // 11
```

核数办法（不用记，跑一下）：`node -e 'import("./src/main.mjs")'` 起不来就在 `start()` 前临时 `console.log(Object.keys(GET).length, Object.keys(POST).length)`，对 `server.mjs:1411-1432` 现数一遍。**少一个端点就是前端某个按钮静默 404**，这是拆分最阴的一种坏法。

- [ ] **Step 2: 建 `http/server.mjs`**

搬 `server.mjs:1449-1483` 那个 `createServer` 回调，路由表改成参数注入；顶层 `catch` 里的分支（`headersSent` 则发 SSE `failed`，否则 `sendJson`）原样保留。

```js
// src/http/server.mjs
import http from "node:http";
import { mapError, sendJson, sseSend } from "./respond.mjs";

/** staticHandler 是 Task 11 才传进来的可选钩子：命中返回 true，否则这里继续走 404。
 *  现在（Task 10）不传，行为与重构前完全一致。 */
export function createApp({ GET, POST, serveIndex, staticHandler = null }) {
	return http.createServer(async (req, res) => { /* …… 照 server.mjs:1450-1482 搬，末尾 404 前先问 staticHandler */ });
}
```

- [ ] **Step 3: 建 `main.mjs` 的 `preflight()`**

```js
export async function preflight() {
	if (await portBusy(PORT)) {
		console.error(`端口 ${PORT} 已被占用（4323 是上游 Post Studio，4321 是 astro dev）。\nblog-studio 不自动换端口——换了就找不到界面。请关掉占用它的进程，或用 BLOG_STUDIO_PORT 显式指定。`);
		process.exit(1);
	}
	try { fs.realpathSync(POSTS_DIR); }
	catch { console.error(`找不到博客的文章目录：${POSTS_DIR}\n用 BLOG_ROOT 指到博客仓库根目录。`); process.exit(1); }
}
```

文案逐字照 `server.mjs:1487-1500`，别改写——这条错误信息是给人看的。

`start()` 负责组装并监听，**那 5 行横幅是它的一部分**（`server.mjs:1503-1510`），不是 `server.mjs` 的：

```js
export async function start() {
	await preflight();
	const app = createApp({ GET, POST, serveIndex });
	app.listen(PORT, HOST, async () => {
		const head = await gitHead().catch(() => "(拿不到 HEAD)");
		console.log(`blog-studio  http://${HOST}:${PORT}`);
		console.log(`  博客仓库  ${BLOG_ROOT}`);
		console.log(`  文章目录  ${repoRel(POSTS_DIR)}（${postsService.list().length} 篇）`);
		console.log(`  HEAD      ${head}`);
		console.log(`  字段      ${FIELDS.length} 个（core … / more … / internal …）`);
	});
}
```

`gitHead().catch(() => "(拿不到 HEAD)")` 那个 catch 别省：博客仓库正处于 rebase 中途时拿不到 HEAD，工具照样得能起来让人看文章（这是 `SPEC.md` §5.3"工具不能假设自己是唯一在动仓库的人"的一个具体落点）。

- [ ] **Step 4: `server.mjs` 只剩启动器**

```js
#!/usr/bin/env node
// blog-studio 启动器。逻辑全在 src/ 下，这里只负责"跑起来"。
import { start } from "./src/main.mjs";
await start();
```

- [ ] **Step 5: 验证（阶段一收口）**

Run: `node --test` → Expected: 全绿
Run: `node server.mjs` → Expected: 打印的 5 行（标题行 + 博客仓库 / 文章目录（3 篇）/ HEAD / 字段 `25 个（core 9 / more 12 / internal 4）` 四行状态）和重构前逐字一致
Run: `find src -name "*.mjs" | xargs wc -l | tail -1` → 记下行数总和，写进 Task 14 的文档更新。（别用 `src/**/*.mjs`——Git Bash 默认没开 `globstar`，那条只会匹到 `src/` 直接子层。）
Grep 检查依赖规则（四条全查，Task 15 会原样再跑一遍）：
```bash
grep -rnE "node:fs|node:child_process|spawn\(|readFileSync|writeFileSync|runOnce\(|binEntry\(" src/*/routes.mjs
grep -rn "node:http" src/posts src/deploy src/repo src/media src/editor src/content
grep -rn "BLOG_ROOT" src/content
grep -rln "FIELDS\|roundTrip\|BUILD_MARK" src/shared
```
Expected: 四条 grep 全部无输出。

- [ ] **Step 6: 提交**

```bash
git add src/media src/editor src/http/server.mjs src/main.mjs server.mjs
git commit -m "refactor: 后端搬迁收口，server.mjs 只剩启动器，preflight 承担端口与目录检查"
```

---

## 阶段二：前端

### Task 11: `src/http/static.mjs` + CSS 拆出

前端拆分的**第一步必须是静态服务**，否则拆出来的文件根本没地方加载。

**Files:**
- Create: `src/http/static.mjs`
- Modify: `src/main.mjs` + `src/http/server.mjs`（把 `staticHandler` 真的传进 `createApp`）、`web/index.html`（`<style>` 换成 `<link>`）
- Test: `test/static.test.mjs`

**Interfaces:**
- Consumes: `shared/paths.mjs` 的 `inside`、`config.mjs` 的 `WEB_DIR`
- Produces:
  - `resolveStaticPath(pathname) → absPath | null`——**纯函数，不碰磁盘**，所以越界能被确定地测出来
  - `mimeFor(pathname) → string | null`——查表，查不到返回 `null`，绝不猜
  - `serveStatic(res, pathname) → boolean`——把上面两个串起来：解析 → 存在且是文件才读 → 发，命中返回 `true`，未命中返回 `false` 让上层走 404

**为什么要拆成"纯解析 + 带磁盘的发送"两层**：如果 `resolveStaticPath` 自己做存在性检查，那 `"/../../server.mjs"` 这种用例在 `web/` 下恰好没有同名文件时也会返回 `null`，**测试看着过了，其实什么都没验证**（`path.normalize` 在 POSIX 语义下会把越界的 `..` 直接折叠掉）。把拒绝越界这件事做成与磁盘无关的判断，才钉得住。

- [ ] **Step 1: 写失败的测试**

`.mjs` 的 MIME 是白屏级故障，越界是安全问题，两类都必须钉住：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { mimeFor, resolveStaticPath } from "../src/http/static.mjs";

test(".mjs 必须是 text/javascript，否则浏览器拒绝执行模块", () => {
	assert.match(mimeFor("/js/boot.mjs"), /^text\/javascript/);
});
test(".css 必须是 text/css", () => {
	assert.match(mimeFor("/css/base.css"), /^text\/css/);
});
test("未知扩展名返回 null，不猜 MIME", () => {
	assert.equal(mimeFor("/js/boot.exe"), null);
});
test("含 .. 段的 pathname 一律拒绝（不靠 normalize 折叠）", () => {
	assert.equal(resolveStaticPath("/../../server.mjs"), null);
	assert.equal(resolveStaticPath("/js/../../../Windows/win.ini"), null);
	assert.equal(resolveStaticPath("/css/./base.css") === null, false, "点段是合法的，别误杀");
});
test("盘符 / UNC 这类外部绝对路径被拒", () => {
	assert.equal(resolveStaticPath("/C:/Windows/win.ini"), null);
	assert.equal(resolveStaticPath("//attacker/share/x.mjs"), null);
});
test("命中的路径一定落在 WEB_DIR 里", () => {
	const abs = resolveStaticPath("/js/markdown.mjs");
	assert.ok(abs.endsWith("markdown.mjs"));
	assert.ok(abs.replace(/\\/g, "/").includes("web/js/"));
});
```

- [ ] **Step 2: 跑测试确认失败** → Expected: FAIL，模块不存在。

- [ ] **Step 3: 建 `static.mjs`**

```js
// 白名单，只放前端真要用的类型。加一种就得同时加一条 MIME 测试。
const MIME = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",   // 漏了这一条 → 浏览器按文本处理 module → 整个界面白屏，且控制台只有一句 MIME 报错
	".js": "text/javascript; charset=utf-8",
};

export function mimeFor(pathname) {
	return MIME[pathname.toLowerCase().match(/\.[a-z0-9]+$/)?.[0]] ?? null;
}

/** 纯判断，不碰磁盘。三步：切段找 .. → 拼到 WEB_DIR → inside() 复核。
 *  只靠 path.normalize 不够，它会把越界的 .. 折叠掉，越界反而看不出来。 */
export function resolveStaticPath(pathname) {
	const clean = String(pathname || "").split("?")[0].split("#")[0];
	if (!clean) return null;
	let decoded;
	try { decoded = decodeURIComponent(clean); } catch { return null; }      // 畸形 % 序列直接拒，别让 URIError 冒到顶层
	if (decoded.split(/[\\/]/).some((s) => s === "..")) return null;
	if (path.isAbsolute(decoded) || /^[a-z]:/i.test(decoded) || decoded.startsWith("\\\\")) return null;
	const abs = path.join(WEB_DIR, decoded);
	return inside(WEB_DIR, abs) ? abs : null;
}
```

`serveStatic(res, pathname)` = `resolveStaticPath` → `fs.existsSync(abs) && fs.statSync(abs).isFile()` → 按 `mimeFor` 取类型（`null` 就返回 false，**不发**）→ `res.writeHead(200, { "Content-Type": mime, "Content-Length": buf.length, "Cache-Control": "no-store, must-revalidate" })` → `res.end(buf)`。任何一步不满足就 `return false`，让 `http/server.mjs` 继续走它原来的 404。

`no-store, must-revalidate` 这七个字是 AGENTS.md「改前端刷新即生效」那条的实物根据，`SPEC.md` §8 风险表也指着它——**不许为了"性能"改成 `max-age`**。

- [ ] **Step 4: 拆 CSS**

`web/index.html:7-232` 那 226 行按现有注释分成三个文件：`base.css`（reset / 变量 / 字体）、`layout.css`（整体网格 / 面板尺寸）、`components.css`（按钮 / 表单 / 日志 / toast）。`<style>` 换成三行 `<link rel="stylesheet" href="/css/….css">`。

- [ ] **Step 5: 验证**

Run: `node --test` → PASS
Run: `node server.mjs` → 浏览器打开，**先看 Network 面板**：`/css/base.css` 等三个请求都 200、`Content-Type` 正确、`Cache-Control: no-store`。界面样式和拆之前**逐屏对比**（列表 / 编辑区 / 部署面板 / 隔离区）。
Run: 改 `components.css` 里任意一条规则，浏览器刷新 → Expected: 立即生效，**不重启服务**。
Run: `curl -si --path-as-is "http://127.0.0.1:4324/%2e%2e%2f%2e%2e%2fserver.mjs"` → Expected: 404，拿不到仓库外文件。
**必须用 `--path-as-is` + `%2e` 编码**：普通 `curl` 会在发送前就把 `../` 折叠掉，服务器根本没收到越界串，这条测就白跑（`resolveStaticPath` 里有 `decodeURIComponent`，编码版才是真打到守卫的那条路）。再加一条明文版 `curl -si --path-as-is "http://127.0.0.1:4324/../../server.mjs"`，同样要 404。

- [ ] **Step 6: 提交**

```bash
git add src/http/static.mjs test/static.test.mjs web/css web/index.html src/http/server.mjs src/main.mjs
git commit -m "feat: 受限静态服务（MIME 白名单 + no-store + 越界拒绝），CSS 拆成三个文件"
```

---

### Task 12: `web/js/` 抽纯函数模块（api / state / markdown / form）

**Files:**
- Create: `web/js/api.mjs`, `web/js/state.mjs`, `web/js/markdown.mjs`, `web/js/form.mjs`, `web/js/toast.mjs`, `web/js/log.mjs`
- Modify: `web/index.html`
- Test: `test/markdown.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `api.mjs`: `getJSON(path)`、`postJSON(path, body)`、`streamPost(path, body, onEvent)`（原 `web/index.html:439-474`）
  - `state.mjs`: `export const S = { … }`（原 409-422）+ `pendingDeploy`
  - `markdown.mjs`: `renderMarkdown(src)`、`escapeHtml(s)`、`safeHref(u)`、`inlineMd(s)`（原 817-923）—— **纯字符串进出，零 DOM**
  - `form.mjs`: `controlFor(def)`、`readForm(fields)`、`LABEL_OVERRIDE`（原 607-723）
  - `toast.mjs` / `log.mjs`: `toast(msg,kind)`、`logLine(ev)`、`scrollLog()`（原 475-529），外加 `wrap(fn, okMsg)`（原 594-603）——`wrap` 只依赖 `toast` 和 `e.detail`，所以归这个模块，不归任何 panel（posts 和 quarantine 两边都在用）

- [ ] **Step 1: 写失败的测试**

`markdown.mjs` 是前端唯一的安全边界（`safeHref` 挡 `javascript:`），也是唯一能脱离浏览器测的模块：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeHref, escapeHtml, renderMarkdown } from "../web/js/markdown.mjs";

test("safeHref 挡掉 javascript:", () => {
	assert.equal(safeHref("javascript:alert(1)"), "#");
	assert.equal(safeHref("JaVaScRiPt:alert(1)"), "#");
	assert.equal(safeHref("data:text/html,<script>alert(1)</script>"), "#");
});
test("safeHref 放行站内与 http(s)", () => {
	assert.equal(safeHref("/assets/images/a.webp"), "/assets/images/a.webp");
	assert.equal(safeHref("https://darknight.website/x"), "https://darknight.website/x");
});
test("escapeHtml 只转义 & < > \" ' 这五个字符，非 ASCII 不动", () => {
	// 实测实现是 s.replace(/[&<>"']/g, …)，不碰 é 之类的高位字符；
	// 断言里写 &#233; 是错的，照错的断言改代码会把前端渲染改坏。
	assert.equal(escapeHtml('<a href="x">&é'), '&lt;a href=&quot;x&quot;&gt;&amp;é');
});
test("代码围栏内容不被当 Markdown 解析", () => {
	const html = renderMarkdown("```\n# 不是标题\n<b>不是标签</b>\n```");
	assert.match(html, /<pre>/);
	assert.doesNotMatch(html, /<h1>/);
});
```

- [ ] **Step 2: 跑测试确认失败** → Expected: FAIL，模块不存在。

- [ ] **Step 3: 抽模块**

逐个搬，`markdown.mjs` 搬过来时**删掉对 `$("#preview")` 的引用**（`renderPreview` 留在 `panels/editor.mjs`，只调 `renderMarkdown` 再塞 `innerHTML`）。`form.mjs` 的 `controlFor` 要 DOM，留在前端但不再被 `index.html` 内联持有。

- [ ] **Step 4: 把内联脚本升成 module（先不加 `src`）**

本任务只改这一处标签属性，`/js/boot.mjs` 还不存在（Task 13 才建），现在就写 `src=` 会 404 白屏：

```html
<script type="module">           <!-- 原来是 <script> -->
	import { getJSON, postJSON, streamPost } from "/js/api.mjs";
	import { S } from "/js/state.mjs";
	import { renderMarkdown } from "/js/markdown.mjs";
	/* …… 未抽走的 panels / gates / boot 暂时还在这个内联块里 */
</script>
```

内联 module 可以 import 文件，所以中间态是可运行的——这是"每次提交后界面都能打开"在阶段二的具体形态。**注意内联 module 是 deferred 的**：它在 DOM 解析完才跑，比原来的普通 `<script>`（写在 body 末尾，行为相同）不会更早，但**如果原脚本里有依赖 `window.onload` 之外的隐式全局顺序，这里要逐个核**。`boot()` 本来就是文件末尾手工调用的，搬成 module 顶层调用即可。

- [ ] **Step 5: 验证**

Run: `node --test` → PASS
Run: `node server.mjs` → 打开文章、切"预览"标签看 Markdown 渲染和拆之前一致（标题 / 列表 / 代码块 / 引用 / 链接 / 图片六样都看一眼）；正文里临时插一条 `[点我](javascript:alert(1))` 刷新 → Expected: 渲染成 `#`，不执行；**测完删掉那行**。
Run: 改正文保存 → `git -C blog diff` frontmatter 零改动。

- [ ] **Step 6: 提交**

```bash
git add web/js test/markdown.test.mjs web/index.html
git commit -m "refactor: 前端 API 客户端 / 状态 / Markdown 渲染器 / 表单控件抽成 ESM 模块"
```

---

### Task 13: `web/js/panels/` + `gates.mjs` + `boot.mjs`，`index.html` 只剩骨架

**Files:**
- Create: `web/js/gates.mjs`, `web/js/panels/posts.mjs`, `web/js/panels/editor.mjs`, `web/js/panels/deploy.mjs`, `web/js/panels/quarantine.mjs`, `web/js/boot.mjs`
- Modify: `web/index.html`（删掉内联 `<script>`）

**Interfaces:**
- Consumes: Task 12 全部模块
- Produces: 每个 panel 导出 `render()` / `bind()`；`gates.mjs` 导出 `askGate(gate, pathname, body)`（原 `index.html:1005`）；`boot.mjs` 是唯一入口

**冲突对话框不要臆造 `askConflict()` 这个名字——原代码里没有这个函数。** 实测冲突是散在两处的：`savePost` 里 `index.html:784-787`（判 `e.status === 409 && e.conflict` → 写 `#conflict-text` → `showModal()`），和 `index.html:1170-1178` 那三个 `#conflict-reload` / `#conflict-force` / `#conflict-cancel` 的 `onclick` 绑定。抽的时候把这两段合成 `gates.mjs` 里的 `showConflict(e)` + `bindConflict(reloadFn, forceFn)`，**三个按钮的行为一个都不改**：重载 = 丢弃本次改动重新 `openPost`，强行覆盖 = 带 `force: true` 再存一次，取消 = 只关窗。§5.2 的第二道保险就靠这三个按钮，Task 8 Step 5 已经实测过一次，这里再实测一遍前端侧。

- [ ] **Step 1: 搬 panels**

`renderPosts`/`loadPosts` → `panels/posts.mjs`；`openPost`/`savePost`/`renderForm`/`renderPreview`/`switchTab`/字数统计 → `panels/editor.mjs`；`loadGit`/`renderEscapeHatch`/`setRunning`/`runDeploy`/`openCommit`/快路径提交 → `panels/deploy.mjs`；`loadQuarantine`/新建/下架/移回 → `panels/quarantine.mjs`；两个对话框（脏树三选项、冲突）→ `gates.mjs`。

**跨面板不许互相 import**，只能通过 `S` + 显式函数调用（spec §3 前端边界表）。

- [ ] **Step 2: `boot.mjs` 组装**

搬 `web/index.html:1197-1208` 的 `boot()`（不是 `server.mjs`，那行是前端代码）：并发拉 `/api/fields` `/api/posts` `/api/images`，渲染，打开第一篇。

- [ ] **Step 3: `index.html` 只剩骨架**

删掉内联 `<script>`。文件应当只剩 `<head>`（三个 `<link>` + `<script type="module">`）+ body 骨架。`wc -l web/index.html` 应从 1211 降到 200 以内。

- [ ] **Step 4: 验证（浏览器实测，不能只跑测试）**

Run: `node server.mjs`，浏览器开 `http://127.0.0.1:4324`，**打开 DevTools Console**，确认零报错（模块加载失败往往只在 console 里出现，界面直接白屏）。逐条走：
1. 列表 3 篇、标题/日期/置顶态与文件一致（§7 第 1 条）
2. 点开 → 表单 21 个可见控件 + "构建内部键 4 个"提示
3. 改正文一个字 → 保存 → `git -C blog diff` frontmatter 零改动（§7 第 3 条）
4. 新建一篇 → 保存 → 文件真出现在 `posts/`
5. 下架 → 进隔离区 → 移回
6. 部署面板"演练（不动线上）"→ 出 `verdict`
7. 手动改一个 `blog/` 文件不提交 → 点部署 → 被阻断并给三个选择（§7 第 5 条）
8. Network 面板：所有 `/js/*` 请求 200 + `no-store`
9. 改 `web/js/panels/editor.mjs` 里任意一行 → 刷新即生效不重启

- [ ] **Step 5: 提交**

```bash
git add web/js web/index.html
git commit -m "refactor: 前端拆成 panels + gates，index.html 只剩骨架"
```

---

## 阶段三：文档与验收

### Task 14: 改写既有条款（不改就是给下一个会话埋雷）

**Files:**
- Modify: `SPEC.md:176`、`SPEC.md:201`、`AGENTS.md`、`README.md`、`ROADMAP.md`

- [ ] **Step 1: 改 `SPEC.md` §7 第 7 条**

原文"除几份 `.md` 和两个代码文件（`server.mjs` + `web\index.html`）外没有别的东西"整句替换为：

> 关掉服务，`blog-studio/` 里除 `.md` 文档、`src/`、`web/`、`test/`、`docs/` 外没有别的东西，`node_modules` 一个不装。

（`docs/` 必须列进去——本 spec 和这份计划就住在 `docs/superpowers/` 下，漏了它这条验收会判自己的文档是脏文件。）

- [ ] **Step 2: 改 `SPEC.md` §9 那句"不写测试文件"**

替换为：

> 有 `node --test` 回归（内置 runner，零依赖），覆盖 round-trip 门禁、YAML 子集边界、路径越界、`safeHref`、快路径门禁矩阵。**但第 7 节那 7 条人工验收才是完成定义**——测试绿不等于做完，真实部署和界面行为只有跑一遍才算数。

- [ ] **Step 3: `AGENTS.md` 两处更新**

「当前状态」里"单文件后端 + 单文件前端"改成目录结构一段；硬规则区**追加**第 9 条（零依赖那条**原样保留不动**）：

> 9. 依赖方向四条规则：`routes.mjs` 不出现 `fs`/`spawn`/`git`；`service` 不 import `node:http`、不拿 `req`/`res`；`content/` 不 import 博客路径（schema 走参数注入）；`shared/` 只放"被 ≥2 个域用且无业务语义"的东西（字段表、门禁、构建标记、部署 URL 正则**一律不许进**）。

「改东西要知道的三件事」里"改 `server.mjs` 必须重启进程"改成"改 `src/` 下任何文件必须重启；改 `web/` 刷新即生效"。

- [ ] **Step 4: `README.md` 文件表加三行 + 测试命令**

加 `src/`（后端，按功能域分目录）、`test/`（`node --test`，内置 runner 零依赖）、`docs/`（设计 spec 与实施计划）。启动命令不变。测试命令写 `node --test`，**并注明"`node --test test/` 这种写法实测失败"**。

- [ ] **Step 5: `ROADMAP.md` 加一节"每条落在哪个目录"**

这条别省——"为后续功能留位置"这个交付物现在只活在 spec 里，而 spec 是本次重构的一次性文档；下一个会话要加功能时翻开的是 `ROADMAP.md`。把 spec §8 那张表**原样搬进 `ROADMAP.md` 的"加功能时的三条约定"之前**，并在那三条约定后面补第四条：

> 4. **动 `src/` 之前先看上面那张归属表。** 新功能要跨两个域（比如 B 配图流水线要同时动 `media/` 和 `posts/`），就在表里新开一行写清楚归属，别让两个域互相 import。

表的内容照 spec §8 那 9 行（A / A2 / B / C / D / E / F / G / H），**"动什么"那一列一个字都不许改**——A2 那行"§5.2 门禁照样必须跑"、B 那行"`imageColor` 只能当建议值"是硬约束，不是备注。

- [ ] **Step 6: 自查 + 提交**

Run: `grep -n "两个代码文件\|不写测试文件\|单文件后端" SPEC.md AGENTS.md README.md`
Expected: 无输出（旧说法全清）。
Run: `grep -n "归属\|落在哪" ROADMAP.md`
Expected: 能找到那一节。

```bash
git add SPEC.md AGENTS.md README.md ROADMAP.md
git commit -m "docs: 改写与新目录冲突的既有条款，补依赖方向规则与 ROADMAP 归属表"
```

---

### Task 15: 最终验收（spec §14）

**Files:** 无新增。发现问题回到对应任务修，修完再跑这一遍。

- [ ] **Step 1: 自动化部分（四条依赖规则各有一条 grep，缺一条就等于规则没落地）**

```bash
node --test

# 规则 1：路由层不许碰磁盘 / 进程 / git 命令
grep -rnE "node:fs|node:child_process|spawn\(|readFileSync|writeFileSync|runOnce\(|binEntry\(" src/*/routes.mjs
# 规则 2：service 与领域层不许 import node:http
grep -rn "node:http" src/posts src/deploy src/repo src/media src/editor src/content
# 规则 3：content/ 不许知道博客路径
grep -rn "BLOG_ROOT" src/content
# 规则 4：shared/ 里不许有业务语义
grep -rln "FIELDS\|roundTrip\|BUILD_MARK" src/shared

ls -a
```
Expected: 测试全绿；**四条 grep 全部无输出**；目录里只有 `.md` 文档、`src/`、`web/`、`test/`、`docs/`、`.git`，**没有 `node_modules`、`package.json`**。

规则 1 那条为什么查 `runOnce(` / `binEntry(` 而不是裸查 `git`：`src/repo/routes.mjs` 里的 `"/api/git/status"` 和 `src/deploy/routes.mjs` 里的注释都会命中裸 `git`，一堆假阳性反而让人忽略真违规。要堵的是"路由层直接动手"，那必然要经过 `node:fs` / `spawn` / `runOnce` / `binEntry` 这几个入口。

- [ ] **Step 2: `SPEC.md` §7 那 7 条逐条实跑**

1. 启动 → 列表 3 篇，标题/日期/置顶态与文件一致
2. 新建 → 保存 → 文件真出现，frontmatter 该有的键都在
3. **回归门禁**：改 `hello-world.md` 正文一个字 → `git diff` 里 frontmatter 一行为都不动
4. 部署 → 每步日志有退出码 → `darknight.website` 取到新内容 → IndexNow 200/202（**这条要用户明确点头才真跑**，其余用演练）
5. 手动造脏树 → 点部署被阻断并给三个选择
6. 删掉 `dist/.blog-studio-build.json` → 快路径被拒并说明原因 → **记得把标记恢复**
7. 目录里除文档 / `src/` / `web/` / `test/` / `docs/` 外没别的东西

- [ ] **Step 3: 新目录特有的两条**

- 浏览器 Network 面板：所有 `/js/*` 与 `/css/*` 请求 200 且带 `no-store`
- 改 `web/js/` 任一文件 → 刷新即生效不重启

- [ ] **Step 4: 回写实测事实**

按 AGENTS.md 最后一条：搬迁中踩到的新事实（尤其"逐字节还原"那条如果在真文章上失败）连同**实测日期**写回 `BLOG-FACTS.md`，别只留在对话里。

- [ ] **Step 5: 提交**

```bash
git status --short   # 先看清改了什么，按文件名逐个 add
git add <实际改动的文件>
git commit -m "docs: 记录目录重构验收结果与搬迁中新实测的事实"
```
