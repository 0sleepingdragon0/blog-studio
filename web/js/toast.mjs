// toast 与 wrap：wrap 是"调一个 API、成功给好 toast、失败给坏 toast"的公共外壳，
// posts 和 quarantine 两边都在用，所以归这里而不归任何 panel。
import { $, el } from "./state.mjs";

export function toast(msg, kind) {
	const n = el("div", kind || "", msg);
	$("#toast").appendChild(n);
	setTimeout(() => n.remove(), kind === "bad" ? 9000 : 4200);
}

export async function wrap(fn, okMsg, alsoOpen) {
	try {
		const r = await fn();
		if (okMsg) toast(okMsg, "good");
		return r;
	} catch (e) {
		toast(e.message + (e.detail ? "：\n" + e.detail.join("\n") : ""), "bad");
		return null;
	}
}
