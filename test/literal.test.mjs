import { test } from "node:test";
import assert from "node:assert/strict";
import {
	scanBalanced, findArrayBlock, topLevelObjectSpans, splitTopLevel,
	parsePairs, parseValueRaw, serializeValue,
} from "../src/shared/literal.mjs";

test("scanBalanced：字符串里的括号不算数，嵌套对象算数", () => {
	const text = 'x = [ { a: "]" }, { b: [1, 2] } ];';
	const lb = text.indexOf("[");
	const span = scanBalanced(text, lb, "[", "]");
	assert.equal(text.slice(span.start, span.end), '[ { a: "]" }, { b: [1, 2] } ]');
});

test("findArrayBlock：定位数组声明，inner 是括号内文本", () => {
	const text = 'const demo: Demo[] = [\n\t{ a: 1 },\n];\nconst other = 1;';
	const block = findArrayBlock(text, "demo", "demo.ts");
	assert.equal(text[block.start], "[");
	assert.equal(text[block.end - 1], "]");
	assert.match(block.inner, /a: 1/);
});

test("findArrayBlock：找不到声明时报错，不猜", () => {
	assert.throws(() => findArrayBlock("const x = 1;", "missing", "demo.ts"), /找不到 missing/);
});

test("topLevelObjectSpans + splitTopLevel：只认顶层", () => {
	const inner = '\n\t{ a: [1, 2], b: { c: 3 } },\n\t{ d: "x,y" },\n';
	const spans = topLevelObjectSpans(inner);
	assert.equal(spans.length, 2);
	const parts = splitTopLevel(inner.slice(spans[1].start + 1, spans[1].end - 1));
	assert.deepEqual(parts.map((p) => p.trim()), ['d: "x,y"']);
});

test("parseValueRaw：字符串 / 数字 / 布尔 / 单行数组 / 多行数组", () => {
	assert.equal(parseValueRaw('"hi, \\"there\\""'), 'hi, "there"');
	assert.equal(parseValueRaw("42"), 42);
	assert.equal(parseValueRaw("false"), false);
	assert.deepEqual(parseValueRaw('["Windows", "Web"]'), ["Windows", "Web"]);
	assert.deepEqual(parseValueRaw('[\n\t\t\t"一",\n\t\t\t"二",\n\t\t]'), ["一", "二"]);
});

test("parseValueRaw：认不出的形状保留原文，不许猜", () => {
	assert.deepEqual(parseValueRaw("getX()"), { __raw: "getX()" });
	assert.deepEqual(parseValueRaw('["a", someRef]'), { __raw: '["a", someRef]' });
});

test("parsePairs：有序键值对；折行字符串可解析；注释等怪内容拒写", () => {
	const body = '\n\t\tdate: "2026-12-01",\n\t\tsummary:\n\t\t\t"折行字符串",\n\t\tdetails: [\n\t\t\t"a",\n\t\t],\n\t';
	const pairs = parsePairs(body);
	assert.deepEqual(pairs.map((p) => p.key), ["date", "summary", "details"]);
	assert.equal(pairs[1].value, "折行字符串");
	assert.deepEqual(pairs[2].value, ["a"]);
	assert.throws(() => parsePairs('\n\t\t// 行注释\n\t\ta: 1,\n'), /认不出/);
});

test("serializeValue：字符串与数组可被重新解析", () => {
	assert.equal(serializeValue('a"b'), '"a\\"b"');
	assert.equal(parseValueRaw(serializeValue('a"b')), 'a"b');
	assert.deepEqual(parseValueRaw(serializeValue(["x", "y"])), ["x", "y"]);
	assert.deepEqual(parseValueRaw(serializeValue({ __raw: "someRef" })), { __raw: "someRef" });
});
