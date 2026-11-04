// deploy 域的路由表：五条任务 POST + 回滚（都要么是 SSE 长任务要么改线上状态）。
// sseTask/plainTask 壳在 http/task.mjs（friends 域也用）；indexnow / dev 不抢锁是行为不是笔误。
import * as pipeline from "./pipeline.mjs";
import * as cloudflare from "./cloudflare.mjs";
import { readHistory } from "./history.mjs";
import { sseTask, plainTask } from "../http/task.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	// 工具自己的部署/推送记录（history/deploy.json），只读
	"/api/deploy/history": (req, res) => sendJson(res, 200, { history: readHistory() }),
	// Pages 侧的部署列表（wrangler deployment list），回滚卡的行来自这里
	"/api/deploy/list": async (req, res) => sendJson(res, 200, await cloudflare.listDeployments()),
};

export const POST = {
	"/api/build": (req, res) => sseTask(res, "构建", (emit) => pipeline.build(emit)),
	// mode 由端点决定，不信 payload——重构前是 `opts.mode === "fast" ? "fast" : "full"`，
	// 谁往 /api/deploy 的 body 里塞 mode:"fast" 都不会改走快路径。别把这条"简化"成吃 payload。
	"/api/deploy": async (req, res) => {
		const p = await readBody(req);
		return sseTask(res, "部署", (emit) => pipeline.deploy({ ...p, mode: "full" }, emit));
	},
	"/api/deploy/fast": async (req, res) => {
		const p = await readBody(req);
		return sseTask(res, "快路径部署", (emit) => pipeline.deploy({ ...p, mode: "fast" }, emit));
	},
	// ↓ 这两条故意不抢锁
	"/api/indexnow": (req, res) => plainTask(res, (emit) => pipeline.indexnow(emit)),
	// 回滚改的是线上状态，必须和部署互斥——抢同一把锁
	"/api/deploy/rollback": async (req, res) => {
		const p = await readBody(req);
		return sseTask(res, "回滚", async (emit) => {
			const out = await cloudflare.rollback(p, emit);
			emit({ type: "done", step: "回滚", code: 0, text: "完成", url: out.url });
		});
	},
	"/api/dev": (req, res) => {
		let kill = () => {};
		const abort = () => kill();
		res.on("close", abort);
		res.on("error", abort);
		return plainTask(res, (emit) => pipeline.dev(emit, (fn) => { kill = fn; }));
	},
};
