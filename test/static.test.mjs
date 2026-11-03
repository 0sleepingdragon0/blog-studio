import { test } from "node:test";
import assert from "node:assert/strict";
import { mimeFor, resolveStaticPath } from "../src/http/static.mjs";

test(".mjs 必须是 text/javascript，否则浏览器拒绝执行模块", () => {
	assert.match(mimeFor("/js/boot.mjs"), /^text\/javascript/);
});
test(".css 必须是 text/css", () => {
	assert.match(mimeFor("/css/base.css"), /^text\/css/);
});
test("未知扩展名返回 null，不猜 MIME", () => {
	assert.equal(mimeFor("/js/boot.exe"), null);
});
test("含 .. 段的 pathname 一律拒绝（不靠 normalize 折叠）", () => {
	assert.equal(resolveStaticPath("/../../server.mjs"), null);
	assert.equal(resolveStaticPath("/js/../../../Windows/win.ini"), null);
	assert.equal(resolveStaticPath("/css/./base.css") === null, false, "点段是合法的，别误杀");
});
test("盘符 / UNC 这类外部绝对路径被拒", () => {
	assert.equal(resolveStaticPath("/C:/Windows/win.ini"), null);
	assert.equal(resolveStaticPath("//attacker/share/x.mjs"), null);
});
test("命中的路径一定落在 WEB_DIR 里", () => {
	const abs = resolveStaticPath("/js/markdown.mjs");
	assert.ok(abs.endsWith("markdown.mjs"));
	assert.ok(abs.replace(/\\/g, "/").includes("web/js/"));
});
