// music 域路由表：配置/播放列表读写走 JSON，音频上传走原始字节（25MB 上限）。
import * as service from "./service.mjs";
import { sendJson, readBody, readRawBody } from "../http/respond.mjs";

export const GET = {
	"/api/music": async (req, res) => sendJson(res, 200, service.getMusic()),
};

export const POST = {
	"/api/music": async (req, res) => sendJson(res, 200, service.saveMusic(await readBody(req))),
	"/api/music/audio": async (req, res, query) =>
		sendJson(res, 200, service.uploadAudio(await readRawBody(req, 26 * 1024 * 1024), query.get("name"), query.get("ext"))),
};
