import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./support.mjs";
import { POSTS_DIR } from "../src/config.mjs";
import { parse } from "../src/content/frontmatter.mjs";
import { applyFields } from "../src/content/codec.mjs";
import { guard } from "../src/content/roundtrip.mjs";
import { FIELDS } from "../src/posts/schema.mjs";

const byKey = new Map(FIELDS.map((f) => [f.key, f]));
const index = new Map(FIELDS.map((f, i) => [f.key, i]));
const ctx = { fields: FIELDS, byKey, index };

// 用 config 的 POSTS_DIR，不要写死路径——换机器时只要设 BLOG_ROOT，测试跟着走
const files = fs.existsSync(POSTS_DIR)
	? fs.readdirSync(POSTS_DIR).filter((f) => /\.(md|mdx)$/i.test(f))
	: [];

test("真文章：空改动保存后 frontmatter 一行为都不动", { skip: files.length ? false : `找不到 ${POSTS_DIR}，跳过` }, () => {
	for (const f of files) {
		const before = fs.readFileSync(path.join(POSTS_DIR, f), "utf8");
		const doc = parse(before);
		assert.equal(doc.bad.length, 0, `${f} 有本工具解析不了的结构`);
		const r = applyFields(doc, {}, doc.body, ctx);
		assert.deepEqual(r.problems, [], `${f} 有空改动却序列化不了的值`);
		assert.deepEqual(r.cleared, [], `${f} 空改动不该清掉任何键`);
		assert.equal(r.text, before, `${f} 空改动后文本变了`);
	}
});

test("门禁：写出后少一个键必须拒", () => {
	const before = parse('---\ntitle: A\nimageColor: "#1b2340"\n---\n\nx\n');
	const forged = { entries: before.entries.slice(1), cleared: [], text: "---\ntitle: A\n---\n\nx\n" };
	const g = guard(before, forged);
	assert.equal(g.ok, false);
	assert.match(g.reason, /丢掉这些键/);
	assert.deepEqual(g.detail, ["imageColor: 载入时有、写出后没有"]);
});

test("门禁：主动清空且已登记在 cleared 里，允许掉键", () => {
	const before = parse('---\ntitle: A\naiSummary: 旧摘要\n---\n\nx\n');
	const after = { entries: [{ key: "title", value: "A", line: "title: A" }], cleared: ["aiSummary"], text: "---\ntitle: A\n---\n\nx\n" };
	assert.equal(guard(before, after).ok, true);
});

test("门禁：新增键必须能原样读回", () => {
	const before = parse('---\ntitle: A\n---\n\nx\n');
	const after = {
		entries: [
			{ key: "title", value: "A", line: "title: A" },
			{ key: "aiSummary", value: "新摘要", line: "aiSummary: 新摘要" },
		],
		cleared: [],
		text: "---\ntitle: A\naiSummary: 新摘要\n---\n\nx\n",
	};
	assert.equal(guard(before, after).ok, true);
});

test("门禁：写出的值和读回的值不一致必须拒", () => {
	const before = parse('---\ntags: [a, b]\n---\n\nx\n');
	const after = { entries: [{ key: "tags", value: ["a", "b"], line: "tags: [a, b" }], cleared: [], text: "---\ntags: [a, b\n---\n\nx\n" };
	const g = guard(before, after);
	assert.equal(g.ok, false);
	assert.match(g.reason, /解析不回去|不一致/);
});
