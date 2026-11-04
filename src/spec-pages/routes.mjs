// spec-pages 域路由表：读 body → 调 service → 发 200，仅此而已（依赖规则 1）。
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/spec-pages": async (req, res) => sendJson(res, 200, service.listSpecPages()),
	"/api/spec-page": async (req, res, query) => sendJson(res, 200, service.readSpecPage(query.get("file"))),
};

export const POST = {
	"/api/spec-page": async (req, res) => sendJson(res, 200, service.saveSpecPage(await readBody(req))),
};
