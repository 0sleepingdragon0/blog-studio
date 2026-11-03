import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateFastPath } from "../src/deploy/build-mark.mjs";

// §5.4 的门禁矩阵是本次重构最容易改错的地方：真实函数一共 7 个出口，这里 7 个用例全打。
// 传进来的全是已经算好的数据（可达性要 spawn git，属采集层），所以这组测试不碰磁盘、不起进程。
const base = {
	distExists: true,
	mark: { head: "aaaa111" },
	markHeadReachable: true,
	head: "aaaa111",
	changedSinceMark: [],
	diffError: null,
	dirtyPaths: [],
};

test("一切对得上 → 快路径可用（返回 null）", () => {
	assert.equal(evaluateFastPath(base), null);
});

test("没有 dist 目录 → 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, distExists: false }), /没有 dist 目录/);
});

test("构建标记缺失 → 拒绝（§7 第 6 条要看这句）", () => {
	assert.match(evaluateFastPath({ ...base, mark: null }), /blog-studio-build\.json 不存在/);
});

test("标记指向的 sha 已不在历史里（被 rebase 过）→ 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, mark: { head: "deadbeef" }, markHeadReachable: false }), /不在这条历史里/);
});

test("git diff 拿不动 → 拒绝并带上 mark..HEAD", () => {
	assert.match(evaluateFastPath({ ...base, head: "bbbb222", diffError: "fatal: bad object" }), /拿不到 aaaa111\.\.HEAD 的差异/);
});

test("HEAD 变了但只动 public/ → 允许", () => {
	assert.equal(evaluateFastPath({ ...base, head: "bbbb222", changedSinceMark: ["public/x.txt"] }), null);
});

test("HEAD 变了且动过 posts/ → 拒绝并列出越界路径", () => {
	assert.match(evaluateFastPath({ ...base, head: "bbbb222", changedSinceMark: ["src/content/posts/a.md"] }), /动过 dist 会受影响的路径/);
});

test("工作区有 public/ 之外的脏文件 → 拒绝", () => {
	assert.match(evaluateFastPath({ ...base, dirtyPaths: ["src/config/siteConfig.ts"] }), /public\/ 之外的未提交改动/);
});
