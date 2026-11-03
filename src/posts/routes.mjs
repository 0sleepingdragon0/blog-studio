// posts 域的路由表：读 body → 调 service → 发 200，仅此而已。
// 这里不写 try/catch——错误一律冒泡到 http 层那一个顶层 catch，由 mapError 定形状（依赖规则 1）。
import * as service from "./service.mjs";
import { FIELDS } from "./schema.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/posts": async (req, res) => sendJson(res, 200, service.list()),
	"/api/post": async (req, res, query) => sendJson(res, 200, service.read(query.get("file"))),
	"/api/fields": async (req, res) =>
		sendJson(res, 200, { fields: FIELDS.map((f) => ({ ...f })), count: FIELDS.length }),
	"/api/quarantine": async (req, res) => sendJson(res, 200, service.listQuarantine()),
};

export const POST = {
	"/api/post": async (req, res) => sendJson(res, 200, await service.save(await readBody(req))),
	"/api/post/new": async (req, res) => sendJson(res, 200, service.create(await readBody(req))),
	"/api/post/quarantine": async (req, res) => sendJson(res, 200, service.quarantine(await readBody(req))),
	"/api/post/restore": async (req, res) => sendJson(res, 200, service.restore(await readBody(req))),
	"/api/post/promote": async (req, res) => sendJson(res, 200, service.promote(await readBody(req))),
};
