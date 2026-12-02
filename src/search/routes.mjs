// search 域路由表：一个只读端点。不上锁——它什么都不写，和部署不互斥。
// 这里不出现 fs / fetch（依赖规则 1），取字节全在 service。
import { searchCheck } from "./service.mjs";
import { sendJson } from "../http/respond.mjs";

export const GET = {
	"/api/search/check": async (req, res) => sendJson(res, 200, await searchCheck()),
};
