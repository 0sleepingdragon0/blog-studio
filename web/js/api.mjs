// API 客户端：三个 fetch 形状盖住全部后端接口——普通 JSON、写 JSON、SSE 长任务。
// 错误统一包装成带 status/detail/conflict 的 Error，调用方（savePost / wrap）按字段分流。
function errOf(j, status) {
	const e = new Error(j && j.error ? j.error : "HTTP " + status);
	e.status = status;
	e.detail = j && j.detail;
	e.conflict = j && j.conflict;
	e.currentHash = j && j.currentHash;
	return e;
}

export async function getJSON(p) {
	const r = await fetch(p, { cache: "no-store" });
	const j = await r.json().catch(() => ({}));
	if (!r.ok) throw errOf(j, r.status);
	return j;
}

export async function postJSON(p, body) {
	const r = await fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
	const j = await r.json().catch(() => ({}));
	if (!r.ok) throw errOf(j, r.status);
	return j;
}

/** SSE 读端：按空行切事件块，块内取 `data: ` 行解析成对象喂给 onEvent。半包由 buf 拼接兜住。 */
export async function streamPost(p, body, onEvent) {
	const r = await fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
	if (!r.ok || !r.body) throw errOf(await r.json().catch(() => ({})), r.status);
	const reader = r.body.getReader();
	const dec = new TextDecoder("utf-8");
	let buf = "";
	for (;;) {
		const { value, done } = await reader.read();
		if (done) break;
		buf += dec.decode(value, { stream: true });
		let i;
		while ((i = buf.indexOf("\n\n")) >= 0) {
			const chunk = buf.slice(0, i);
			buf = buf.slice(i + 2);
			for (const line of chunk.split("\n")) {
				if (!line.startsWith("data: ")) continue;
				try {
					onEvent(JSON.parse(line.slice(6)));
				} catch {}
			}
		}
	}
}
