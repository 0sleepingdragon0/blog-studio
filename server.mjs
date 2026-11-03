#!/usr/bin/env node
// blog-studio —— 零 npm 依赖的博客写作 / 部署工具后端。只监听 127.0.0.1。
// 真相在磁盘上的 .md 里，这里没有数据库。

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import {
	BLOG_ROOT, POSTS_DIR, PUBLIC_DIR,
	WEB_DIR, HOST, PORT,
} from "./src/config.mjs";
import {
	apiError, sendJson, sseSend, readBody, mapError,
} from "./src/http/respond.mjs";
import { FIELDS } from "./src/posts/schema.mjs";
import * as postsService from "./src/posts/service.mjs";
import { GET as postsGET, POST as postsPOST } from "./src/posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "./src/repo/routes.mjs";
import { POST as deployPOST } from "./src/deploy/routes.mjs";
import { resolveAny, repoRel } from "./src/shared/paths.mjs";
import { childEnv, gitHead } from "./src/shared/proc.mjs";
import { portBusy } from "./src/shared/net.mjs";

// ---------------------------------------------------------------------------
// 3. 编辑器可执行文件探测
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
// 4. 图片清单与编辑器逃生口（media / editor 域，Task 10 抽走）
// ---------------------------------------------------------------------------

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
// 6. 路由
// ---------------------------------------------------------------------------

// apiImages 的签名是 (res)，路由回调拿到的是 (req, res, query)——少这一层适配，res 会变成 req。
const GET_ROUTES = { ...postsGET, ...repoGET, "/api/images": (req, res) => apiImages(res) };

const POST_ROUTES = {
	...postsPOST,
	...repoPOST,
	...deployPOST,
	"/api/open": apiOpen,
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
