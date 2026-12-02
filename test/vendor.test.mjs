import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveVendorPath, vendorMime } from "../src/http/vendor.mjs";

test("vendor：katex 资产可解析，越界与未知类型拒绝", () => {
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
