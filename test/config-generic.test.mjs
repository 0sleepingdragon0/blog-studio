import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { configured } from "./support.mjs";
import { getConfigFile, listConfigFiles, parseConfigText, resolveConfigPath, saveConfigFile } from "../src/config-forms/generic.mjs";
import { applyValues, verifyValues } from "../src/config-forms/codec-util.mjs";
import { BLOG_ROOT } from "../src/config.mjs";

const skip = configured ? false : "未配置博客仓库（先打开设置页）";

test("listConfigFiles：只列 src/config 下的 .ts，含 siteConfig 与 index", { skip }, () => {
	const files = listConfigFiles();
	assert.ok(files.length >= 20);
	for (const f of files) assert.match(f, /^src\/config\/[A-Za-z0-9_.-]+\.ts$/);
	assert.ok(files.includes("src/config/siteConfig.ts"));
	assert.ok(files.includes("src/config/index.ts"));
});

test("getConfigFile：siteConfig 顶层标量可编辑，数组只读", { skip }, () => {
	const j = getConfigFile("src/config/siteConfig.ts");
	assert.equal(j.file, "src/config/siteConfig.ts");
	assert.match(j.contentHash, /^[0-9a-f]{64}$/);
	assert.ok(j.editable.some((e) => e.key === "title" && e.kind === "string"));
	assert.ok(j.editable.some((e) => e.key === "themeVersion"));
	assert.ok(j.readonly.includes("themeColor"));
	assert.ok(j.readonly.includes("pages"));
});

test("只读兜底：index.ts 与 navBarConfig.ts 不给可编辑键并说明原因", { skip }, () => {
	const idx = getConfigFile("src/config/index.ts");
	assert.equal(idx.editable.length, 0);
	assert.ok(idx.reason.includes("export const"));
	const nav = getConfigFile("src/config/navBarConfig.ts");
	assert.equal(nav.editable.length, 0, "函数/复杂形状不许给编辑键");
});

test("resolveConfigPath：拒绝越界 / 子目录 / 不存在的文件", { skip }, () => {
	assert.throws(() => resolveConfigPath("src/config/../package.json"), /只支持/);
	assert.throws(() => resolveConfigPath("src/config/sub/x.ts"), /只支持/);
	assert.throws(() => resolveConfigPath("package.json"), /只支持/);
	assert.throws(() => resolveConfigPath("src/config/nope.ts"), /没有这个文件/);
	const real = resolveConfigPath("src/config/siteConfig.ts");
	assert.ok(real.startsWith(fs.realpathSync(BLOG_ROOT)));
});

test("saveConfigFile：写前拦截（空 values / 过期 hash / 未知键 / 类型变化），不落盘", { skip }, () => {
	const file = "src/config/siteConfig.ts";
	const before = fs.readFileSync(path.join(BLOG_ROOT, file), "utf8");
	assert.throws(() => saveConfigFile({ file, values: {} }), /没有要改的键/);
	assert.throws(
		() => saveConfigFile({ file, contentHash: "deadbeef", values: { title: "x" } }),
		(err) => err.status === 409 && err.toJSON().conflict === true,
	);
	assert.throws(() => saveConfigFile({ file, values: { noSuchKey: 1 } }), /没有这个键/);
	assert.throws(() => saveConfigFile({ file, values: { title: 123 } }), /类型变了/);
	assert.equal(fs.readFileSync(path.join(BLOG_ROOT, file), "utf8"), before, "被拒的写不许碰文件");
});

test("改一个键再改回：文本逐字节还原（精确回滚的前提）", { skip }, () => {
	const samples = ["src/config/siteConfig.ts", "src/config/pioConfig.ts", "src/config/fontConfig.ts", "src/config/sidebarConfig.ts", "src/config/friendsConfig.ts"];
	const flip = (v) => (typeof v === "string" ? `${v}-x` : typeof v === "boolean" ? !v : v + 1);
	for (const file of samples) {
		const text = fs.readFileSync(path.join(BLOG_ROOT, file), "utf8");
		const r = parseConfigText(text);
		assert.ok(r.parsed, `${file} 应可解析：${r.reason || ""}`);
		// 只挑字面量规范（回写不变形）的键，1.0 这类非规范浮点不参与
		const f = r.parsed.fields.find((x) => x.editable && x.span && text.slice(x.span.start, x.span.end) === String(JSON.stringify(x.value)));
		assert.ok(f, `${file} 应至少有一个规范标量键`);
		const after1 = applyValues(r.parsed, { [f.key]: flip(f.value) });
		assert.equal(verifyValues(text, after1, { [f.key]: flip(f.value) }, r.decl).ok, true, `${file} 第一跳门禁`);
		const r2 = parseConfigText(after1);
		const after2 = applyValues(r2.parsed, { [f.key]: f.value });
		assert.equal(after2, text, `${file} 改回后应逐字节还原`);
	}
});
