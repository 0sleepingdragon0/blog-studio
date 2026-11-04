// 部署链的编排层：拿 HEAD / 看脏树 / 过门禁 / 逐步构建 / 上传 / 校验。
// 这一层不 import node 的 http 模块，也拿不到 res（依赖规则 2）——所有对外表达都走 emit 回调，
// 事件对象形状（verdict / gate / fallback / failed / result / done）与重构前逐字一致，前端在按 type 分发。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import { BLOG_ROOT, DIST_DIR, PUBLIC_DIR } from "../config.mjs";
import { binEntry, childEnv, gitHead, gitPorcelain, runOnce } from "../shared/proc.mjs";
import { portBusy } from "../shared/net.mjs";
import { inside } from "../shared/paths.mjs";
import { UPLOAD_STEP, INDEXNOW_STEP, DEV_STEP, stepArgs } from "./steps.mjs";
import { writeMark, readMark, fastPathReason } from "./build-mark.mjs";
import { runStep, runBuildSteps, streamLine, makeStreamer } from "./runner.mjs";
import { appendHistory } from "./history.mjs";

/** 实测 2026-11-03：本次部署的独立 URL 是 `https://00ee343d.darknight-alp.pages.dev`——
 *  前缀是 8 位 hex + 一个点，不是 hex-短横线。生产别名 `darknight-alp.pages.dev` 没有 hex 前缀。 */
function deployUrl(text) {
	const hits = [...String(text).matchAll(/https:\/\/[a-z0-9.-]+\.pages\.dev/gi)].map((m) => m[0]);
	if (!hits.length) return null;
	const perDeployment = hits.filter((u) => /^https:\/\/[0-9a-f]{6,14}\./i.test(u));
	return (perDeployment.length ? perDeployment : hits).at(-1);
}

/** 演练（不动线上）：只发一条 verdict，不构建不上传。AGENTS.md 明令用它验门禁。 */
async function verdict({ mode, head, dirty }, emit) {
	const reason = mode === "fast" ? await fastPathReason(head, dirty) : null;
	return emit({
		type: "verdict",
		step: "演练",
		code: 0,
		text:
			mode === "fast"
				? reason
					? `快路径不可用：${reason}`
					: "快路径可用：dist 与当前 HEAD 对得上，只动过 public/"
				: "完整部署可用（演练模式不构建、不上传）",
		dirty,
		reason,
		head,
		buildMark: readMark(),
	});
}

/** §5.6：部署前先 whoami。EFTYPE 那类是工具的 spawn 问题，不能报成"登录有问题"误导人。 */
async function checkWranglerAuth(emit) {
	const who = await runOnce(process.execPath, [binEntry("wrangler"), "whoami"]);
	if (who.code !== 0) {
		const spawnBroke = Boolean(who.spawnError);
		emit({
			type: "failed",
			step: "wrangler whoami",
			code: who.code,
			text: spawnBroke
				? `wrangler 没起来（${(who.stderr || "").trim()}）——这是工具的 spawn 问题，不是登录态问题。入口：${binEntry("wrangler")}`
				: `wrangler 登录态有问题，先去 Cloudflare 重新登录（wrangler login）再部署。\n${(who.stderr || who.stdout).trim()}`,
		});
		return { ok: false };
	}
	streamLine(emit, "wrangler whoami", "done", "退出码 0 · 登录态可用", 0);
	return { ok: true };
}

