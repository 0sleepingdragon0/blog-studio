import { test } from "node:test";
import assert from "node:assert/strict";
import { safeHref, escapeHtml, renderMarkdown, hydrateMath } from "../web/js/markdown.mjs";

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
	const { html } = renderMarkdown("```\n# 不是标题\n<b>不是标签</b>\n```");
	assert.match(html, /<pre>/);
	assert.doesNotMatch(html, /<h1>/);
});

test("数学公式：行内与块级都摘出来，代码里的 $ 不动", () => {
	const { html, math } = renderMarkdown("能量 $E=mc^2$\n\n```\n$a+b$\n```\n\n$$\n\\int_0^1 x dx\n$$");
	assert.equal(math.length, 2);
	assert.deepEqual(math[0], { tex: "E=mc^2", display: false });
	assert.equal(math[1].display, true);
	assert.match(html, /\u00020\u0002/);
	assert.doesNotMatch(html, /\$E=mc\^2\$/);
});

test("hydrateMath：有 katex 用 katex，没有就退化成 code", () => {
	const html = "<p>a \u00020\u0002 b</p>";
	const math = [{ tex: "x^2", display: false }];
	const withK = hydrateMath(html, math, {
		renderToString: (tex, opts) => `<span data-tex="${tex}" data-display="${opts.displayMode}"></span>`,
	});
	assert.match(withK, /data-tex="x\^2"/);
	assert.match(withK, /data-display="false"/);
	assert.match(hydrateMath(html, math, null), /<code class="math-fallback">x\^2<\/code>/);
});
