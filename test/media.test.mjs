import { test } from "node:test";
import assert from "node:assert/strict";
import { targetOf } from "../src/media/image.mjs";

test("target 映射到三个落盘目录", () => {
	assert.equal(targetOf("posts").url, "/assets/images/posts");
	assert.equal(targetOf("wallpaper").url, "/assets/images/wallpaper");
	assert.equal(targetOf("avatar").url, "/assets");
	assert.equal(targetOf(undefined).url, "/assets/images/posts"); // 缺省保持旧行为
	assert.throws(() => targetOf("nope"), /不认识的 target/);
});
