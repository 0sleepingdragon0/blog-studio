import { test } from "node:test";
import assert from "node:assert/strict";
import {
	parseObjectFile, editableFields, readonlyKeys, applyValues, verifyValues,
} from "../src/config-forms/codec-util.mjs";

const DECL = "export const demoConfig: DemoConfig = {";
const SAMPLE = [
	'import type { DemoConfig } from "../types/demo";',
	"",
	"export const demoConfig: DemoConfig = {",
	'\ttitle: "旧标题",',
	"\tcontent:",
	'\t\t"第一行\\n第二行",',
	"\tclosable: true,",
	"\tlinks: [",
	'\t\t{ enable: true, text: "读第一篇", url: "/posts/hello-world/", external: false },',
	"\t],",
	"};",
	"",
].join("\n");

test("parseObjectFile：跨行写法的字符串、布尔可编辑，数组只读", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	assert.deepEqual(p.fields.map((f) => f.key), ["title", "content", "closable", "links"]);
	assert.equal(p.valueOf("title"), "旧标题");
	assert.equal(p.valueOf("content"), "第一行\n第二行");
	assert.equal(p.valueOf("closable"), true);
	assert.equal(p.fields.find((f) => f.key === "links").editable, false);
	assert.deepEqual(editableFields(p).map((f) => f.key), ["title", "content", "closable"]);
	assert.deepEqual(readonlyKeys(p), ["links"]);
});

test("applyValues：只替换值区间，缩进与数组原样", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	const after = applyValues(p, { title: "新标题", content: "全新的内容", closable: false });
	assert.match(after, /\ttitle: "新标题",/);
	assert.match(after, /\tcontent:\n\t\t"全新的内容",/);
	assert.match(after, /\tclosable: false,/);
	assert.match(after, /links: \[\n\t\t\{ enable: true/);
	const gate = verifyValues(SAMPLE, after, { title: "新标题", content: "全新的内容", closable: false }, DECL);
	assert.equal(gate.ok, true, gate.reason);
});

test("verifyValues：没动的键（含只读数组）被改会拒绝", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	const after = applyValues(p, { title: "新标题" });
	const tampered = after.replace("links: [", "links: [ // 手滑");
	const gate = verifyValues(SAMPLE, tampered, { title: "新标题" }, DECL);
	assert.equal(gate.ok, false);
});

test("applyValues：类型变了就拒改", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	assert.throws(() => applyValues(p, { closable: "false" }), /类型变了/);
	assert.throws(() => applyValues(p, { links: [] }), /只读/);
});
