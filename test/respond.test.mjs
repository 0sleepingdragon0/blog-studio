import { test } from "node:test";
import assert from "node:assert/strict";
import { apiError, mapError, sha256 } from "../src/http/respond.mjs";

test("apiError 把 status 与 extra 挂到 Error 上", () => {
	const e = apiError(400, "参数不对", ["a 不能为空"]);
	assert.ok(e instanceof Error);
	assert.equal(e.message, "参数不对");
	assert.equal(e.status, 400);
	assert.deepEqual(e.extra, ["a 不能为空"]);
});

test("sha256 稳定且对内容敏感", () => {
	assert.equal(sha256(Buffer.from("abc")), sha256(Buffer.from("abc")));
	assert.notEqual(sha256(Buffer.from("abc")), sha256(Buffer.from("abd")));
});

test("mapError 对 apiError 造的错保持 { error, detail } 形状", () => {
	const { status, body } = mapError(apiError(403, "路径越出了博客仓库"));
	assert.equal(status, 403);
	assert.deepEqual(body, { error: "路径越出了博客仓库" });

	const b = mapError(apiError(413, "请求体过大", ["a"]));
	assert.equal(b.status, 413);
	assert.deepEqual(b.body, { error: "请求体过大", detail: ["a"] });
});

test("mapError 对没有 status 的错给 500", () => {
	assert.equal(mapError(new Error("炸了")).status, 500);
});

test("mapError 认带 toJSON 的错误对象", () => {
	const e = new Error("x");
	e.status = 422;
	e.toJSON = () => ({ error: "自定义", detail: ["d"] });
	const r = mapError(e);
	assert.equal(r.status, 422);
	assert.deepEqual(r.body, { error: "自定义", detail: ["d"] });
});
