import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { POSTS_DIR } from "../src/config.mjs";
import { parse } from "../src/content/frontmatter.mjs";
import { applyFields } from "../src/content/codec.mjs";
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
