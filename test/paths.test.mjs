import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { BLOG_ROOT } from "../src/config.mjs";
import { inside } from "../src/shared/paths.mjs";

// 从 config 拿根，别把某台机器的路径写死进测试；inside 是纯函数，这里不碰磁盘。
const ROOT = path.resolve(BLOG_ROOT);

test("inside：根目录内为真", () => {
	assert.equal(inside(ROOT, path.join(ROOT, "src", "content", "posts", "a.md")), true);
});

test("inside：.. 越界为假", () => {
	assert.equal(inside(ROOT, path.resolve(ROOT, "..", "etc", "passwd")), false);
});

test("inside：另一个盘的绝对路径为假", () => {
	assert.equal(inside(ROOT, "C:\\Windows\\System32\\config\\sam"), false);
});

test("inside：根目录自身算在内（realpath 后相等）", () => {
	assert.equal(inside(ROOT, ROOT), true);
});

test("inside：前缀同名兄弟目录不算在内", () => {
	// blog-evil 以 blog 开头但不是 blog 的子目录，靠分隔符判断堵掉
	assert.equal(inside(ROOT, path.resolve(ROOT + "-evil", "x.md")), false);
});
