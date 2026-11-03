// repo 域的路由表：只碰 req / res / sendJson，一行 fs / spawn / git 都不许出现（依赖规则 1 的落点）。
// 和 posts/routes.mjs 一样不写 try/catch，错误冒泡到顶层由 mapError 定形状。
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/git/status": async (req, res) => sendJson(res, 200, await service.status()),
};

export const POST = {
	"/api/git/commit": async (req, res) => {
		const payload = await readBody(req);
		sendJson(res, 200, await service.commitChanges(payload.files, payload.message));
	},
};
