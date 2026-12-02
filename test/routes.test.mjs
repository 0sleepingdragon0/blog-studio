import { test } from "node:test";
import assert from "node:assert/strict";
import { GET as postsGET, POST as postsPOST } from "../src/posts/routes.mjs";
import { GET as repoGET, POST as repoPOST } from "../src/repo/routes.mjs";
import { GET as configGET, POST as configPOST } from "../src/config-forms/routes.mjs";
import { GET as toolsGET, POST as toolsPOST } from "../src/tools/routes.mjs";
import { GET as changelogGET, POST as changelogPOST } from "../src/changelog/routes.mjs";
import { mapError } from "../src/http/respond.mjs";
import { ConflictWrite, UnsupportedStructure, RoundTripFailed } from "../src/posts/errors.mjs";

test("路由表覆盖那 6 个 GET / 6 个 posts+repo POST（含 promote），一个不漏", () => {
	assert.deepEqual(Object.keys(postsGET).sort(), ["/api/fields", "/api/post", "/api/posts", "/api/quarantine"]);
	assert.deepEqual(Object.keys(postsPOST).sort(), [
		"/api/post", "/api/post/new", "/api/post/promote", "/api/post/quarantine", "/api/post/restore",
	]);
	assert.deepEqual(Object.keys(repoGET), ["/api/git/status"]);
	assert.deepEqual(Object.keys(repoPOST), ["/api/git/commit"]);
	assert.deepEqual(Object.keys(configGET).sort(), [
		"/api/config/announcement", "/api/config/file", "/api/config/files", "/api/config/pages",
		"/api/config/profile", "/api/config/site", "/api/config/wallpaper",
	]);
	assert.deepEqual(Object.keys(configPOST).sort(), [
		"/api/config/announcement", "/api/config/file", "/api/config/pages",
		"/api/config/profile", "/api/config/site", "/api/config/wallpaper",
	]);
	assert.deepEqual(Object.keys(toolsGET), ["/api/tools"]);
	assert.deepEqual(Object.keys(toolsPOST), ["/api/tools"]);
	assert.deepEqual(Object.keys(changelogGET), ["/api/changelog"]);
	assert.deepEqual(Object.keys(changelogPOST), ["/api/changelog"]);
});

test("ConflictWrite → 409 且保留 conflict/loadedHash/currentHash/current", () => {
	const e = new ConflictWrite("aaa", "bbb", { title: "T" });
	const { status, body } = mapError(e);
	assert.equal(status, 409);
	assert.equal(body.conflict, true);
	assert.equal(body.loadedHash, "aaa");
	assert.equal(body.currentHash, "bbb");
	assert.deepEqual(body.current, { title: "T" });
});

test("UnsupportedStructure → 422 且带 detail 与 contentHash", () => {
	const e = new UnsupportedStructure(["第 3 行：a: &x 1"], "ccc");
	const { status, body } = mapError(e);
	assert.equal(status, 422);
	assert.deepEqual(body.detail, ["第 3 行：a: &x 1"]);
	assert.equal(body.contentHash, "ccc");
});

test("RoundTripFailed → 422 且 error 里带 reason、detail 带差异", () => {
	const e = new RoundTripFailed({ ok: false, reason: "会丢掉这些键", detail: ["imageColor: 载入时有、写出后没有"] }, "ddd");
	const { status, body } = mapError(e);
	assert.equal(status, 422);
	assert.match(body.error, /round-trip 检查不通过：会丢掉这些键/);
	assert.deepEqual(body.detail, ["imageColor: 载入时有、写出后没有"]);
	assert.equal(body.contentHash, "ddd");
});

test("未知错误 → 500", () => {
	const { status } = mapError(new Error("炸了"));
	assert.equal(status, 500);
});
