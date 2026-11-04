// HTTP 层的收发工具：错误对象构造、JSON 响应、SSE、请求体读取、哈希，以及全局唯一的错误出口 mapError。
// 这里不 import 任何领域模块——mapError 只做结构判断，领域错误靠 toJSON() 自己给形状。
import crypto from "node:crypto";

export function apiError(status, message, extra) {
	const err = new Error(message);
	err.status = status;
	err.extra = extra;
	return err;
}

export function sendJson(res, status, obj) {
	const body = JSON.stringify(obj);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
		"Cache-Control": "no-store",
	});
	res.end(body);
}

export function sseOpen(res) {
	res.writeHead(200, {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-store",
		Connection: "keep-alive",
	});
}

export function sseSend(res, event) {
	if (res.writableEnded) return;
	res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function readBody(req, limit = 4 * 1024 * 1024) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (c) => {
			size += c.length;
			if (size > limit) {
				reject(apiError(413, "请求体过大"));
				req.destroy();
				return;
			}
			chunks.push(c);
		});
		req.on("end", () => {
			if (!chunks.length) return resolve({});
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
			} catch {
				reject(apiError(400, "请求体不是合法 JSON"));
			}
		});
		req.on("error", reject);
	});
}

/** 原始字节请求体（ROADMAP B 图片上传用）：不做 JSON 解析，攒满 Buffer 返回。超限 413。 */
export function readRawBody(req, limit = 20 * 1024 * 1024) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (c) => {
			size += c.length;
			if (size > limit) {
				reject(apiError(413, `请求体过大（上限 ${(limit / 1048576).toFixed(0)} MB）`));
				req.destroy();
				return;
			}
			chunks.push(c);
		});
		req.on("end", () => resolve(Buffer.concat(chunks)));
		req.on("error", reject);
	});
}

export function sha256(buf) {
	return crypto.createHash("sha256").update(buf).digest("hex");
}

/** service / 路径校验抛出来的一切，在这里变成 { status, body }。
 *  领域错误自带 toJSON()（形状由 posts/errors.mjs 保证）；
 *  apiError 造的 OutsideRoot / NotFound / 413 / 400 走下面那条分支，形状与重构前逐字一致。 */
export function mapError(err) {
	const status = err?.status || 500;
	if (typeof err?.toJSON === "function") return { status, body: err.toJSON() };
	return {
		status,
		body: { error: String(err?.message || err), ...(err?.extra ? { detail: err.extra } : {}) },
	};
}
