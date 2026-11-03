// media 域路由表。apiImages 的签名是 (res)，路由回调拿到的是 (req, res, query)——
// 少这一层适配，res 会变成 req（这是重构前 server.mjs 里就写明的坑，搬过来时注释也带上）。
import { sendJson } from "../http/respond.mjs";
import { listImages } from "./images.mjs";

export const GET = {
	"/api/images": (req, res) => sendJson(res, 200, { images: listImages() }),
};
