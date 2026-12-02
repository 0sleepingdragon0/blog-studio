// robots.txt 纯解析与判定的回归测试（收录体检，ROADMAP G）。
//  fixture 取自 2026-12-02 实测的 https://darknight.website/robots.txt：
//  Cloudflare AI Crawl Control 在仓库那份之前插了一整块托管规则，
//  坑在于 `User-agent: *` 出现两次、且 Awario 两行共用一个 Disallow——解析必须按真格式来。
import test from "node:test";
import assert from "node:assert/strict";

import { parseRobots, blockedUas, compareRobots, evaluateUas, groupSummary } from "../src/search/robots.mjs";

const REPO = `User-agent: *
Disallow: /_astro/

Sitemap: https://darknight.website/sitemap-index.xml`;

const LIVE = `# Cloudflare Managed Content
User-agent: *
Content-Signal: search=yes,ai-train=no,use=reference
Allow: /
User-agent: Bytespider
Disallow: /
User-agent: Baiduspider
Disallow: /
User-agent: AwarioSmartBot
User-agent: AwarioRssBot
Disallow: /
User-agent: GoogleOther
Disallow: /

# END Cloudflare Managed Content

User-agent: *
Disallow: /_astro/

Sitemap: https://darknight.website/sitemap-index.xml`;

test("仓库那份只有一个默认块，且不算屏蔽", () => {
	const p = parseRobots(REPO);
	assert.equal(p.groups.length, 1);
	assert.deepEqual(p.groups[0].uas, ["*"]);
	assert.equal(p.groups[0].blocked, false);
	assert.deepEqual(p.sitemaps, ["https://darknight.website/sitemap-index.xml"]);
});

test("连续 User-agent 行合并成一个块（Awario 两行共用一条 Disallow）", () => {
	const p = parseRobots(LIVE);
	const awario = p.groups.find((g) => g.uas.includes("AwarioSmartBot"));
	assert.deepEqual(awario.uas, ["AwarioSmartBot", "AwarioRssBot"]);
	assert.equal(awario.blocked, true);
	assert.deepEqual(blockedUas(LIVE), ["AwarioRssBot", "AwarioSmartBot", "Baiduspider", "Bytespider", "GoogleOther"]);
});

test("Content-Signal 不算规则；Allow: / 让托管默认块不被判成屏蔽", () => {
	const star = parseRobots(LIVE).groups[0];
	assert.deepEqual(star.uas, ["*"]);
	assert.deepEqual(star.rules, [{ field: "allow", value: "/" }]);
	assert.equal(star.blocked, false);
});

test("Disallow 空值 = 全放行；Disallow: / 与 Allow: / 并存时按放行", () => {
	assert.equal(parseRobots("User-agent: Foo\nDisallow:").groups[0].blocked, false);
	assert.equal(parseRobots("User-agent: Foo\nDisallow: /\nAllow: /").groups[0].blocked, false);
	assert.equal(parseRobots("User-agent: Foo\nDisallow: /\r\n").groups[0].blocked, true);
});

test("CRLF、行首缩进、行尾注释都吃得下", () => {
	const p = parseRobots("  User-agent: GPTBot\t\r\n  Disallow: /   # 屏蔽\r\n");
	assert.equal(p.groups.length, 1);
	assert.equal(p.groups[0].blocked, true);
});

test("空文本 / 垃圾文本不抛异常", () => {
	for (const bad of ["", "\n\n", "# 全是注释\n", null, undefined, 123]) {
		const p = parseRobots(bad);
		assert.deepEqual(p.groups, []);
		assert.deepEqual(p.sitemaps, []);
		assert.deepEqual(blockedUas(bad), []);
	}
});

test("compareRobots 把线上多出来的屏蔽认成注入项", () => {
	const d = compareRobots(REPO, LIVE);
	assert.deepEqual(d.repoBlocked, []);
	assert.deepEqual(d.liveBlocked, blockedUas(LIVE));
	assert.deepEqual(d.injected, blockedUas(LIVE));
	assert.deepEqual(d.released, []);
	assert.equal(d.open, false);
	assert.equal(compareRobots(REPO, REPO).open, true);
	assert.deepEqual(compareRobots(LIVE, REPO).released, blockedUas(LIVE));
});

test("UA 判定分四级：显式屏蔽 / 显式放行 / 落到 * / 完全没规则", () => {
	assert.deepEqual(evaluateUas(LIVE, ["Baiduspider"]), [{ ua: "Baiduspider", state: "blocked", via: "Baiduspider" }]);
	assert.deepEqual(evaluateUas(LIVE, ["Googlebot"]), [{ ua: "Googlebot", state: "allowed", via: "*" }]);
	assert.deepEqual(evaluateUas(LIVE, ["Googlebot/2.1 (+http://www.google.com/bot.html)"]), [
		{ ua: "Googlebot/2.1 (+http://www.google.com/bot.html)", state: "allowed", via: "*" },
	]);
	assert.deepEqual(evaluateUas(REPO, ["TotallyUnknown"]), [{ ua: "TotallyUnknown", state: "allowed", via: "*" }]);
	assert.deepEqual(evaluateUas("User-agent: Foo\nAllow: /", ["Bar"]), [{ ua: "Bar", state: "unlisted", via: null }]);
	assert.deepEqual(evaluateUas("User-agent: googlebot\nDisallow: /", ["Googlebot/2.1"]), [
		{ ua: "Googlebot/2.1", state: "blocked", via: "googlebot" },
	]);
});

test("groupSummary 分清块数与 UA 数（31 个块不等于 31 个 UA）", () => {
	assert.deepEqual(groupSummary(LIVE), { groups: 6, blockedGroups: 4, blockedUas: 5 });
	assert.deepEqual(groupSummary(REPO), { groups: 1, blockedGroups: 0, blockedUas: 0 });
});
