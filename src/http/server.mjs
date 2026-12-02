// HTTP 壳：路由怎么分、错误怎么兜底都在这一个回调里，但它不知道任何一条具体路由——
// GET / POST / serveIndex 全是注入进来的。res 的"最后一站"也在这里（依赖规则 1 的反面：
// 这一层不许 import 任何业务模块）。
import http from "node:http";

import { HOST, PORT } from "../config.mjs";
import { mapError, sendJson, sseSend } from "./respond.mjs";

/** staticHandler 是 Task 11 才传进来的可选钩子：命中返回 true（响应已写完），否则继续走 404。
 *  guard 是"未配置时只放设置页"的闸门：命中（返回 true）表示已经处理完，不再进路由表。 */
export function createApp({ GET, POST, serveIndex, staticHandler = null, guard = null }) {
	return http.createServer(async (req, res) => {
		const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
		const route = url.pathname;
		try {
			if (guard && (await guard(req, res, route))) return;
			if (req.method === "GET" && (route === "/" || route === "/index.html")) {
				await serveIndex(res);
				return;
			}
			if (req.method === "GET" && GET[route]) {
				await GET[route](req, res, url.searchParams);
				return;
			}
			if (req.method === "POST" && POST[route]) {
				await POST[route](req, res, url.searchParams);
				return;
			}
			if (route === "/favicon.ico") {
				res.writeHead(204).end();
				return;
			}
			if (staticHandler && (await staticHandler(req, res, route))) return;
			sendJson(res, 404, { error: `没有这个接口：${req.method} ${route}` });
		} catch (err) {
			const { status, body } = mapError(err);
			if (res.headersSent) {
				sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
				res.end();
				return;
			}
			sendJson(res, status, body);
			if (status === 500) console.error("[blog-studio]", err);
		}
	});
}
