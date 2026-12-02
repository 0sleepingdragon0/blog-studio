import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAheadBehind } from "../src/repo/service.mjs";

test("parseAheadBehind：git 的 left-right 计数", () => {
	assert.deepEqual(parseAheadBehind("3\t2"), { ahead: 3, behind: 2 });
	assert.deepEqual(parseAheadBehind("0 0\n"), { ahead: 0, behind: 0 });
	assert.equal(parseAheadBehind("no upstream"), null);
	assert.equal(parseAheadBehind(""), null);
});
