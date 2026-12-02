// 组装层：把六个域的路由合成唯一一张总表，起服务，打横幅。
// preflight 承担端口与文章目录检查——语义与重构前 server.mjs 尾部完全一致（含 process.exit(1)）。
import fs from "node:fs";

import { BLOG_ROOT, POSTS_DIR, HOST, PORT, WEB_DIR } from "./config.mjs";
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

const GET = { ...postsGET, ...repoGET, ...mediaGET, ...specPagesGET, ...statsGET, ...searchGET, ...deployGET, ...friendsGET, ...configGET, ...musicGET, ...toolsGET, ...changelogGET };
const POST = { ...postsPOST, ...repoPOST, ...editorPOST, ...deployPOST, ...specPagesPOST, ...mediaPOST, ...friendsPOST, ...configPOST, ...musicPOST, ...toolsPOST, ...changelogPOST };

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

export async function preflight() {
	if (await portBusy(PORT)) {
		console.error(
			`端口 ${PORT} 已被占用（4323 是上游 Post Studio，4321 是 astro dev）。\n` +
				`blog-studio 不自动换端口——换了就找不到界面。请关掉占用它的进程，或用 BLOG_STUDIO_PORT 显式指定。`,
		);
		process.exit(1);
	}
	try {
		fs.realpathSync(POSTS_DIR);
	} catch {
		console.error(`找不到博客的文章目录：${POSTS_DIR}\n用 BLOG_ROOT 指到博客仓库根目录。`);
		process.exit(1);
	}
}

export async function start() {
	await preflight();
	const app = createApp({
		GET,
		POST,
		serveIndex,
		staticHandler: (req, res, pathname) => serveStatic(res, pathname) || serveVendor(res, pathname),
	});
	app.listen(PORT, HOST, async () => {
		const head = await gitHead().catch(() => "(拿不到 HEAD)");
		console.log(`blog-studio  http://${HOST}:${PORT}`);
		console.log(`  博客仓库  ${BLOG_ROOT}`);
		console.log(`  文章目录  ${repoRel(POSTS_DIR)}（${postsService.listPostFiles().length} 篇）`);
		console.log(`  HEAD      ${head}`);
		console.log(`  字段      ${FIELDS.length} 个（core ${FIELDS.filter((f) => f.tier === "core").length} / more ${FIELDS.filter((f) => f.tier === "more").length} / internal ${FIELDS.filter((f) => f.tier === "internal").length}）`);
	});
}
