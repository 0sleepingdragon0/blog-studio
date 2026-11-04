// deploy 域的路由表：五条任务 POST + 回滚（都要么是 SSE 长任务要么改线上状态，res 只在这一层出现）。
// sseTask = 开流 + 抢锁 + 跑 + 放锁收尾；plainTask 是同一套去掉锁的壳，给 indexnow / dev 用——
// 这两条从来不抢锁，是行为不是笔误（astro dev 长驻进程一旦持锁，之后所有部署都被自己挡死）。
import * as pipeline from "./pipeline.mjs";
import * as cloudflare from "./cloudflare.mjs";
import { readHistory } from "./history.mjs";
import * as lock from "./lock.mjs";
import { sseOpen, sseSend, sendJson, readBody, mapError } from "../http/respond.mjs";

async function sseTask(res, label, run) {
	sseOpen(res);
	if (!lock.acquire(label)) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${lock.held()}` });
		res.end();
		return;
	}
	try {
		await run((e) => sseSend(res, e));
	} catch (err) {
		// SSE 任务一旦抛异常，finally 的 res.end() 会先关流，顶层 catch 的 sseSend 就发不出去了
		// （writableEnded 直接 return）——必须在这里把 failed 发掉，不然前端只能看流干挂着。
		const { status } = mapError(err);
		sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
	} finally {
		lock.release();
		res.end();
	}
}

async function plainTask(res, run) {
	sseOpen(res);
	try {
		await run((e) => sseSend(res, e));
	} catch (err) {
		const { status } = mapError(err);
		sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
	} finally {
		res.end();
	}
}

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
