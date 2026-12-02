// 组装层：把六个域的路由合成唯一一张总表，起服务，打横幅。
// preflight 承担端口与文章目录检查——语义与重构前 server.mjs 尾部完全一致（含 process.exit(1)）。
import fs from "node:fs";

import { BLOG_ROOT, POSTS_DIR, HOST, PORT, WEB_DIR } from "./config.mjs";
import { GET as setupGET, POST as setupPOST } from "./setup/routes.mjs";
import { loadAndApply } from "./setup/settings.mjs";
import { sendJson } from "./http/respond.mjs";
import { createApp } from "./http/server.mjs";
import { serveStatic } from "./http/static.mjs";
import { serveVendor } from "./http/vendor.mjs";
import { FIELDS } from "./posts/schema.mjs";
import * as postsService from "./posts/service.mjs";
import { GET as postsGET, POST as postsPOST } from "./posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "./repo/routes.mjs";
import { GET as mediaGET, POST as mediaPOST } from "./media/routes.mjs";
import { GET as specPagesGET, POST as specPagesPOST } from "./spec-pages/routes.mjs";
import { GET as statsGET } from "./stats/routes.mjs";
import { GET as searchGET } from "./search/routes.mjs";
import { GET as friendsGET, POST as friendsPOST } from "./friends/routes.mjs";
import { GET as configGET, POST as configPOST } from "./config-forms/routes.mjs";
import { GET as musicGET, POST as musicPOST } from "./music/routes.mjs";
import { GET as toolsGET, POST as toolsPOST } from "./tools/routes.mjs";
import { GET as changelogGET, POST as changelogPOST } from "./changelog/routes.mjs";
import { POST as editorPOST } from "./editor/routes.mjs";
import { GET as deployGET, POST as deployPOST } from "./deploy/routes.mjs";
import { repoRel } from "./shared/paths.mjs";
import { gitHead } from "./shared/proc.mjs";
import { portBusy } from "./shared/net.mjs";
import path from "node:path";

const GET = { ...setupGET, ...postsGET, ...repoGET, ...mediaGET, ...specPagesGET, ...statsGET, ...searchGET, ...deployGET, ...friendsGET, ...configGET, ...musicGET, ...toolsGET, ...changelogGET };
const POST = { ...setupPOST, ...postsPOST, ...repoPOST, ...editorPOST, ...deployPOST, ...specPagesPOST, ...mediaPOST, ...friendsPOST, ...configPOST, ...musicPOST, ...toolsPOST, ...changelogPOST };

async function servePage(res, name) {
	const file = path.join(WEB_DIR, name);
	if (!fs.existsSync(file)) {
		sendJson(res, 404, { error: `缺 web/${name}` });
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

async function serveIndex(res) {
	return servePage(res, "index.html");
}

function setupRequired() {
	if (!BLOG_ROOT) return true;
	try {
		return !fs.statSync(POSTS_DIR).isDirectory();
	} catch {
		return true;
	}
}

/** 未配置（或博客目录被移走）时只放设置页与设置 API；
 *  "/" 重定向到 /setup，其它接口一律 409 并带 setup 标记，前端可据此跳转。 */
async function guard(req, res, route) {
	if (!setupRequired()) return false;
	if (route === "/setup" || route === "/setup.html") return false;
	if (route.startsWith("/api/setup")) return false;
	if (route === "/" || route === "/index.html") {
		res.writeHead(302, { Location: "/setup", "Cache-Control": "no-store" });
		res.end();
		return true;
	}
	if (route.startsWith("/api/") || req.method !== "GET") {
		sendJson(res, 409, { error: "还没完成设置：先在设置页选择博客仓库目录", setup: true });
		return true;
	}
	return false;
}

export async function preflight() {
	if (await portBusy(PORT)) {
		console.error(
			`端口 ${PORT} 已被占用（4323 是上游 Post Studio，4321 是 astro dev）。\n` +
				`blog-studio 不自动换端口——换了就找不到界面。请关掉占用它的进程，或用 BLOG_STUDIO_PORT 显式指定。`,
		);
		process.exit(1);
	}
}

export async function start() {
	const settings = loadAndApply();
	await preflight();
	GET["/setup"] = (req, res) => servePage(res, "setup.html");
	const app = createApp({
		GET,
		POST,
		serveIndex,
		guard,
		staticHandler: (req, res, pathname) => serveStatic(res, pathname) || serveVendor(res, pathname),
	});
	app.listen(PORT, HOST, async () => {
		console.log(`blog-studio  http://${HOST}:${PORT}`);
		if (setupRequired()) {
			console.log(`  未配置：打开 http://${HOST}:${PORT}/setup 选择博客仓库目录`);
			if (settings.error) console.log(`  设置文件问题：${settings.error}`);
			else if (settings.blogRoot) console.log(`  博客目录不可用：${settings.valid?.error || BLOG_ROOT}`);
			return;
		}
		const head = await gitHead().catch(() => "(拿不到 HEAD)");
		console.log(`  博客仓库  ${BLOG_ROOT}`);
		console.log(`  设置文件  ${settings.settingsFile}${settings.envOverride ? "（BLOG_ROOT 环境变量优先）" : ""}`);
		console.log(`  文章目录  ${repoRel(POSTS_DIR)}（${postsService.listPostFiles().length} 篇）`);
		console.log(`  HEAD      ${head}`);
		console.log(`  字段      ${FIELDS.length} 个（core ${FIELDS.filter((f) => f.tier === "core").length} / more ${FIELDS.filter((f) => f.tier === "more").length} / internal ${FIELDS.filter((f) => f.tier === "internal").length}）`);
	});
}
