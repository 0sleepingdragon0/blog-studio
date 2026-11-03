#!/usr/bin/env node
// blog-studio —— 零 npm 依赖的博客写作 / 部署工具后端。只监听 127.0.0.1。
// 真相在磁盘上的 .md 里，这里没有数据库。

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import {
	BLOG_ROOT, POSTS_DIR, DIST_DIR, BUILD_MARK, PUBLIC_DIR,
	WEB_DIR, HOST, PORT, PAGES_PROJECT,
} from "./src/config.mjs";
import {
	apiError, sendJson, sseOpen, sseSend, readBody, mapError,
} from "./src/http/respond.mjs";
import { FIELDS } from "./src/posts/schema.mjs";
import * as postsService from "./src/posts/service.mjs";
import * as repoService from "./src/repo/service.mjs";
import { inside, resolveAny, repoRel } from "./src/shared/paths.mjs";
import {
	binEntry, childEnv, runOnce, git, gitHead, gitPorcelain,
} from "./src/shared/proc.mjs";
import { portBusy } from "./src/shared/net.mjs";

// ---------------------------------------------------------------------------
// 3. 编辑器逃生口
// ---------------------------------------------------------------------------

let CODE_EXE = null;

function findCodeExe() {
	if (CODE_EXE !== null) return CODE_EXE;
	const candidates = [];
	if (process.env.BLOG_STUDIO_CODE) candidates.push(process.env.BLOG_STUDIO_CODE);
	if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"));
	if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, "Microsoft VS Code", "Code.exe"));
	if (process.env["ProgramFiles(x86)"])
		candidates.push(path.join(process.env["ProgramFiles(x86)"], "Microsoft VS Code", "Code.exe"));
	for (const dir of (process.env.PATH || "").split(path.delimiter)) {
		if (!dir) continue;
		candidates.push(path.join(dir, "Code.exe"));
		candidates.push(path.join(path.dirname(dir), "Code.exe"));
	}
	CODE_EXE = candidates.find((c) => {
		try {
			return fs.statSync(c).isFile();
		} catch {
			return false;
		}
	}) || null;
	return CODE_EXE;
}

// ---------------------------------------------------------------------------
// 4. 读接口
// ---------------------------------------------------------------------------

async function apiPosts(res) {
	sendJson(res, 200, postsService.list());
}

async function apiPost(res, query) {
	sendJson(res, 200, postsService.read(query.get("file")));
}

const IMAGE_EXT_RE = /\.(webp|png|jpe?g)$/i;

function walkImages(dir, prefix, acc) {
	if (!fs.existsSync(dir)) return acc;
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		if (ent.name.startsWith(".")) continue;
		const abs = path.join(dir, ent.name);
		if (ent.isDirectory()) {
			walkImages(abs, `${prefix}${ent.name}/`, acc);
		} else if (IMAGE_EXT_RE.test(ent.name)) {
			acc.push(`${prefix}${ent.name}`);
		}
	}
	return acc;
}

async function apiImages(res) {
	const acc = [];
	walkImages(path.join(PUBLIC_DIR, "assets"), "/assets/", acc);
	walkImages(path.join(PUBLIC_DIR, "images"), "/images/", acc);
	acc.sort();
	sendJson(res, 200, { images: acc });
}

async function apiGitStatus(res) {
	sendJson(res, 200, await repoService.status());
}

// ---------------------------------------------------------------------------
// 5. 写接口
// ---------------------------------------------------------------------------

async function apiSavePost(req, res) {
	sendJson(res, 200, await postsService.save(await readBody(req)));
}

async function apiNewPost(req, res) {
	sendJson(res, 200, postsService.create(await readBody(req)));
}

async function apiQuarantine(req, res) {
	sendJson(res, 200, postsService.quarantine(await readBody(req)));
}

async function apiRestore(req, res) {
	sendJson(res, 200, postsService.restore(await readBody(req)));
}

async function apiQuarantineList(res) {
	sendJson(res, 200, postsService.listQuarantine());
}

async function apiCommit(req, res) {
	const payload = await readBody(req);
	sendJson(res, 200, await repoService.commitChanges(payload.files, payload.message));
}

