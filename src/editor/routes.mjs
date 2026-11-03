// editor 域路由表：只收发，编辑器探测和 spawn 都在 find-code.mjs（依赖规则 1）。
import { sendJson, readBody } from "../http/respond.mjs";
import { openInEditor } from "./find-code.mjs";

export const POST = {
	"/api/open": async (req, res, query) => {
		const payload = await readBody(req);
		const { file, editor } = openInEditor(query.get("file") || payload.file);
		sendJson(res, 200, { ok: true, file, editor });
	},
};
