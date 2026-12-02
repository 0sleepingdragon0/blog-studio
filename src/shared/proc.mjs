// 进程调用：一律 shell:false + 参数数组——路径含中文，走 shell 会再吃一次编码（GBK 乱码实测过）。
// spawn 必须用 process.execPath + 入口 js 的绝对路径（调用方用 binEntry() 拿那个 js）。
// 直接 spawn blog/node_modules/.bin/<pkg> 在 Windows 上 ENOENT（那是 POSIX shim 脚本）；
// 少了 process.execPath 会报 EFTYPE + 退出码 -1，长得像"wrangler 登录态坏了"，其实是没起进程。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import { BLOG_ROOT } from "../config.mjs";
import { apiError } from "../http/respond.mjs";

const BIN_CACHE = new Map();

export function binEntry(pkg) {
	const key = `${BLOG_ROOT}\0${pkg}`;
	if (BIN_CACHE.has(key)) return BIN_CACHE.get(key);
	const pkgDir = path.join(BLOG_ROOT, "node_modules", pkg);
	const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
	const target =
		typeof pkgJson.bin === "string"
			? pkgJson.bin
			: (pkgJson.bin[pkg] ?? pkgJson.bin[pkg.replace(/^@.*\//, "")] ?? Object.values(pkgJson.bin)[0]);
	const entry = fs.realpathSync(path.resolve(pkgDir, target.replace(/^\.\//, "")));
	BIN_CACHE.set(key, entry);
	return entry;
}

export function childEnv() {
	return {
		...process.env,
		NO_COLOR: "1",
		FORCE_COLOR: "0",
		ASTRO_TELEMETRY_DISABLED: "1",
	};
}

/** 返回 { code, stdout, stderr, signal }，spawn 本身失败时多带一个 spawnError。
 *  这个形状不许变：deploy 靠 spawnError 区分"命令拼错了"和"真没登录"。 */
export function runOnce(cmd, args, opts = {}) {
	return new Promise((resolve) => {
		let child;
		try {
			child = spawn(cmd, args, {
				cwd: BLOG_ROOT,
				shell: false,
				env: childEnv(),
				windowsHide: true,
			});
		} catch (err) {
			resolve({ code: -1, stdout: "", stderr: String(err?.message || err), signal: null });
			return;
		}
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (b) => {
			stdout += b.toString("utf8");
			opts.onData?.("stdout", b.toString("utf8"));
		});
		child.stderr?.on("data", (b) => {
			stderr += b.toString("utf8");
			opts.onData?.("stderr", b.toString("utf8"));
		});
		child.on("error", (err) => {
			stderr += String(err?.message || err);
			resolve({ code: -1, stdout, stderr, signal: null, spawnError: err });
		});
		child.on("close", (code, signal) => resolve({ code, stdout, stderr, signal }));
		if (opts.signal) {
			if (opts.signal.aborted) child.kill();
			else opts.signal.addEventListener("abort", () => child.kill());
		}
	});
}

export function git(...args) {
	return runOnce("git", ["-c", "core.quotepath=false", ...args]);
}

export async function gitHead() {
	const r = await git("rev-parse", "HEAD");
	if (r.code !== 0) throw apiError(500, `git rev-parse HEAD 失败：${r.stderr.trim()}`);
	return r.stdout.trim();
}

export async function gitPorcelain() {
	const r = await git("status", "--porcelain");
	if (r.code !== 0) throw apiError(500, `git status 失败：${r.stderr.trim()}`);
	return r.stdout
		.split("\n")
		.map((line) => line.replace(/\r$/, ""))
		.filter((line) => line.trim() !== "")
		.map((line) => ({ xy: line.slice(0, 2).trim(), path: line.slice(3).trim() }));
}

export async function gitBranch() {
	const r = await git("rev-parse", "--abbrev-ref", "HEAD");
	return r.code === 0 ? r.stdout.trim() : "(未知)";
}
