// friends 域路由表：列表/保存/回链检查走 JSON，探测/取色是十几秒的脚本任务走 SSE（抢部署同一把锁）。
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";
import { sseTask } from "../http/task.mjs";

export const GET = {
	"/api/friends": async (req, res) => sendJson(res, 200, service.listFriends()),
};

export const POST = {
	"/api/friends": async (req, res) => sendJson(res, 200, service.saveFriends(await readBody(req))),
	"/api/friends/check-linkback": async (req, res) => sendJson(res, 200, await service.checkLinkback(await readBody(req))),
	// 两个脚本都写 blog 里已跟踪的 JSON（快照/取色缓存），要和部署互斥 → sseTask 抢锁
	"/api/friends/probe": (req, res) =>
		sseTask(res, "友链探测", async (emit) => {
			const r = await service.probeFriends(emit);
			if (r.code !== 0) emit({ type: "failed", step: "友链探测", code: r.code, text: r.stderr.trim() || r.stdout.trim() || `退出码 ${r.code}` });
			else emit({ type: "done", step: "友链探测", code: 0, text: "探测完成，快照已写 src/data/friends-latency-snapshot.json（记得提交或还原）" });
		}),
	"/api/friends/colors": (req, res) =>
		sseTask(res, "友链取色", async (emit) => {
			const r = await service.friendColors(emit);
			if (r.code !== 0) emit({ type: "failed", step: "友链取色", code: r.code, text: r.stderr.trim() || `退出码 ${r.code}` });
			else emit({ type: "done", step: "友链取色", code: 0, text: "取色完成（幂等：没变化就是 0 updated）" });
		}),
};
