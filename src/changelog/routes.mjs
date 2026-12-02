// changelog 域路由表：读列表 / 操作式增删改，仅此而已。
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/changelog": async (req, res) => sendJson(res, 200, service.list()),
};

export const POST = {
	"/api/changelog": async (req, res) => sendJson(res, 200, service.mutate(await readBody(req))),
};
