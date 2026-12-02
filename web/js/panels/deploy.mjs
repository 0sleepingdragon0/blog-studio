// 部署面板：git 状态渲染 / 逃生口 / 长任务运行 / 提交对话框 / 六个部署按钮。
// loadPosts、loadQuarantine、askGate、snapshotIsDirty 由 boot 注入（跨面板不互相 import）。
import { S, $, el, getPendingDeploy, setPendingDeploy } from "../state.mjs";
import { getJSON, postJSON, streamPost } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";
import { logLine } from "../log.mjs";

let loadPosts = null;
let loadQuarantine = null;
let askGate = null;
let snapshotIsDirty = null;

/** 注入跨面板依赖 + 绑定本面板的一次性事件。 */
export function bind(deps) {
	loadPosts = deps.loadPosts;
	loadQuarantine = deps.loadQuarantine;
	askGate = deps.askGate;
	snapshotIsDirty = deps.snapshotIsDirty;

	$("#commit-do").onclick = async () => {
		const files = [...$("#commit-files").querySelectorAll("input:checked")].map((i) => i.value);
		const message = $("#commit-message").value.trim();
		if (!files.length) return toast("至少勾一个文件（工具不用 git add -A）", "bad");
		if (!message) return toast("要有提交信息", "bad");
		const j = await wrap(() => postJSON("/api/git/commit", { files, message }));
		if (!j) return;
		toast(`已提交 ${j.files.length} 个文件 → HEAD ${j.head.slice(0, 8)}`, "good");
		$("#dlg-commit").close();
		await loadGit();
		await loadPosts();
		await loadQuarantine();
		if (getPendingDeploy()) {
			const next = getPendingDeploy();
			setPendingDeploy(null);
			runDeploy(next.pathname, next.body);
		}
	};
	$("#commit-cancel").onclick = () => {
		setPendingDeploy(null);
		$("#dlg-commit").close();
	};

	$("#btn-build").onclick = () => runDeploy("/api/build", {});
	$("#btn-deploy").onclick = () => runDeploy("/api/deploy", {});
	$("#btn-indexnow").onclick = () => runDeploy("/api/indexnow", {});
	$("#btn-dry").onclick = () => runDeploy(S.git && publicDirty().length ? "/api/deploy/fast" : "/api/deploy", { dryRun: true });
	$("#btn-fast").onclick = () => {
		const files = publicDirty();
		if (!files.length) {
			toast("public/ 下没有未提交的改动，快路径没东西可拷。要提这个就得走完整构建。", "bad");
			return;
		}
		runDeploy("/api/deploy/fast", { files });
	};
	$("#btn-clear-log").onclick = () => {
		$("#log").textContent = "";
	};

	$("#btn-list-deploys").onclick = () => loadDeployments();

	$("#btn-dev").onclick = async () => {
		setRunning(true, "astro dev");
		window.open("http://127.0.0.1:4321", "_blank", "noopener");
		toast("astro dev 在后台跑，界面开在 4321；关掉这个页面它就退");
		try {
			await streamPost("/api/dev", {}, logLine);
		} catch (e) {
			toast(e.message, "bad");
		} finally {
			setRunning(false);
		}
	};
}

/** 状态一览（ROADMAP F）：文章/草稿数、dist 与 pagefind 体积、上次部署与推送。只读，失败不挡别的。 */
export async function loadStats() {
	const j = await getJSON("/api/stats");
	const g = $("#stats-line");
	if (!g) return;
	const fmt = (b) => (b === null ? "无 dist" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.round(b / 1024) + " KB");
	g.textContent = "";
	g.appendChild(el("div", "", `文章 ${j.posts} 篇（草稿 ${j.drafts}） · dist ${fmt(j.distBytes)} · pagefind ${fmt(j.pagefindBytes)}`));
	g.appendChild(
		el("div", "", j.lastBuild ? `上次部署 ${j.lastBuild.at.slice(0, 16).replace("T", " ")} · ${j.lastBuild.via} · ${(j.lastBuild.ms / 1000).toFixed(1)}s` : "还没有部署记录（history/deploy.json 会在真实部署后出现）"),
	);
	g.appendChild(
		el("div", "", j.lastIndexnow ? `上次 IndexNow ${j.lastIndexnow.at.slice(0, 16).replace("T", " ")} · HTTP ${j.lastIndexnow.code}` : "还没有 IndexNow 推送记录"),
	);
}

/** Pages 历史版本卡（ROADMAP C）：列部署 + 一键回滚。列表失败给一句话，不挡别的卡。 */
export async function loadDeployments() {
	const g = $("#deploys-line");
	if (!g) return;
	let j;
	try {
		j = await getJSON("/api/deploy/list");
	} catch (e) {
		g.textContent = "";
		g.appendChild(el("div", "", `列表拉不到：${e.message}`));
		return;
	}
	g.textContent = "";
	for (const d of j.deployments.slice(0, 10)) {
		const row = el("div", "");
		row.appendChild(el("span", "", `${d.when} · ${d.source} · ${d.branch}`));
		if (d.url) {
			const a = el("a", "", " 打开");
			a.href = d.url;
			a.target = "_blank";
			a.rel = "noreferrer";
			row.appendChild(a);
		}
		const rb = el("button", "tiny ghost", " 回滚到这版");
		rb.style.marginLeft = "6px";
		rb.onclick = () => rollbackTo(d);
		row.appendChild(rb);
		g.appendChild(row);
	}
}

