// sitemap 对账的纯函数测试（收录体检，ROADMAP G）。
//  实测 2026-12-02：dist/sitemap-index.xml 只有一个子 sitemap，里面 25 条 <loc>，
//  全部写成 https://darknight.website/…——去 Pages 别名探测时必须换 origin，
//  否则测的还是域名，等于白测。
import test from "node:test";
import assert from "node:assert/strict";

import { extractLocs, originOf, rewriteOrigin, reconcile } from "../src/search/sitemap.mjs";

const INDEX = `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://darknight.website/sitemap-0.xml</loc></sitemap><sitemap><loc>https://darknight.website/sitemap-1.xml</loc></sitemap></sitemapindex>`;

const SITEMAP = `<urlset><url><loc>https://darknight.website/</loc><lastmod>2026-12-01</lastmod></url>` +
	`<url><loc>https://darknight.website/posts/a?x=1&amp;y=2</loc></url>` +
	`<url><loc> https://darknight.website/posts/b/ </loc></url></urlset>`;

test("extractLocs 取全部 loc、解码实体、去掉首尾空白", () => {
	assert.deepEqual(extractLocs(SITEMAP), [
		"https://darknight.website/",
		"https://darknight.website/posts/a?x=1&y=2",
		"https://darknight.website/posts/b/",
	]);
	assert.equal(extractLocs(INDEX).length, 2);
	assert.deepEqual(extractLocs(""), []);
	assert.deepEqual(extractLocs(null), []);
	assert.deepEqual(extractLocs("<loc>没闭合"), []);
});

test("originOf / rewriteOrigin 只在能解析时改，改不了就原样返回", () => {
	assert.equal(originOf("https://darknight.website/sitemap-0.xml"), "https://darknight.website");
	assert.equal(originOf("垃圾"), null);
	assert.equal(rewriteOrigin("https://darknight.website/sitemap-0.xml", "https://darknight-alp.pages.dev"), "https://darknight-alp.pages.dev/sitemap-0.xml");
	assert.equal(rewriteOrigin("/sitemap-0.xml", "https://x.dev"), "/sitemap-0.xml");
});

test("reconcile 报缺的多、报少的、忽略尾部斜杠差异", () => {
	const dist = ["https://d/one", "https://d/two/", "https://d/three"];
	const live = ["https://d/one", "https://d/two", "https://d/four"];
	const r = reconcile(dist, live);
	assert.deepEqual(r.missing, ["https://d/three"]);
	assert.deepEqual(r.extra, ["https://d/four"]);
	assert.deepEqual({ dist: r.dist, live: r.live, match: r.match }, { dist: 3, live: 3, match: false });
	assert.equal(reconcile(["a"], ["a", "a"]).match, true);
});