async function copyPublicFiles(emit, files) {
	const list = Array.isArray(files) ? files : [];
	const done = [];
	for (const f of list) {
		const rel = String(f).trim().replace(/\\/g, "/");
		if (!rel.startsWith("public/")) {
			streamLine(emit, "拷贝", "note", `跳过不在 public/ 里的路径：${rel}`);
			continue;
		}
		const abs = fs.realpathSync(path.resolve(BLOG_ROOT, rel));
		if (!inside(PUBLIC_DIR, abs)) {
			streamLine(emit, "拷贝", "note", `跳过越出 public/ 的路径：${rel}`);
			continue;
		}
		const dest = path.join(DIST_DIR, path.relative(PUBLIC_DIR, abs));
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(abs, dest);
		const label = rel.replace(/^public\//, "");
		done.push(label);
		streamLine(emit, "拷贝", "stdout", `${label} → dist/${label}`);
	}
	return done;
}

async function fetchWithTimeout(url, ms = 15000) {
	try {
		const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
		return { ok: res.ok, status: res.status };
	} catch (err) {
		return { ok: false, status: 0, error: String(err?.message || err) };
	}
}

/** 先打本次部署的独立 URL，再打域名——域名那层可能有几秒延迟，两句要分开说。 */
async function verifyOnline(url, emit) {
	if (!url) return;
	const probe = await fetchWithTimeout(`${url}/robots.txt`);
	streamLine(
		emit,
		"校验",
		"note",
		probe.ok
			? `${url}/robots.txt → HTTP ${probe.status}（本次部署的 URL 已经生效；域名 darknight.website 那层可能还要几秒）`
			: `取 ${url}/robots.txt 失败：${probe.error || `HTTP ${probe.status}`}`,
	);
	const domain = await fetchWithTimeout(`https://darknight.website/`);
	streamLine(
		emit,
		"校验",
		"note",
		`域名 darknight.website → HTTP ${domain.status}${domain.ok ? "（公网可达）" : `：${domain.error || ""}`}`,
	);
}

export async function deploy({ mode = "full", force = false, dryRun = false, files = [] }, emit) {
	const head = await gitHead();
	const dirty = await gitPorcelain();

	if (dryRun) return verdict({ mode, head, dirty }, emit);
	if (!force && dirty.length) {
		return emit({ type: "gate", step: "脏树门禁", code: null, text: `工作区有 ${dirty.length} 处未提交改动`, dirty });
	}
	if (force && dirty.length) {
		streamLine(emit, "脏树门禁", "note", `你选了带着 ${dirty.length} 处未提交改动部署`);
	}

	if (!(await checkWranglerAuth(emit)).ok) return;

	// 部署历史（ROADMAP F）：从 whoami 之后计时，只记真实发生的事，演练（dryRun）在上面就 return 了
	const startedAt = Date.now();
	let via = "full";
	let copied = [];
	if (mode === "fast") {
		const reason = await fastPathReason(head, dirty);
		if (reason) {
			streamLine(emit, "快路径门禁", "note", `快路径被拒绝：${reason}`);
			emit({ type: "fallback", step: "快路径门禁", code: null, text: `快路径不可用（${reason}），改走完整构建` });
			if (!(await runBuildSteps(emit))) return;
			await writeMark(head, "full");
		} else {
			copied = await copyPublicFiles(emit, files);
			if (!copied.length) {
				return emit({ type: "failed", step: "快路径", code: null, text: "public/ 里没有要拷贝的改动，走完整构建更安全" });
			}
			await writeMark(head, "fast", copied);
			via = "fast";
		}
	} else {
		if (!(await runBuildSteps(emit))) return;
		await writeMark(head, "full");
	}

	const up = await runStep(UPLOAD_STEP, emit);
	if (up.code !== 0) {
		return emit({ type: "failed", step: UPLOAD_STEP.label, code: up.code, text: "上传失败" });
	}
	const url = deployUrl(up.stdout + up.stderr);
	emit({
		type: "result",
		step: "Pages",
		code: 0,
		text: `本次部署 URL ${url || "(没从日志里认出来)"}`,
		url,
		head,
		copied,
	});
	streamLine(emit, "收尾", "note", `HEAD ${head}`);
	await verifyOnline(url, emit);
	emit({ type: "done", step: "部署", code: 0, text: "完成", head, url });
	appendHistory({ kind: "deploy", head, via, ms: Date.now() - startedAt, url });
}

export async function build(emit) {
	const head = await gitHead();
	if (await runBuildSteps(emit)) {
		await writeMark(head);
		emit({ type: "done", step: "构建", code: 0, text: `构建完成，标记已写入 dist/.blog-studio-build.json`, head });
	}
}

export async function indexnow(emit) {
	const head = await gitHead();
	const r = await runStep(INDEXNOW_STEP, emit);
	if (r.code !== 0) {
		emit({ type: "failed", step: "indexnow", code: r.code, text: "推送失败" });
	} else {
		emit({ type: "done", step: "indexnow", code: 0, text: "推送完成", head });
		appendHistory({ kind: "indexnow", code: r.code, head });
	}
}

/** astro dev 是长驻进程，所以多要一个 onCancel 注册口：路由层把它接到 res 的 close / error 上，
 *  浏览器断开就杀掉子进程。pipeline 这一层拿到的只是个函数，不是 res。 */
export async function dev(emit, onCancel = () => {}) {
	if (await portBusy(4321)) {
		streamLine(emit, "astro dev", "note", "4321 已经在听了，直接打开 http://127.0.0.1:4321 就行（可能是别的 astro dev 进程）");
		return;
	}
	const args = stepArgs(DEV_STEP);
	streamLine(emit, DEV_STEP.label, "start", `$ node ${args.join(" ")}`);
	const child = spawn(process.execPath, args, { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true });
	onCancel(() => {
		try {
			child.kill();
		} catch {}
	});
	const onData = makeStreamer(emit, DEV_STEP.label);
	child.stdout.on("data", (b) => onData("stdout", b.toString("utf8")));
	child.stderr.on("data", (b) => onData("stderr", b.toString("utf8")));
	child.on("error", (err) => streamLine(emit, DEV_STEP.label, "stderr", String(err?.message || err)));
	await new Promise((resolve) => {
		child.on("close", (code) => {
			emit({ type: "done", step: DEV_STEP.label, code, text: `astro dev 退出，退出码 ${code}` });
			resolve();
		});
	});
}
