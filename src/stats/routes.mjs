// stats 域路由表：只读，一个端点。
import * as service from "./service.mjs";
import { sendJson } from "../http/respond.mjs";

export const GET = {
	"/api/stats": async (req, res) => sendJson(res, 200, service.getStats()),
};
