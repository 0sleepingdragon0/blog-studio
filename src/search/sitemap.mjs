// sitemap 的纯解析与对账——收录体检用它判断"线上那份和 dist 那份是不是同一批 URL"。
// 不碰网络：取字节是 service.mjs 的活，这里只吃字符串。

const LOC_RE = /<loc>([\s\S]*?)<\/loc>/gi;

function unescapeEntity(text) {
	return text.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/gi, "&");
}

/** 取出全部 <loc>（顺序保留），解码 XML 实体、去首尾空白。 */
export function extractLocs(xml) {
	if (typeof xml !== "string") return [];
	const out = [];
	for (const m of xml.matchAll(LOC_RE)) {
		const url = unescapeEntity(m[1]).trim();
		if (url) out.push(url);
	}
	return out;
}

export function originOf(url) {
	try {
		const u = new URL(url);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		return u.origin;
	} catch {
		return null;
	}
}

/** 只在拿得到绝对 URL 时换 origin；相对路径或垃圾原样返回（调用方自己知道取不到）。 */
export function rewriteOrigin(url, origin) {
	const base = originOf(url);
	if (!base) return url;
	return origin + url.slice(base.length);
}

/** 比 URL 集合：忽略尾部斜杠差异（/posts/b 与 /posts/b/ 是同一个页面），去重。 */
function key(url) {
	const trimmed = url.trim().replace(/\/+$/, "");
	return trimmed.toLowerCase() || "/";
}

/** → { dist, live, missing: dist 有线上没有, extra: 线上有 dist 没有, match } 计数用去重后的集合大小。 */
export function reconcile(distUrls, liveUrls) {
	const distList = Array.isArray(distUrls) ? distUrls : [];
	const liveList = Array.isArray(liveUrls) ? liveUrls : [];
	const liveKeys = new Set(liveList.map(key));
	const distKeys = new Set(distList.map(key));
	const seenMissing = new Set();
	const missing = [];
	for (const url of distList) {
		const k = key(url);
		if (liveKeys.has(k) || seenMissing.has(k)) continue;
		seenMissing.add(k);
		missing.push(url);
	}
	const seenExtra = new Set();
	const extra = [];
	for (const url of liveList) {
		const k = key(url);
		if (distKeys.has(k) || seenExtra.has(k)) continue;
		seenExtra.add(k);
		extra.push(url);
	}
	return { dist: distKeys.size, live: liveKeys.size, missing, extra, match: missing.length === 0 && extra.length === 0 };
}