function rollbackTo(d) {
	const note = d.environment === "Production" ? "" : `\n\n注意：这是一次 ${d.environment} 环境的部署。`;
	if (!confirm(`把生产切回这版？\n\n${d.when} · ${d.source} · ${d.url || d.id}${note}\n\n域名立即生效；部署记录不会被删，随时可以再切回来。`)) return;
	runDeploy("/api/deploy/rollback", { id: d.id }).then(loadDeployments);
}

export async function loadGit() {
	const j = await wrap(() => getJSON("/api/git/status"));
	if (!j) return;
	S.git = j;
	$("#sha").textContent = "HEAD " + j.head.slice(0, 8);
	$("#pill-branch").textContent = j.branch;
	const pill = $("#pill-dirty");
	pill.textContent = j.dirty.length ? `脏 ${j.dirty.length}` : "工作区干净";
	pill.className = "pill " + (j.dirty.length ? "dirty" : "clean");
	$("#pill-dist").textContent = j.buildMark ? `dist ← ${String(j.buildMark.head).slice(0, 8)} (${j.buildMark.via})` : j.dist ? "dist 无构建标记" : "没有 dist";
	$("#btn-commit").disabled = !j.dirty.length;
	const g = $("#git-line");
	g.textContent = "";
	g.appendChild(el("div", "", `仓库 ${j.head.slice(0, 40)}`));
	g.appendChild(el("div", "", `分支 ${j.branch} · 脏文件 ${j.dirty.length} · 固定页 ${j.specPages.length} · 配置 ${j.configFiles.length}`));
	g.appendChild(
		el(
			"div",
			j.upstream ? "" : "note-small",
			j.upstream
				? `发布通道 ${j.upstream}：领先 ${j.ahead ?? "?"} · 落后 ${j.behind ?? "?"}（push 到 main 会触发 GitHub Actions 再部署）`
				: "发布通道：未设置上游（push 不会自动部署）",
		),
	);
	g.appendChild(
		el("div", "", j.buildMark ? `构建标记 ${j.buildMark.via} · ${j.buildMark.builtAt}` : "构建标记 没有（快路径会被拒，见 §5.4）"),
	);
	for (const d of j.dirty.slice(0, 12)) g.appendChild(el("div", "", `  ${d.xy} ${d.path}`));
	if (j.dirty.length > 12) g.appendChild(el("div", "", `  … 还有 ${j.dirty.length - 12} 个`));
	renderEscapeHatch(j);
}

function renderEscapeHatch(j) {
	const box = $("#escape-hatch");
	box.textContent = "";
	for (const f of j.specPages) {
		const b = el("button", "tiny ghost", f.split("/").pop());
		b.title = f;
		b.onclick = () => wrap(() => postJSON("/api/open?file=" + encodeURIComponent(f)), "已在编辑器里打开");
		box.appendChild(b);
	}
	for (const q of j.quickFiles ?? []) {
		const b = el("button", "tiny ghost", q.label);
		b.title = q.path;
		b.onclick = () => wrap(() => postJSON("/api/open?file=" + encodeURIComponent(q.path)), "已在编辑器里打开");
		box.appendChild(b);
	}
	const more = el("select");
	more.style.maxWidth = "150px";
	for (const f of j.configFiles) {
		const o = el("option", "", f.replace("src/config/", ""));
		o.value = f;
		more.appendChild(o);
	}
	const openBtn = el("button", "tiny", "打开配置");
	openBtn.onclick = () => wrap(() => postJSON("/api/open?file=" + encodeURIComponent(more.value)), "已在编辑器里打开");
	box.append(more, openBtn);
}

function setRunning(on, label) {
	S.running = on;
	for (const id of ["#btn-build", "#btn-deploy", "#btn-fast", "#btn-indexnow", "#btn-dry", "#btn-dev", "#btn-save"]) $(id).disabled = on || (id === "#btn-save" && !snapshotIsDirty());
	if (on) toast(label + " 开始了，日志在下面");
}

export async function runDeploy(pathname, body) {
	setRunning(true, pathname);
	let gate = null;
	try {
		await streamPost(pathname, body, (ev) => {
			logLine(ev);
			if (ev.type === "gate") gate = ev;
			if (ev.type === "result" || ev.type === "done") loadGit();
		});
	} catch (e) {
		toast(e.message, "bad");
	} finally {
		setRunning(false);
	}
	if (gate) askGate(gate, pathname, body);
	await loadPosts();
}

export function publicDirty() {
	return (S.git ? S.git.dirty : []).filter((d) => d.path.startsWith("public/")).map((d) => d.path);
}

export function openCommit() {
	const box = $("#commit-files");
	box.textContent = "";
	if (!S.git.dirty.length) {
		box.appendChild(el("div", "", "工作区是干净的，没有要提交的东西"));
	}
	for (const d of S.git.dirty) {
		const label = el("label");
		const cb = el("input");
		cb.type = "checkbox";
		cb.value = d.path;
		cb.checked = true;
		label.append(cb, el("span", "", `${d.xy} ${d.path}`));
		box.appendChild(label);
	}
	$("#commit-message").value = "";
	$("#dlg-commit").showModal();
}
