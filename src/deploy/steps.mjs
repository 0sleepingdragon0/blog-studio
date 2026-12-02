// 构建 / 上传的步骤表：一步 = 一个要 spawn 的进程。参数怎么拼也在这里，pipeline 只按顺序喂给 runner。
// 刻意不 import node 的 http 模块——步骤表和传输层无关（依赖规则 2）。
import path from "node:path";

import { BLOG_ROOT, PAGES_PROJECT } from "../config.mjs";
import { binEntry } from "../shared/proc.mjs";

export const BUILD_STEPS = [
	{ label: "生成图标", script: "scripts/generate-icons.js" },
	{ label: "生成 LQIP", pkg: "tsx", tail: ["scripts/generate-lqips.ts"] },
	{ label: "友链头像取色", pkg: "tsx", tail: ["scripts/generate-friend-avatar-colors.ts"] },
	{ label: "astro build", pkg: "astro", tail: ["build"] },
	{ label: "字体子集化", pkg: "tsx", tail: ["scripts/subset-fonts.ts"] },
	{ label: "pagefind 索引", pkg: "pagefind", tail: ["--site", "dist"] },
];

export function uploadStep() {
	return { label: "wrangler pages deploy", pkg: "wrangler", tail: ["pages", "deploy", "dist", "--project-name", PAGES_PROJECT] };
}

// IndexNow 与 astro dev 不走构建链，但共用同一套步骤形状，所以也登记在这里。
export const INDEXNOW_STEP = { label: "indexnow", script: "scripts/indexnow.mjs" };
export const DEV_STEP = { label: "astro dev", pkg: "astro", tail: ["dev"] };

export function stepArgs(step) {
	if (step.script) return [path.join(BLOG_ROOT, step.script)];
	return [binEntry(step.pkg), ...step.tail];
}
