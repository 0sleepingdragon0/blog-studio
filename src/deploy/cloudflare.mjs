// Cloudflare Pages 的"看历史 + 回滚"（ROADMAP C）。
// 列表走 wrangler（复用现有登录态，免新增认证）；回滚 wrangler 没有子命令（官方只有 list/tail/delete），
// 走 REST：POST /accounts/{account_id}/pages/projects/{project}/deployments/{id}/rollback，
// Bearer token + Pages Write 权限（实测 2026-11-04 官方文档）。
// Account ID 每次从 whoami 现拿——和 sha 一样，不缓存环境事实。
import fs from "node:fs";

import { CF_TOKEN_FILE, PAGES_PROJECT, SITE_ORIGIN } from "../config.mjs";
import { apiError } from "../http/respond.mjs";
import { binEntry, runOnce } from "../shared/proc.mjs";
import { streamLine } from "./runner.mjs";

/** wrangler 没有拿到 account_id 的 --json 输出可依赖，从 whoami 的表格文本里认 32 位 hex。 */
async function whoamiAccountId() {
	const r = await runOnce(process.execPath, [binEntry("wrangler"), "whoami"]);
	if (r.code !== 0) throw apiError(500, `wrangler whoami 失败：${(r.stderr || r.stdout || "").trim().slice(0, 200)}`);
	const after = r.stdout.split(/Account ID/i)[1] || r.stdout;
	const m = /([0-9a-f]{32})/i.exec(after);
	if (!m) throw apiError(500, "从 wrangler whoami 的输出里认不出 Account ID（输出形状变了，回来改这段解析）");
	return m[1];
}

function requireProject() {
	if (!PAGES_PROJECT) throw apiError(400, "还没配置 Cloudflare Pages 项目名：先到设置页填上");
}

/** 部署历史列表（只读）。wrangler --json 的键是大写开头（Id / Source / Deployment / Status），照实映射。 */
export async function listDeployments() {
	requireProject();
	const r = await runOnce(process.execPath, [
		binEntry("wrangler"), "pages", "deployment", "list", "--project-name", PAGES_PROJECT, "--json",
	]);
	if (r.code !== 0) throw apiError(500, `列部署历史失败：${(r.stderr || r.stdout || "").trim().slice(0, 300)}`);
	let raw;
	try {
		raw = JSON.parse(r.stdout);
	} catch {
		throw apiError(500, "wrangler 的输出不是 JSON（版本变了？）");
	}
	return {
		project: PAGES_PROJECT,
		deployments: (Array.isArray(raw) ? raw : []).map((d) => ({
			id: d.Id,
			source: d.Source,
			branch: d.Branch,
			environment: d.Environment,
			url: d.Deployment,
			when: d.Status,
			buildUrl: d.Build,
		})),
	};
}

export function tokenSource() {
	if (String(process.env.CLOUDFLARE_API_TOKEN || "").trim()) return "env";
	try {
		if (fs.readFileSync(CF_TOKEN_FILE, "utf8").trim()) return "file";
	} catch {}
	return null;
}

function readToken() {
	const env = String(process.env.CLOUDFLARE_API_TOKEN || "").trim();
	if (env) return env;
	try {
		return fs.readFileSync(CF_TOKEN_FILE, "utf8").trim() || null;
	} catch {
		return null;
	}
}

const TOKEN_HINT =
	"没有 Cloudflare API token——wrangler 的登录态管不到回滚这个动作。" +
	"去 dash.cloudflare.com → My Profile → API Tokens 建一个带 Pages:Edit 权限的 token，" +
	"把内容粘进 blog-studio/.cf-token（一行，已 gitignore），或设 CLOUDFLARE_API_TOKEN 环境变量。";

/** 把 API 的错误码翻译成人话。token 的事故最多，头三行都是它。 */
function humanize(status, errors) {
	const first = errors?.[0];
	const code = first?.code;
	const msg = first?.message || "";
	if (status === 401 || code === 10000 || code === 9109) return "token 无效或过期（API 认证没过）——重新建一个粘进 .cf-token";
	if (code === 9109 || status === 403) return "token 没有 Pages 的写权限——建 token 时要勾 Pages:Edit";
	if (status === 404 || code === 7003 || code === 7000) return "这个 deployment ID 不存在（打错了，或它已被 Cloudflare 清掉）";
	return `HTTP ${status}${code ? ` (错误码 ${code})` : ""}：${msg}`;
}

/** 回滚到指定 deployment。emit 事件形状与 pipeline 一致（step/stream/text/code），前端 logLine 直接能吃。 */
export async function rollback(payload, emit) {
	requireProject();
	const id = String(payload?.id || "").trim();
	if (!/^[0-9a-f][0-9a-f-]{9,}$/i.test(id)) throw apiError(400, "缺 id（要回滚到的 deployment ID，从历史版本卡拿）");
	const token = readToken();
	if (!token) throw apiError(400, TOKEN_HINT);

	const accountId = await whoamiAccountId();
	streamLine(emit, "回滚", "start", `$ POST /accounts/${accountId.slice(0, 8)}…/pages/projects/${PAGES_PROJECT}/deployments/${id.slice(0, 8)}…/rollback`);
	let res, j;
	try {
		res = await fetch(
			`https://api.cloudflare.com/client/v4/accounts/${accountId}/pages/projects/${PAGES_PROJECT}/deployments/${id}/rollback`,
			{ method: "POST", headers: { authorization: `Bearer ${token}` } },
		);
		j = await res.json().catch(() => ({}));
	} catch (err) {
		throw apiError(502, `Cloudflare API 连不上：${String(err?.message || err)}`);
	}
	if (!res.ok || !j.success) {
		throw apiError(res.status, humanize(res.status, j.errors));
	}
	const url = j.result?.url || null;
	streamLine(emit, "回滚", "done", `生产已切到 ${url || id}${SITE_ORIGIN ? `（域名 ${SITE_ORIGIN} 立即生效，CDN 缓存可能有几秒）` : "（CDN 缓存可能有几秒）"}`, 0);
	return { ok: true, id, url, modifiedOn: j.result?.modified_on || null };
}
