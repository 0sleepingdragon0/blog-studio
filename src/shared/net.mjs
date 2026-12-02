// 端口探测 + 带超时的取字节。blog-studio 不许静默换端口——换了就找不到界面。
// fetchText 从 deploy 域提到这里：部署后的在线校验和收录体检都要它（依赖规则 4：≥2 个域用才进 shared/）。
import net from "node:net";

import { HOST } from "../config.mjs";

export function portBusy(port) {
	return new Promise((resolve) => {
		const s = net.connect(port, HOST);
		s.on("connect", () => {
			s.destroy();
			resolve(true);
		});
		s.on("error", () => resolve(false));
		s.setTimeout(1500, () => {
			s.destroy();
			resolve(false);
		});
	});
}

/** GET 一份文本。超时和网络错折进返回值而不是抛异常——调用方要的就是"取不到"这条信息本身。
 *  AbortSignal.timeout 罩住整个生命周期（含读 body），不会吊着界面转圈。 */
export async function fetchText(url, ms = 15000) {
	try {
		const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
		const body = await res.text().catch(() => "");
		return { ok: res.ok, status: res.status, body };
	} catch (err) {
		return { ok: false, status: 0, body: null, error: String(err?.message || err) };
	}
}
