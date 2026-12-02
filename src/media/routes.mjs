// media 域路由表。apiImages 的签名是 (res)，路由回调拿到的是 (req, res, query)——
// 少这一层适配，res 会变成 req（这是重构前 server.mjs 里就写明的坑，搬过来时注释也带上）。
import { sendJson, readRawBody } from "../http/respond.mjs";
import { listImages } from "./images.mjs";
import { processImage } from "./image.mjs";

export const GET = {
	"/api/images": (req, res) => sendJson(res, 200, { images: listImages() }),
};

export const POST = {
	// 图片上传走原始字节（不做 multipart），文件名和落盘目标经 ?name=&target= 传，服务端校验
	"/api/media/image": async (req, res, query) =>
		sendJson(res, 200, await processImage(await readRawBody(req), query.get("name"), query.get("target") ?? "posts")),
};
