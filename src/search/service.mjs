// 收录体检（ROADMAP G）：全程只读——线上取几个公开文件、跟本地 dist 对账，
// 不写博客仓库、不需要任何账号或 token。判定逻辑在 robots.mjs / sitemap.mjs（纯函数、可单测），
// 这一层只负责取字节和拼报告。
// 依赖规则 2：不 import node:http、拿不到 req/res。
import fs from "node:fs";
import path from "node:path";

import { DIST_DIR, PUBLIC_DIR, BUILD_MARK, HISTORY_FILE, SITE_ORIGIN, PAGES_ORIGIN } from "../config.mjs";
import { apiError } from "../http/respond.mjs";
import { fetchText } from "../shared/net.mjs";
import { groupSummary, compareRobots, evaluateUas } from "./robots.mjs";
import { extractLocs, originOf, rewriteOrigin, reconcile } from "./sitemap.mjs";

// Cloudflare 那 31 个托管块主要是 AI 爬虫；控制台放开之后人真正想确认的是搜索引擎。
// Sogou / 360 那类没有独立块（落到 `*`），列出来是为了说明"没单独屏蔽"不等于"单独放行"。
const WATCHED_UAS = ["Googlebot", "GoogleOther", "Bingbot", "Baiduspider", "Sogou web spider", "YandexBot", "DuckDuckBot"];

const CHILD_CAP = 4;

function readLocal(file) {
	try {
		return { exists: true, text: fs.readFileSync(file, "utf8") };
	} catch {
		return { exists: false, text: null };
	}
}

/** 把 <loc> 的绝对 URL 折成 dist 下的相对路径。解析不了、或者想往上跳的一律 null——不猜。 */
function distPathOf(url) {
	if (!originOf(url)) return null;
	try {
		const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, "");
		if (!rel || rel.split("/").includes("..")) return null;
		return rel;
	} catch {
		return null;
	}
}

/** dist 那份 robots.txt 当"仓库意图"的基线（源是 src/pages/robots.txt.ts 的模板，解析 TS 不值当）。
 *  基线会随构建走，所以顺手把构建标记带出来，让人知道这份是不是过期产物。 */
function readBaseline() {
	const robots = readLocal(path.join(DIST_DIR, "robots.txt"));
	const mark = readLocal(BUILD_MARK);
	let markJson = null;
	if (mark.text) {
		try {
			markJson = JSON.parse(mark.text);
		} catch {
			markJson = { parseError: true };
		}
	}
	const index = readLocal(path.join(DIST_DIR, "sitemap-index.xml"));
	const children = extractLocs(index.text).flatMap((url) => {
		const rel = distPathOf(url);
		return rel ? [{ url, file: path.join(DIST_DIR, rel) }] : [];
	});
	const files = children.map((c) => {
		const f = readLocal(c.file);
		return { name: path.basename(c.file), exists: f.exists, urls: f.exists ? extractLocs(f.text).length : 0, locs: f.exists ? extractLocs(f.text) : [] };
	});
	return {
		robots: robots.exists ? { bytes: robots.text.length, ...groupSummary(robots.text), text: robots.text } : null,
		mark: markJson,
		sitemap: { indexExists: index.exists, files, urls: files.flatMap((f) => f.locs) },
	};
}

/** IndexNow 密钥文件的识别规则和博客里 scripts/indexnow.mjs 一致：public/ 下文件名（去掉扩展名）等于内容的那个 .txt。 */
function findIndexnowKey() {
	let entries = [];
	try {
		entries = fs.readdirSync(PUBLIC_DIR).filter((n) => n.endsWith(".txt"));
	} catch {
		return { key: null, note: `读不到 ${PUBLIC_DIR}` };
	}
	for (const name of entries) {
		const body = fs.readFileSync(path.join(PUBLIC_DIR, name), "utf8").trim();
		if (body && body === name.slice(0, -4)) return { key: body, file: name, note: null };
	}
	return { key: null, file: null, note: entries.length ? `public/ 里有 ${entries.length} 个 .txt，但没有文件名等于内容的（IndexNow 所有权文件）` : "public/ 下没有 .txt" };
}