async function apiOpen(req, res, query) {
	const payload = await readBody(req);
	const abs = resolveAny(query.get("file") || payload.file);
	const exe = findCodeExe();
	if (!exe) throw apiError(500, "找不到 VS Code 的 Code.exe，可设 BLOG_STUDIO_CODE 指过去");
	const child = spawn(exe, [abs], { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true, detached: true });
	child.unref();
	child.on("error", () => {});
	sendJson(res, 200, { ok: true, file: repoRel(abs), editor: exe });
}

// ---------------------------------------------------------------------------
// 6. 构建 / 部署
// ---------------------------------------------------------------------------

const BUILD_STEPS = [
	{ label: "生成图标", script: "scripts/generate-icons.js" },
	{ label: "生成 LQIP", pkg: "tsx", tail: ["scripts/generate-lqips.ts"] },
	{ label: "友链头像取色", pkg: "tsx", tail: ["scripts/generate-friend-avatar-colors.ts"] },
	{ label: "astro build", pkg: "astro", tail: ["build"] },
	{ label: "字体子集化", pkg: "tsx", tail: ["scripts/subset-fonts.ts"] },
	{ label: "pagefind 索引", pkg: "pagefind", tail: ["--site", "dist"] },
];
const UPLOAD_STEP = { label: "wrangler pages deploy", pkg: "wrangler", tail: ["pages", "deploy", "dist", "--project-name", PAGES_PROJECT] };

function stepArgs(step) {
	if (step.script) return [path.join(BLOG_ROOT, step.script)];
	return [binEntry(step.pkg), ...step.tail];
}

let busy = null;

function streamLine(res, step, stream, text, code) {
	sseSend(res, { step, stream, text, code: code ?? null });
}

function makeStreamer(res, label) {
	let pending = "";
	return (stream, chunk) => {
		pending += chunk;
		const lines = pending.split("\n");
		pending = lines.pop() ?? "";
		for (const line of lines) {
			const clean = line.replace(/\r$/, "");
			if (clean.trim() !== "") streamLine(res, label, stream, clean);
		}
	};
}

async function runStep(res, step) {
	const started = Date.now();
	let args;
	try {
		args = stepArgs(step);
	} catch (err) {
		sseSend(res, {
			type: "failed",
			step: step.label,
			code: null,
			text: `找不到要执行的入口（${step.pkg || step.script}）：${String(err?.message || err)}`,
		});
		return { code: -1, stdout: "", stderr: "", ms: 0 };
	}
	streamLine(res, step.label, "start", `$ node ${args.join(" ")}`);
	const r = await runOnce(process.execPath, args, { onData: makeStreamer(res, step.label) });
	const ms = Date.now() - started;
	streamLine(res, step.label, "done", `退出码 ${r.code} · ${(ms / 1000).toFixed(1)} s`, r.code);
	return { ...r, ms };
}

async function runBuildSteps(res) {
	for (const step of BUILD_STEPS) {
		const r = await runStep(res, step);
		if (r.code !== 0) {
			sseSend(res, { type: "failed", step: step.label, code: r.code, text: `${step.label} 失败，后面的步骤不跑了` });
			return false;
		}
	}
	return true;
}

async function writeBuildMark(head, via = "full", copied = null) {
	fs.mkdirSync(DIST_DIR, { recursive: true });
	const mark = { head, builtAt: new Date().toISOString(), via, by: "blog-studio" };
	if (via === "fast") mark.copied = copied;
	fs.writeFileSync(BUILD_MARK, JSON.stringify(mark, null, "\t") + "\n", "utf8");
}

function readBuildMark() {
	try {
		return JSON.parse(fs.readFileSync(BUILD_MARK, "utf8"));
	} catch {
		return null;
	}
}

async function commitReachable(sha) {
	if (!/^[0-9a-f]{7,40}$/i.test(String(sha ?? ""))) return false;
	const r = await git("cat-file", "-e", `${sha}^{commit}`);
	return r.code === 0;
}

