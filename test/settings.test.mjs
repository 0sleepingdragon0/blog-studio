import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// 设置模块的 SETTINGS_FILE 在 import 时读环境变量，所以先建临时目录、设好 env，再动态 import。
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "blog-studio-settings-"));
const settingsFile = path.join(tmp, "local.json");
process.env.BLOG_STUDIO_SETTINGS = settingsFile;
delete process.env.BLOG_ROOT;

const settings = await import("../src/setup/settings.mjs");
const config = await import("../src/config.mjs");

function fakeBlog(name) {
	const root = path.join(tmp, name);
	fs.mkdirSync(path.join(root, "src", "content", "posts"), { recursive: true });
	return root;
}

after(() => {
	delete process.env.BLOG_STUDIO_SETTINGS;
	delete process.env.BLOG_ROOT;
	fs.rmSync(tmp, { recursive: true, force: true });
});

test("checkBlogRoot：空 / 不存在 / 缺 posts 都拒，真仓库目录给 realpath", () => {
	assert.equal(settings.checkBlogRoot("").ok, false);
	assert.equal(settings.checkBlogRoot(path.join(tmp, "nope")).ok, false);
	const bare = path.join(tmp, "bare");
	fs.mkdirSync(bare, { recursive: true });
	assert.match(settings.checkBlogRoot(bare).error, /src\/content\/posts/);
	const blog = fakeBlog("blog-a");
	const ok = settings.checkBlogRoot(blog);
	assert.equal(ok.ok, true);
	assert.equal(ok.root, fs.realpathSync(blog));
});

test("checkOrigin / checkProjectName：允许空，拒绝带路径的地址与非法项目名", () => {
	assert.deepEqual(settings.checkOrigin("", "站点域名"), { ok: true, value: "" });
	assert.deepEqual(settings.checkOrigin("https://example.com/", "站点域名"), { ok: true, value: "https://example.com" });
	assert.equal(settings.checkOrigin("https://example.com/path", "站点域名").ok, false);
	assert.equal(settings.checkOrigin("ftp://example.com", "站点域名").ok, false);
	assert.equal(settings.checkProjectName("my-pages").ok, true);
	assert.equal(settings.checkProjectName("Bad_Name").ok, false);
});

test("saveSettings → resolveSettings：落盘、读回、生效", () => {
	const blog = fakeBlog("blog-b");
	const state = settings.saveSettings({
		blogRoot: blog,
		pagesProject: "my-pages",
		siteOrigin: "https://example.com/",
		pagesOrigin: "https://my-pages.pages.dev/",
	});
	assert.equal(state.valid.ok, true);
	assert.equal(state.blogRoot, fs.realpathSync(blog));
	assert.equal(state.siteOrigin, "https://example.com");
	assert.equal(config.BLOG_ROOT, fs.realpathSync(blog));
	assert.equal(config.PAGES_PROJECT, "my-pages");
	const onDisk = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
	assert.equal(onDisk.blogRoot, fs.realpathSync(blog));
	assert.equal(onDisk.siteOrigin, "https://example.com");
});

test("saveSettings：博客目录不存在直接 400，不落盘", () => {
	const before = fs.readFileSync(settingsFile, "utf8");
	assert.throws(
		() => settings.saveSettings({ blogRoot: path.join(tmp, "missing") }),
		(err) => err.status === 400,
	);
	assert.equal(fs.readFileSync(settingsFile, "utf8"), before);
});

test("BLOG_ROOT 环境变量优先于设置文件；坏 JSON 报 error 且不生效", () => {
	const envRoot = fakeBlog("blog-env");
	process.env.BLOG_ROOT = envRoot;
	const state = settings.resolveSettings();
	assert.equal(state.envOverride, true);
	assert.equal(state.blogRoot, envRoot);
	delete process.env.BLOG_ROOT;

	fs.writeFileSync(settingsFile, "{ not json", "utf8");
	const broken = settings.resolveSettings();
	assert.match(broken.error, /不是合法 JSON/);
	assert.equal(broken.valid.ok, false);
});
