// robots.txt 的纯解析与判定——不碰网络、不碰磁盘，收录体检的结论全从这里出。
// 为什么要自己写而不用现成库：要看的是"线上比仓库多了哪些 Disallow: /"，
// 而 Cloudflare 注入的那块里有两处反直觉的写法（`User-agent: *` 出现两次、
// 连续两行 UA 共用一条规则），按行瞎匹配会把 Awario 数成两条、把托管默认块判成屏蔽。
// 规则语义按 robots.org 草案 + Google 的实现：字段大小写不敏感、`#` 起注释、CRLF、
// 未识别字段（Content-Signal / Crawl-delay）不参与判定。

const RULE_FIELDS = new Set(["allow", "disallow"]);

function stripComment(line) {
	const s = line.trim();
	if (s.startsWith("#")) return "";
	const hash = s.search(/\s#/);
	return hash === -1 ? s : s.slice(0, hash).trim();
}

function splitField(line) {
	const i = line.indexOf(":");
	if (i === -1) return null;
	return [line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()];
}

function isBlockedGroup(rules) {
	const denyRoot = rules.some((r) => r.field === "disallow" && r.value === "/");
	const allowRoot = rules.some((r) => r.field === "allow" && r.value === "/");
	return denyRoot && !allowRoot;
}

/** → { groups: [{ uas: [String], rules: [{field,value}], blocked: Boolean }], sitemaps: [String] } */
export function parseRobots(text) {
	const groups = [];
	const sitemaps = [];
	if (typeof text !== "string") return { groups, sitemaps };
	let current = null;
	const open = () => {
		current = { uas: [], rules: [] };
		groups.push(current);
	};
	for (const raw of text.split("\n")) {
		const line = stripComment(raw);
		if (!line) continue;
		const parts = splitField(line);
		if (!parts) continue;
		const [field, value] = parts;
		if (field === "sitemap") {
			if (value) sitemaps.push(value);
			continue;
		}
		if (field === "user-agent") {
			// 规则已经出现，再来的 UA 行属于下一个块；否则是同一个块的并列 UA。
			if (!current || current.rules.length) open();
			if (value) current.uas.push(value);
			continue;
		}
		if (!RULE_FIELDS.has(field)) continue;
		if (!current) open();
		current.rules.push({ field, value });
	}
	for (const g of groups) g.blocked = isBlockedGroup(g.rules);
	return { groups, sitemaps };
}

/** 被 `Disallow: /` 挡掉的 UA，排序去重；`*` 也照实列出来（那是全站屏蔽）。 */
export function blockedUas(text) {
	const out = new Set();
	for (const g of parseRobots(text).groups) {
		if (g.blocked) for (const ua of g.uas) out.add(ua);
	}
	return [...out].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

/** UA 匹配按真实写法来：大小写不敏感 + 前缀（`Googlebot/2.1` 命中 `Googlebot`）。 */
function matches(ua, token) {
	const a = ua.toLowerCase();
	const t = token.toLowerCase();
	return a === t || a.startsWith(t);
}

/** 单个 UA 在这份 robots 里的实际待遇 → blocked | allowed | unlisted（没任何块管它）。
 *  显式块优先于 `*`；同类里只要有一个屏蔽块就按屏蔽算（宁可信其严）。 */
export function evaluateUa(parsed, ua) {
	let explicit = null;
	let explicitVia = null;
	let star = null;
	for (const g of parsed.groups) {
		const hit = g.uas.find((t) => t !== "*" && ua && matches(ua, t));
		if (hit) {
			if (!explicit || g.blocked) {
				explicit = g;
				explicitVia = hit;
			}
		} else if (g.uas.includes("*")) {
			if (!star || g.blocked) star = g;
		}
	}
	if (explicit) return { ua, state: explicit.blocked ? "blocked" : "allowed", via: explicitVia };
	if (star) return { ua, state: star.blocked ? "blocked" : "allowed", via: "*" };
	return { ua, state: "unlisted", via: null };
}

export function evaluateUas(text, uas) {
	const parsed = parseRobots(text);
	return uas.map((ua) => evaluateUa(parsed, ua));
}

export function groupSummary(text) {
	const { groups } = parseRobots(text);
	const blocked = groups.filter((g) => g.blocked);
	return { groups: groups.length, blockedGroups: blocked.length, blockedUas: new Set(blocked.flatMap((g) => g.uas)).size };
}

/** 线上 vs 仓库：多出来的屏蔽是平台注入的，少掉的是被放开的。 */
export function compareRobots(repoText, liveText) {
	const repoBlocked = blockedUas(repoText);
	const liveBlocked = blockedUas(liveText);
	const inSet = (list, ua) => list.some((x) => x.toLowerCase() === ua.toLowerCase());
	return {
		repoBlocked,
		liveBlocked,
		injected: liveBlocked.filter((ua) => !inSet(repoBlocked, ua)),
		released: repoBlocked.filter((ua) => !inSet(liveBlocked, ua)),
		open: blockedUas(liveText).filter((ua) => !inSet(repoBlocked, ua)).length === 0,
	};
}
