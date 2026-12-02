import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { configured } from "./support.mjs";
import * as codec from "../src/tools/codec.mjs";
import { validateEntry } from "../src/tools/service.mjs";
import { BLOG_ROOT } from "../src/config.mjs";

const skip = configured ? false : "未配置博客仓库（先打开设置页）";
const realText = configured ? fs.readFileSync(path.join(BLOG_ROOT, "src", "pages", "tools.astro"), "utf8") : "";

test("parseFile：真实 tools.astro 两个数组与分区标题", { skip }, () => {
	const parsed = codec.parseFile(realText);
	assert.equal(codec.listEntries(parsed, "myTools").length, 2);
	assert.equal(codec.listEntries(parsed, "thirdPartyTools").length, 1);
	const first = codec.listEntries(parsed, "myTools")[0];
	assert.equal(first.name, "连点器");
	assert.deepEqual(first.platforms, ["Windows"]);
	assert.equal(first.isMine, true);
	assert.equal(codec.sectionTitle(parsed, "myTools"), "本人项目");
	assert.equal(codec.sectionTitle(parsed, "thirdPartyTools"), "非本人项目");
});

test("序列化幂等：用解析出的条目原样重写，文件中数组区域逐字节不变", { skip }, () => {
	const parsed = codec.parseFile(realText);
	for (const name of codec.ARRAY_NAMES) {
		const pairsList = parsed.blocks[name].entries.map((e) => e.pairs);
		const after = codec.applyEntries(parsed, name, pairsList);
		const block = parsed.blocks[name];
		assert.equal(
			after.slice(block.start, block.start + (block.end - block.start)),
			realText.slice(block.start, block.end),
			`${name} 的数组区域被重新格式化了`,
		);
	}
});

test("edit：改一条的字段，门禁通过且只动目标数组；未知键保留", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const pairsList = parsed.blocks.myTools.entries.map((e) => e.pairs);
	const entry = { ...codec.listEntries(parsed, "myTools")[0], name: "连点器（改名）" };
	const expected = pairsList.map((pairs, i) => (i === 0 ? codec.buildPairs("myTools", validateEntry(entry), pairs) : pairs));
	const after = codec.applyEntries(parsed, "myTools", expected);
	const gate = codec.verify(realText, after, "myTools", expected);
	assert.equal(gate.ok, true, gate.reason);
	const reread = codec.parseFile(after);
	assert.equal(codec.listEntries(reread, "myTools")[0].name, "连点器（改名）");
	assert.equal(codec.listEntries(reread, "myTools")[1].name, "奶家人的奇妙冒险");
});

test("add / remove：目标数组增删后门禁通过，另一个数组不动", { skip }, () => {
	const parsed = codec.parseFile(realText);
	const pairsList = parsed.blocks.thirdPartyTools.entries.map((e) => e.pairs);
	const fresh = validateEntry({
		name: "新工具", description: "描述", icon: "mdi:test", platforms: ["Web"], url: "https://example.com",
		isFree: true, isRecommended: false, accent: "#123456",
	});
	const added = [...pairsList, codec.buildPairs("thirdPartyTools", fresh)];
	const afterAdd = codec.applyEntries(parsed, "thirdPartyTools", added);
	assert.equal(codec.verify(realText, afterAdd, "thirdPartyTools", added).ok, true);
	assert.equal(codec.listEntries(codec.parseFile(afterAdd), "thirdPartyTools").length, 2);

	const removed = pairsList.filter((_, i) => i !== 0);
	const afterRemove = codec.applyEntries(parsed, "thirdPartyTools", removed);
	assert.equal(codec.verify(realText, afterRemove, "thirdPartyTools", removed).ok, true);
	assert.equal(codec.listEntries(codec.parseFile(afterRemove), "thirdPartyTools").length, 0);
});

test("未知键：原条目里的额外键被保留且垫在规范键后", () => {
	const text = [
		"const myTools: Tool[] = [",
		"\t{",
		'\t\tname: "a",',
		'\t\tdescription: "d",',
		'\t\ticon: "i",',
		'\t\tplatforms: ["Web"],',
		'\t\turl: "u",',
		"\t\tisFree: true,",
		"\t\tisMine: true,",
		'\t\taccent: "#123456",',
		'\t\textra: "keep",',
		"\t},",
		"];",
		"const thirdPartyTools: Tool[] = [];",
		"",
	].join("\n");
	const parsed = codec.parseFile(text);
	const pairs = parsed.blocks.myTools.entries[0].pairs;
	const entry = { ...codec.listEntries(parsed, "myTools")[0], name: "b" };
	const next = [codec.buildPairs("myTools", validateEntry(entry), pairs)];
	const after = codec.applyEntries(parsed, "myTools", next);
	assert.equal(codec.verify(text, after, "myTools", next).ok, true);
	assert.match(after, /extra: "keep"/);
});

test("validateEntry：必填与颜色校验", () => {
	const base = { name: "n", description: "d", icon: "i", platforms: ["Web"], url: "u", isFree: true, accent: "#123456" };
	assert.equal(validateEntry(base).name, "n");
	assert.throws(() => validateEntry({ ...base, name: "  " }), /name/);
	assert.throws(() => validateEntry({ ...base, platforms: [] }), /platforms/);
	assert.throws(() => validateEntry({ ...base, accent: "red" }), /accent/);
	assert.throws(() => validateEntry({ ...base, image: "x.png" }), /image/);
});
