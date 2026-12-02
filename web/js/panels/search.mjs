// 收录体检面板（ROADMAP G）：一个按钮、一块只读报告。
// 不在 boot 里自动跑——它要出网打好几个请求，起界面时不该等它，也不该每次刷新都打一遍线上。
import { S, $, el } from "../state.mjs";
import { getJSON } from "../api.mjs";
import { toast } from "../toast.mjs";

const STATE_TEXT = { blocked: "屏蔽", allowed: "放行", unlisted: "无规则" };
const STATE_COLOR = { blocked: "var(--danger)", allowed: "var(--ok)", unlisted: "var(--muted)" };

function chip(ua, state, via) {
	const n = el("span", "", `${ua} ${STATE_TEXT[state] || state}${via === "*" ? "(走 *)" : ""}`);
	n.style.color = STATE_COLOR[state] || "var(--muted)";
	n.style.fontFamily = "var(--mono)";
	n.style.fontSize = "11.5px";
	return n;
}

function line(text, cls) {
	const n = el("div", cls || "", text);
	n.style.whiteSpace = "pre-wrap";
	return n;
}

function render(g, j) {
	g.textContent = "";
	g.appendChild(line(`体检于 ${j.at.replace("T", " ").slice(0, 19)} · 只读 · 没写博客仓库一个字`));
	for (const v of j.verdicts) g.appendChild(line(`· ${v}`));

	for (const t of j.targets) {
		g.appendChild(line(""));
		const head = el("div", "");
		head.appendChild(el("b", "", t.label));
		head.appendChild(document.createTextNode(` robots ${t.robots.ok ? `${t.robots.bytes} B / ${t.robots.groups} 块 / ${t.robots.blockedGroups} 屏蔽块` : "取不到"}`));
		g.appendChild(head);
		if (!t.robots.ok) {
			g.appendChild(line(`　取不到：${t.robots.error}`));
			continue;
		}
		const injected = t.robots.compare?.injected || [];
		if (injected.length) {
			const row = el("div", "");
			row.style.display = "flex";
			row.style.flexWrap = "wrap";
			row.style.gap = "6px";
			row.appendChild(el("span", "", `　注入屏蔽（${injected.length} 个 UA）：`));
			for (const ua of injected) {
				const n = el("span", "", ua);
				n.style.color = "var(--danger)";
				n.style.fontFamily = "var(--mono)";
				n.style.fontSize = "11.5px";
				row.appendChild(n);
			}
			g.appendChild(row);
		} else {
			g.appendChild(line("　注入屏蔽：无"));
		}
		const watch = el("div", "");
		watch.style.display = "flex";
		watch.style.flexWrap = "wrap";
		watch.style.gap = "8px";
		watch.appendChild(el("span", "", "　重点爬虫："));
		for (const w of t.robots.watched) watch.appendChild(chip(w.ua, w.state, w.via));
		g.appendChild(watch);
		if (t.key.file) g.appendChild(line(`　IndexNow 密钥 ${t.key.file} → HTTP ${t.key.status}${t.key.matches ? " 内容一致" : " 内容不一致或取不到"}`));
	}
}

export function bind() {
	const btn = $("#btn-search-check");
	if (!btn) return;
	btn.onclick = async () => {
		const g = $("#search-line");
		if (!g) return;
		btn.disabled = true;
		btn.textContent = "取线上文件…";
		g.textContent = "";
		g.appendChild(line("正在打 darknight.website 和 darknight-alp.pages.dev，各取 robots / sitemap / 密钥文件…"));
		try {
			const j = await getJSON("/api/search/check");
			S.search = j;
			render(g, j);
			toast("收录体检完成", "good");
		} catch (e) {
			g.textContent = "";
			g.appendChild(line(`体检没跑成：${e.message}`, "failed"));
			toast(`收录体检失败：${e.message}`, "bad");
		} finally {
			btn.disabled = false;
			btn.textContent = "跑一次体检";
		}
	};
}