async function probeSitemap(origin, baseline) {
	const indexPath = originOf(baseline.sitemap.files[0]?.url) ? rewriteOrigin(baseline.sitemap.files[0].url, origin) : null;
	const index = await fetchText(`${origin}/sitemap-index.xml`);
	const liveChildren = index.ok ? extractLocs(index.body) : [];
	const locOrigin = [...new Set(liveChildren.map(originOf).filter(Boolean))];
	const targets = liveChildren.length ? liveChildren.slice(0, CHILD_CAP) : indexPath ? [indexPath] : [];
	const parts = await Promise.all(
		targets.map(async (url) => {
			const r = await fetchText(url);
			return { url: rewriteOrigin(url, origin), ok: r.ok, status: r.status, urls: r.ok ? extractLocs(r.body).length : 0, locs: r.ok ? extractLocs(r.body) : [] };
		}),
	);
	const live = parts.flatMap((p) => p.locs);
	return {
		index: { ok: index.ok, status: index.status, error: index.error },
		childCount: liveChildren.length,
		// 子 sitemap 的 <loc> 写的是哪个站——在 Pages 别名上取到的 index 仍指向域名，说明索引会引回域名。
		locOrigin,
		parts: parts.map((p) => ({ url: p.url, ok: p.ok, status: p.status, urls: p.urls })),
		reconcile: baseline.sitemap.urls.length || live.length ? reconcile(baseline.sitemap.urls, live) : null,
	};
}

async function probeTarget(label, origin, baseline) {
	const robots = await fetchText(`${origin}/robots.txt`);
	const robotsOk = robots.ok && typeof robots.body === "string";
	const key = findIndexnowKey();
	const keyProbe = key.key ? await fetchText(`${origin}/${key.key}.txt`) : null;
	return {
		label,
		origin,
		robots: robotsOk
			? {
					ok: true,
					status: robots.status,
					bytes: robots.body.length,
					...groupSummary(robots.body),
					compare: baseline.robots ? compareRobots(baseline.robots.text, robots.body) : null,
					watched: evaluateUas(robots.body, WATCHED_UAS),
				}
			: { ok: false, status: robots.status, error: robots.error || `HTTP ${robots.status}` },
		sitemap: baseline.sitemap.indexExists ? await probeSitemap(origin, baseline) : null,
		key: key.key
			? {
					file: key.file,
					ok: keyProbe.ok,
					status: keyProbe.status,
					matches: keyProbe.ok && (keyProbe.body || "").trim() === key.key,
					error: keyProbe.error,
				}
			: { file: null, note: key.note },
	};
}

function lastOf(history, kind) {
	for (let i = history.length - 1; i >= 0; i -= 1) if (history[i]?.kind === kind) return history[i];
	return null;
}

