import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { configured } from "./support.mjs";
import * as codec from "../src/changelog/codec.mjs";
import { validateEntry } from "../src/changelog/service.mjs";
import { BLOG_ROOT } from "../src/config.mjs";

const skip = configured ? false : "未配置博客仓库（先打开设置页）";
const realText = configured ? fs.readFileSync(path.join(BLOG_ROOT, "src", "data", "blog-changelog.ts"), "utf8") : "";

test("parseFile：真实 blog-changelog.ts 条目与字段", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const entries = codec.listEntries(parsed);
	assert.equal(entries.length, 8);
	assert.equal(entries[0].version, "v1.7.0");
	assert.equal(entries[0].tone, "content");
	assert.ok(Array.isArray(entries[0].details) && entries[0].details.length >= 1);
	assert.ok(Array.isArray(entries[0].tags));
});

test("序列化幂等：用解析出的条目原样重写，数组区域逐字节不变", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const pairsList = parsed.entries.map((e) => e.pairs);
	const after = codec.applyEntries(parsed, pairsList);
	assert.equal(after.slice(parsed.block.start, parsed.block.end), realText.slice(parsed.block.start, parsed.block.end));
});

test("edit：改一条的标题，门禁通过、其余条目逐字节不变", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const pairsList = parsed.entries.map((e) => e.pairs);
	const entry = { ...codec.listEntries(parsed)[0], title: "改过的标题" };
	const expected = pairsList.map((pairs, i) => (i === 0 ? codec.buildPairs(validateEntry(entry), pairs) : pairs));
	const after = codec.applyEntries(parsed, expected);
	const gate = codec.verify(realText, after, expected);
	assert.equal(gate.ok, true, gate.reason);
	// 其余条目区域逐字节不变（index 1 起）
	const beforeTail = realText.slice(parsed.entries[1].start);
	assert.ok(after.endsWith(beforeTail.replace(/\s*$/, "")) || after.includes(beforeTail.trimEnd()));
	assert.equal(codec.listEntries(codec.parseFile(after))[0].title, "改过的标题");
});

test("add 置顶 / remove：门禁通过，条数正确", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const pairsList = parsed.entries.map((e) => e.pairs);
	const fresh = validateEntry({
		date: "2026-12-02", version: "v1.8.0", displayDate: "2026年12月2日", kind: "功能迭代", tone: "feature",
		title: "新条目", summary: "摘要", details: ["细节一"], tags: ["工具"],
	});
	const added = [codec.buildPairs(fresh), ...pairsList];
	const afterAdd = codec.applyEntries(parsed, added);
	assert.equal(codec.verify(realText, afterAdd, added).ok, true);
	assert.equal(codec.listEntries(codec.parseFile(afterAdd))[0].title, "新条目");
	assert.equal(codec.listEntries(codec.parseFile(afterAdd)).length, 9);

	const removed = pairsList.filter((_, i) => i !== pairsList.length - 1);
	const afterRemove = codec.applyEntries(parsed, removed);
	assert.equal(codec.verify(realText, afterRemove, removed).ok, true);
	assert.equal(codec.listEntries(codec.parseFile(afterRemove)).length, 7);
});

test("validateEntry：日期 / tone / 数组校验", () => {
	const base = {
		date: "2026-12-02", version: "v1.8.0", displayDate: "2026年12月2日", kind: "功能迭代", tone: "feature",
		title: "t", summary: "s", details: ["d"], tags: [],
	};
	assert.equal(validateEntry(base).version, "v1.8.0");
	assert.throws(() => validateEntry({ ...base, date: "2026/12/02" }), /date/);
	assert.throws(() => validateEntry({ ...base, tone: "big" }), /tone/);
	assert.throws(() => validateEntry({ ...base, details: [] }), /details/);
	assert.throws(() => validateEntry({ ...base, title: "" }), /title/);
});
