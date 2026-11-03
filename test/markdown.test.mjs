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
