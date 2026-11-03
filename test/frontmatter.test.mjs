import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, serialize, decodeValue } from "../src/content/frontmatter.mjs";

test("空改动逐字节还原：parse 后 serialize 必须等于原文", () => {
	const src = '---\ntitle: "你好"\ndraft: false\ntags: [a, b]\npublished: 2026-11-03\n---\n\n正文。\n';
	const doc = parse(src);
	assert.equal(doc.bad.length, 0);
	assert.equal(serialize(doc.entries, doc.body, doc.eol), src);
});

test("多行字符串 | 必须进 bad，不许猜着解析", () => {
	const doc = parse('---\nbody: |\n  第一行\n  第二行\n---\n\nx\n');
	assert.ok(doc.bad.length > 0, "解析不了的结构必须被记进 bad");
});

test("锚点 & 与别名 * 必须进 bad", () => {
	assert.ok(parse("---\na: &anchor 1\n---\n\nx\n").bad.length > 0);
	assert.ok(parse("---\nb: *anchor\n---\n\nx\n").bad.length > 0);
});

test("重复键必须进 bad", () => {
	const doc = parse('---\ntitle: A\ntitle: B\n---\n\nx\n');
	assert.ok(doc.bad.some((b) => /重复/.test(b.text)));
});

test("frontmatter 未闭合必须进 bad", () => {
	assert.ok(parse("---\ntitle: A\n\n正文\n").bad.length > 0);
});

test("CRLF 文件还原后仍是 CRLF", () => {
	const src = "---\r\ntitle: A\r\n---\r\n\r\n正文\r\n";
	const doc = parse(src);
	assert.equal(doc.eol, "\r\n");
	assert.equal(serialize(doc.entries, doc.body, doc.eol), src);
});

test("单行数组与带引号字符串能正确解码", () => {
	const doc = parse('---\ntags: ["a, b", c]\n---\n\nx\n');
	assert.deepEqual(doc.entries[0].value, ["a, b", "c"]);
});

test("decodeValue 对布尔 / 数字 / 日期的判断", () => {
	assert.equal(decodeValue("true").value, true);
	assert.equal(decodeValue("2026-11-03").value, "2026-11-03");
	assert.equal(decodeValue("null").value, null);
});
