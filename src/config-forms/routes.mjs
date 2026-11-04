// config-forms 域路由表：读写 siteConfig.ts 的顶层标量键（ROADMAP E，只做这一个文件的收敛版）。
import * as service from "./service.mjs";
import { sendJson, readBody } from "../http/respond.mjs";

export const GET = {
	"/api/config/site": async (req, res) => sendJson(res, 200, service.getSiteConfig()),
};

export const POST = {
	"/api/config/site": async (req, res) => sendJson(res, 200, service.saveSiteConfig(await readBody(req))),
};
