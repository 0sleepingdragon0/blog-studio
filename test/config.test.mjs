import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

// 配置模块本身：默认不带任何人的本机路径 / 站点；applySettings 后派生目录要跟着重算。
test("config：默认未配置，不带作者路径与站点常量", async () => {
	const mod = await import("../src/config.mjs");
	assert.equal(typeof mod.PORT, "number");
	assert.equal(mod.HOST, "127.0.0.1");
	assert.equal(mod.BLOG_ROOT, "");
	assert.equal(mod.POSTS_DIR, "");
	assert.equal(mod.PAGES_PROJECT, "");
	assert.equal(mod.SITE_ORIGIN, "");
	assert.equal(mod.PAGES_ORIGIN, "");
});

test("applySettings：派生目录跟着博客根重算，站点地址去掉末尾斜杠", async () => {
	const mod = await import("../src/config.mjs");
	const root = path.resolve("D:\\__blog_studio_config_probe__");
	mod.applySettings({
		blogRoot: root,
		pagesProject: "my-pages",
		siteOrigin: "https://example.com/",
		pagesOrigin: "https://my-pages.pages.dev/",
	});
	assert.equal(mod.BLOG_ROOT, root);
	assert.equal(mod.POSTS_DIR, path.join(root, "src", "content", "posts"));
	assert.equal(mod.QUARANTINE_DIR, path.join(root, "src", "content", "posts", "_quarantine"));
	assert.equal(mod.DIST_DIR, path.join(root, "dist"));
	assert.equal(mod.BUILD_MARK, path.join(root, "dist", ".blog-studio-build.json"));
	assert.equal(mod.PUBLIC_DIR, path.join(root, "public"));
	assert.equal(mod.PAGES_PROJECT, "my-pages");
	assert.equal(mod.SITE_ORIGIN, "https://example.com");
	assert.equal(mod.PAGES_ORIGIN, "https://my-pages.pages.dev");

	mod.applySettings();
	assert.equal(mod.BLOG_ROOT, "");
	assert.equal(mod.POSTS_DIR, "");
	assert.equal(mod.PAGES_PROJECT, "");
});
