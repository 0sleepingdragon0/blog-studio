import { test } from "node:test";
import assert from "node:assert/strict";

test("import config 不碰博客目录也能成功", async () => {
	// BLOG_ROOT 指向一个必然不存在的目录：现在的 server.mjs:16 会在这里 realpathSync 抛错
	const prev = process.env.BLOG_ROOT;
	process.env.BLOG_ROOT = "D:\\__blog_studio_config_probe_missing__";
	try {
		const mod = await import("../src/config.mjs");
		assert.equal(typeof mod.PORT, "number");
		assert.equal(mod.HOST, "127.0.0.1");
		assert.equal(mod.PAGES_PROJECT, "darknight");
		assert.equal(mod.BLOG_ROOT, "D:\\__blog_studio_config_probe_missing__");
	} finally {
		if (prev === undefined) delete process.env.BLOG_ROOT;
		else process.env.BLOG_ROOT = prev;
	}
});
