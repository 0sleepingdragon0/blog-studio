import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { configured } from "./support.mjs";
import { resolveVendorPath, vendorMime } from "../src/http/vendor.mjs";
import { BLOG_ROOT } from "../src/config.mjs";

const katexDir = BLOG_ROOT ? path.join(BLOG_ROOT, "node_modules", "katex", "dist") : "";
const skip = configured && katexDir && fs.existsSync(katexDir) ? false : "未配置博客仓库或其 node_modules 里没有 katex";

test("vendor：katex 资产可解析，越界与未知类型拒绝", { skip }, () => {
	assert.match(resolveVendorPath("/vendor/katex/katex.min.js"), /katex[\\/]dist[\\/]katex\.min\.js$/);
	assert.match(resolveVendorPath("/vendor/katex/fonts/KaTeX_Main-Regular.woff2"), /katex[\\/]dist[\\/]fonts[\\/]KaTeX_Main-Regular\.woff2$/);
	assert.equal(resolveVendorPath("/vendor/katex/../package.json"), null);
	assert.equal(resolveVendorPath("/vendor/other/x.js"), null);
	assert.equal(resolveVendorPath("/vendor/katex/%2e%2e/package.json"), null);
	assert.equal(vendorMime("katex.min.css"), "text/css; charset=utf-8");
	assert.equal(vendorMime("fonts/KaTeX_Main-Regular.woff2"), "font/woff2");
	assert.equal(vendorMime("katex.min.js"), "text/javascript; charset=utf-8");
	assert.equal(vendorMime("nope.exe"), null);
});
