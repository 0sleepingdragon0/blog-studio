// deploy 域的路由表：五条 POST，全是 SSE 长任务，res 只在这一层出现（依赖规则 1）。
// sseTask = 开流 + 抢锁 + 跑 + 放锁收尾；plainTask 是同一套去掉锁的壳，给 indexnow / dev 用——
// 这两条从来不抢锁，是行为不是笔误（astro dev 长驻进程一旦持锁，之后所有部署都被自己挡死）。
import * as pipeline from "./pipeline.mjs";
import * as lock from "./lock.mjs";
import { sseOpen, sseSend, readBody } from "../http/respond.mjs";

async function sseTask(res, label, run) {
	sseOpen(res);
	if (!lock.acquire(label)) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${lock.held()}` });
		res.end();
		return;
	}
	try {
		await run((e) => sseSend(res, e));
	} finally {
		lock.release();
		res.end();
	}
}

async function plainTask(res, run) {
	sseOpen(res);
	try {
		await run((e) => sseSend(res, e));
	} finally {
		res.end();
	}
}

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
	"/api/dev": (req, res) => {
		let kill = () => {};
		const abort = () => kill();
		res.on("close", abort);
		res.on("error", abort);
		return plainTask(res, (emit) => pipeline.dev(emit, (fn) => { kill = fn; }));
	},
};