/** §5.4：dist 可用 = 标记在、标记对应的 commit 还够得着、而且从那次到 HEAD 只动过 public/ */
async function fastPathReason(head, dirty) {
	if (!fs.existsSync(DIST_DIR)) return "没有 dist 目录";
	const mark = readBuildMark();
	if (!mark?.head) return "dist/.blog-studio-build.json 不存在或没有 head 字段";
	if (!(await commitReachable(mark.head))) return `构建标记指向的 ${mark.head} 已经不在这条历史里了（历史被改写过）`;
	if (mark.head !== head) {
		const r = await git("diff", "--name-only", mark.head, head);
		if (r.code !== 0) return `拿不到 ${mark.head}..HEAD 的差异：${r.stderr.trim()}`;
		const changed = r.stdout.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l !== "");
		const outside = changed.filter((f) => !f.startsWith("public/"));
		if (outside.length) return `自上次构建以来 HEAD 变了，而且动过 dist 会受影响的路径：${outside.slice(0, 5).join(", ")}`;
	}
	const outsideDirty = dirty.filter((d) => !d.path.startsWith("public/"));
	if (outsideDirty.length) return `工作区里有 public/ 之外的未提交改动：${outsideDirty.slice(0, 5).map((d) => d.path).join(", ")}`;
	return null;
}

function deployUrl(text) {
	const hits = [...String(text).matchAll(/https:\/\/[a-z0-9.-]+\.pages\.dev/gi)].map((m) => m[0]);
	if (!hits.length) return null;
	// 实测 2026-11-03：本次部署的独立 URL 是 `https://00ee343d.darknight-alp.pages.dev`——
	// 前缀是 8 位 hex + 一个点，不是 hex-短横线。生产别名 `darknight-alp.pages.dev` 没有 hex 前缀。
	const perDeployment = hits.filter((u) => /^https:\/\/[0-9a-f]{6,14}\./i.test(u));
	return (perDeployment.length ? perDeployment : hits).at(-1);
}

async function apiDeploy(req, res, opts = {}) {
	const payload = await readBody(req);
	const { force = false } = payload;
	const mode = opts.mode === "fast" ? "fast" : "full";
	const head = await gitHead();
	const dirty = await gitPorcelain();

	sseOpen(res);
	if (busy) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${busy}` });
		res.end();
		return;
	}
	busy = mode === "fast" ? "快路径部署" : "部署";
	let copied = [];
	try {
		if (payload.dryRun) {
			const reason = mode === "fast" ? await fastPathReason(head, dirty) : null;
			sseSend(res, {
				type: "verdict",
				step: "演练",
				code: 0,
				text:
					mode === "fast"
						? reason
							? `快路径不可用：${reason}`
							: "快路径可用：dist 与当前 HEAD 对得上，只动过 public/"
						: "完整部署可用（演练模式不构建、不上传）",
				dirty,
				reason,
				head,
				buildMark: readBuildMark(),
			});
			return;
		}
		if (!force && dirty.length) {
			sseSend(res, { type: "gate", step: "脏树门禁", code: null, text: `工作区有 ${dirty.length} 处未提交改动`, dirty });
			return;
		}
		if (force && dirty.length) {
			streamLine(res, "脏树门禁", "note", `你选了带着 ${dirty.length} 处未提交改动部署`);
		}

		const who = await runOnce(process.execPath, [binEntry("wrangler"), "whoami"]);
		if (who.code !== 0) {
			const spawnBroke = Boolean(who.spawnError);
			sseSend(res, {
				type: "failed",
				step: "wrangler whoami",
				code: who.code,
				text: spawnBroke
					? `wrangler 没起来（${(who.stderr || "").trim()}）——这是工具的 spawn 问题，不是登录态问题。入口：${binEntry("wrangler")}`
					: `wrangler 登录态有问题，先去 Cloudflare 重新登录（wrangler login）再部署。\n${(who.stderr || who.stdout).trim()}`,
			});
			return;
		}
		streamLine(res, "wrangler whoami", "done", "退出码 0 · 登录态可用", 0);

		if (mode === "fast") {
			const reason = await fastPathReason(head, dirty);
			if (reason) {
				streamLine(res, "快路径门禁", "note", `快路径被拒绝：${reason}`);
				sseSend(res, { type: "fallback", step: "快路径门禁", code: null, text: `快路径不可用（${reason}），改走完整构建` });
				if (!(await runBuildSteps(res))) return;
				await writeBuildMark(head, "full");
			} else {
				copied = await copyPublicFiles(res, payload.files);
				if (!copied.length) {
					sseSend(res, { type: "failed", step: "快路径", code: null, text: "public/ 里没有要拷贝的改动，走完整构建更安全" });
					return;
				}
				await writeBuildMark(head, "fast", copied);
			}
		} else {
			if (!(await runBuildSteps(res))) return;
			await writeBuildMark(head, "full");
		}

		const up = await runStep(res, UPLOAD_STEP);
		if (up.code !== 0) {
			sseSend(res, { type: "failed", step: UPLOAD_STEP.label, code: up.code, text: "上传失败" });
			return;
		}
		const url = deployUrl(up.stdout + up.stderr);
		sseSend(res, {
			type: "result",
			step: "Pages",
			code: 0,
			text: `本次部署 URL ${url || "(没从日志里认出来)"}`,
			url,
			head,
			copied,
		});
		streamLine(res, "收尾", "note", `HEAD ${head}`);
		if (url) {
			const probe = await fetchWithTimeout(`${url}/robots.txt`);
			streamLine(
				res,
				"校验",
				"note",
				probe.ok
					? `${url}/robots.txt → HTTP ${probe.status}（本次部署的 URL 已经生效；域名 darknight.website 那层可能还要几秒）`
					: `取 ${url}/robots.txt 失败：${probe.error || `HTTP ${probe.status}`}`,
			);
			const domain = await fetchWithTimeout(`https://darknight.website/`);
			streamLine(
				res,
				"校验",
				"note",
				`域名 darknight.website → HTTP ${domain.status}${domain.ok ? "（公网可达）" : `：${domain.error || ""}`}`,
			);
		}
		sseSend(res, { type: "done", step: "部署", code: 0, text: "完成", head, url });
	} finally {
		busy = null;
		res.end();
	}
}