function verdictLines(baseline, targets, indexnow) {
	const out = [];
	if (!baseline.robots) {
		out.push("dist/robots.txt 不存在——先跑一次构建：体检需要一份「仓库意图」的基线，才能判断哪些屏蔽是平台注入的。");
	} else {
		out.push(`基线（dist 那份）：${baseline.robots.groups} 个块，${baseline.robots.blockedGroups} 个屏蔽块——仓库自己没有屏蔽任何爬虫。`);
	}
	if (baseline.mark?.head) {
		out.push(`构建标记 head ${String(baseline.mark.head).slice(0, 8)}（${baseline.mark.builtAt || "无时间"}）——基线来自那次构建，之后的改动没算进来。`);
	} else {
		out.push("dist/.blog-studio-build.json 不存在或没有 head——这份 dist 证明不了对应当前 HEAD，基线按过期看待（快路径同样会被拒）。");
	}
	for (const t of targets) {
		if (!t.robots.ok) {
			out.push(`${t.label}：robots.txt 取不到（${t.robots.error}）——DNS 或网络问题，这一项没结论。`);
			continue;
		}
		const cmp = t.robots.compare;
		if (!cmp) continue;
		if (cmp.open) {
			out.push(`${t.label}：robots.txt ${t.robots.bytes} B、${t.robots.groups} 个块，没有多出屏蔽规则——和 dist 那份一致。`);
		} else {
			const uas = cmp.injected.slice(0, 6).join(" / ") + (cmp.injected.length > 6 ? " …" : "");
			out.push(`${t.label}：${cmp.injected.length} 个 UA 被 \`Disallow: /\` 挡在站外（${t.robots.blockedGroups} 个规则块）——Cloudflare 控制台那半边还没放开。挡的是：${uas}`);
		}
		const blocked = t.robots.watched.filter((w) => w.state === "blocked");
		const passed = t.robots.watched.filter((w) => w.state === "allowed");
		out.push(`${t.label} 重点爬虫：${passed.map((w) => `${w.ua} 放行${w.via === "*" ? "(走 *)" : ""}`).join("、") || "无"}；${blocked.map((w) => `${w.ua} 屏蔽`).join("、") || "无屏蔽"}`);
		if (!t.sitemap) {
			out.push(`${t.label}：dist 里没有 sitemap-index.xml，没有可比的站点地图——先跑一次构建。`);
		} else if (t.sitemap.index?.ok) {
			const rec = t.sitemap.reconcile;
			out.push(
				rec
					? `${t.label} sitemap：dist ${rec.dist} 条 URL，线上取到 ${rec.live} 条 → ${rec.match ? "对得上" : `对不上（线上缺 ${rec.missing.length} 条、多 ${rec.extra.length} 条）`}`
					: `${t.label} sitemap-index 可取，但子 sitemap 一条 URL 都没读到——先确认构建产物在。`,
			);
			const foreign = t.sitemap.locOrigin.filter((o) => o !== t.origin);
			if (foreign.length) out.push(`${t.label} 的子 sitemap <loc> 写的是 ${foreign.join(" / ")}——从这个地址进来也会被打回那个域名（sitemap 的 loc 就是搜索引擎认的规范地址）。`);
		} else {
			out.push(`${t.label} sitemap-index.xml 取不到（HTTP ${t.sitemap.index?.status ?? "?"}）——搜索引擎拿不到站点地图。`);
		}
		if (t.key.file) {
			out.push(
				t.key.matches
					? `${t.label}：IndexNow 密钥文件 ${t.key.file} 可取且内容一致——所有权仍有效。`
					: `${t.label}：IndexNow 密钥文件 ${t.key.file} 取不到或内容不对（HTTP ${t.key.status}${t.key.error ? `，${t.key.error}` : ""}）——推送会被拒。`,
			);
		} else {
			out.push(`${t.label}：${indexnow.note || "找不到 IndexNow 密钥文件"}`);
		}
	}
	if (indexnow.lastPush) {
		out.push(`上次 IndexNow 推送：${indexnow.lastPush.at} → HTTP ${indexnow.lastPush.code}（工具本地记录，不代表搜索引擎已收录）`);
	} else {
		out.push("还没有 IndexNow 推送记录——history/deploy.json 里没这类条目（推送一次就有了）。");
	}
	out.push("Bing / Google 的收录数要各自的站长平台 API，本轮不做：工具能查的到这里为止。");
	return out;
}

export async function searchCheck() {
	if (!SITE_ORIGIN || !PAGES_ORIGIN) {
		throw apiError(400, "还没配置站点地址：先到设置页填上「站点域名」和「Pages 别名」再做收录体检");
	}
	const baseline = readBaseline();
	const key = findIndexnowKey();
	const targets = await Promise.all([probeTarget(`域名 ${SITE_ORIGIN}`, SITE_ORIGIN, baseline), probeTarget(`Pages 别名 ${PAGES_ORIGIN}`, PAGES_ORIGIN, baseline)]);
	let history = [];
	try {
		const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
		history = Array.isArray(parsed) ? parsed : [];
	} catch {
		history = [];
	}
	const indexnow = { key: key.key, file: key.file, note: key.note, lastPush: lastOf(history, "indexnow"), lastDeploy: lastOf(history, "deploy") };
	return {
		at: new Date().toISOString(),
		readOnly: true,
		watchedUas: WATCHED_UAS,
		dist: {
			robots: baseline.robots ? { bytes: baseline.robots.bytes, groups: baseline.robots.groups, blockedGroups: baseline.robots.blockedGroups, blockedUas: baseline.robots.blockedUas } : null,
			mark: baseline.mark,
			sitemap: { indexExists: baseline.sitemap.indexExists, files: baseline.sitemap.files.map((f) => ({ name: f.name, exists: f.exists, urls: f.urls })), urls: baseline.sitemap.urls.length },
		},
		targets,
		indexnow,
		verdicts: verdictLines(baseline, targets, indexnow),
	};
}