async function copyPublicFiles(res, files) {
	const list = Array.isArray(files) ? files : [];
	const done = [];
	for (const f of list) {
		const rel = String(f).trim().replace(/\\/g, "/");
		if (!rel.startsWith("public/")) {
			streamLine(res, "拷贝", "note", `跳过不在 public/ 里的路径：${rel}`);
			continue;
		}
		const abs = fs.realpathSync(path.resolve(BLOG_ROOT, rel));
		if (!inside(PUBLIC_DIR, abs)) {
			streamLine(res, "拷贝", "note", `跳过越出 public/ 的路径：${rel}`);
			continue;
		}
		const dest = path.join(DIST_DIR, path.relative(PUBLIC_DIR, abs));
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(abs, dest);
		const label = rel.replace(/^public\//, "");
		done.push(label);
		streamLine(res, "拷贝", "stdout", `${label} → dist/${label}`);
	}
	return done;
}

async function fetchWithTimeout(url, ms = 15000) {
	try {
		const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
		return { ok: res.ok, status: res.status };
	} catch (err) {
		return { ok: false, status: 0, error: String(err?.message || err) };
	}
}

async function apiBuild(req, res) {
	const head = await gitHead();
	sseOpen(res);
	if (busy) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${busy}` });
		res.end();
		return;
	}
	busy = "构建";
	try {
		if (await runBuildSteps(res)) {
			await writeBuildMark(head);
			sseSend(res, { type: "done", step: "构建", code: 0, text: `构建完成，标记已写入 dist/.blog-studio-build.json`, head });
		}
	} finally {
		busy = null;
		res.end();
	}
}

async function apiIndexNow(req, res) {
	sseOpen(res);
	const head = await gitHead();
	const step = { label: "indexnow", script: "scripts/indexnow.mjs" };
	const r = await runStep(res, step);
	if (r.code !== 0) {
		sseSend(res, { type: "failed", step: "indexnow", code: r.code, text: "推送失败" });
	} else {
		sseSend(res, { type: "done", step: "indexnow", code: 0, text: "推送完成", head });
	}
	res.end();
}

async function apiDev(req, res) {
	sseOpen(res);
	const probe = await portBusy(4321);
	if (probe) {
		streamLine(res, "astro dev", "note", "4321 已经在听了，直接打开 http://127.0.0.1:4321 就行（可能是别的 astro dev 进程）");
		res.end();
		return;
	}
	const step = { label: "astro dev", pkg: "astro", tail: ["dev"] };
	const args = stepArgs(step);
	streamLine(res, step.label, "start", `$ node ${args.join(" ")}`);
	const child = spawn(process.execPath, args, { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true });
	const onData = makeStreamer(res, step.label);
	child.stdout.on("data", (b) => onData("stdout", b.toString("utf8")));
	child.stderr.on("data", (b) => onData("stderr", b.toString("utf8")));
	child.on("error", (err) => streamLine(res, step.label, "stderr", String(err?.message || err)));
	child.on("close", (code) => {
		sseSend(res, { type: "done", step: step.label, code, text: `astro dev 退出，退出码 ${code}` });
		res.end();
	});
	const kill = () => {
		try {
			child.kill();
		} catch {}
	};
	res.on("close", kill);
	res.on("error", kill);
}

async function apiFields(res) {
	sendJson(res, 200, { fields: FIELDS.map((f) => ({ ...f })), count: FIELDS.length });
}

// ---------------------------------------------------------------------------
// 7. 路由
// ---------------------------------------------------------------------------

const GET_ROUTES = {
	"/api/posts": (req, res, q) => apiPosts(res),
	"/api/post": (req, res, q) => apiPost(res, q),
	"/api/images": (req, res) => apiImages(res),
	"/api/git/status": (req, res) => apiGitStatus(res),
	"/api/fields": (req, res) => apiFields(res),
	"/api/quarantine": (req, res) => apiQuarantineList(res),
};

const POST_ROUTES = {
	"/api/post": apiSavePost,
	"/api/post/new": (req, res) => apiNewPost(req, res),
	"/api/post/quarantine": (req, res) => apiQuarantine(req, res),
	"/api/post/restore": (req, res) => apiRestore(req, res),
	"/api/git/commit": (req, res) => apiCommit(req, res),
	"/api/open": apiOpen,
	"/api/build": apiBuild,
	"/api/deploy": (req, res) => apiDeploy(req, res, { mode: "full" }),
	"/api/deploy/fast": (req, res) => apiDeploy(req, res, { mode: "fast" }),
	"/api/indexnow": apiIndexNow,
	"/api/dev": apiDev,
};

async function serveIndex(res) {
	const file = path.join(WEB_DIR, "index.html");
	if (!fs.existsSync(file)) {
		sendJson(res, 404, { error: "缺 web/index.html" });
		return;
	}
	const buf = fs.readFileSync(file);
	res.writeHead(200, {
		"Content-Type": "text/html; charset=utf-8",
		"Content-Length": buf.length,
		"Cache-Control": "no-store, must-revalidate",
	});
	res.end(buf);
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
	const route = url.pathname;
	try {
		if (req.method === "GET" && (route === "/" || route === "/index.html")) {
			await serveIndex(res);
			return;
		}
		if (req.method === "GET" && GET_ROUTES[route]) {
			await GET_ROUTES[route](req, res, url.searchParams);
			return;
		}
		if (req.method === "POST" && POST_ROUTES[route]) {
			await POST_ROUTES[route](req, res, url.searchParams);
			return;
		}
		if (route === "/favicon.ico") {
			res.writeHead(204).end();
			return;
		}
		sendJson(res, 404, { error: `没有这个接口：${req.method} ${route}` });
	} catch (err) {
		const { status, body } = mapError(err);
		if (res.headersSent) {
			sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
			res.end();
			return;
		}
		sendJson(res, status, body);
		if (status === 500) console.error("[blog-studio]", err);
	}
});

async function assertPortFree() {
	if (await portBusy(PORT)) {
		console.error(
			`端口 ${PORT} 已被占用（4323 是上游 Post Studio，4321 是 astro dev）。\n` +
				`blog-studio 不自动换端口——换了就找不到界面。请关掉占用它的进程，或用 BLOG_STUDIO_PORT 显式指定。`,
		);
		process.exit(1);
	}
}

await assertPortFree();
try {
	fs.realpathSync(POSTS_DIR);
} catch {
	console.error(`找不到博客的文章目录：${POSTS_DIR}\n用 BLOG_ROOT 指到博客仓库根目录。`);
	process.exit(1);
}

server.listen(PORT, HOST, async () => {
	const head = await gitHead().catch(() => "(拿不到 HEAD)");
	console.log(`blog-studio  http://${HOST}:${PORT}`);
	console.log(`  博客仓库  ${BLOG_ROOT}`);
	console.log(`  文章目录  ${repoRel(POSTS_DIR)}（${postsService.listPostFiles().length} 篇）`);
	console.log(`  HEAD      ${head}`);
	console.log(`  字段      ${FIELDS.length} 个（core ${FIELDS.filter((f) => f.tier === "core").length} / more ${FIELDS.filter((f) => f.tier === "more").length} / internal ${FIELDS.filter((f) => f.tier === "internal").length}）`);
});
