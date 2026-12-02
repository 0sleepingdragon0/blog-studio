// 设置域服务：给设置页一份可显示的状态 + Windows 原生选目录对话框。
// 对话框只在用户点按钮时出现；非 Windows 直接 501，让用户手填路径。
import { spawn } from "node:child_process";

import { REPO_DIR } from "../config.mjs";
import { apiError } from "../http/respond.mjs";
import { resolveSettings } from "./settings.mjs";

export function setupState() {
	const s = resolveSettings();
	const ready = Boolean(s.blogRoot) && s.valid.ok && !s.error;
	return {
		ready,
		configured: Boolean(s.blogRoot),
		blogRoot: s.blogRoot,
		pagesProject: s.pagesProject,
		siteOrigin: s.siteOrigin,
		pagesOrigin: s.pagesOrigin,
		settingsFile: s.settingsFile,
		envOverride: s.envOverride,
		error: s.error || (s.blogRoot && !s.valid.ok ? s.valid.error : null),
	};
}

const PICK_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Select your Astro blog repository folder'
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
	[Console]::Out.Write($dlg.SelectedPath)
}
`;

export function pickFolder() {
	if (process.platform !== "win32") {
		throw apiError(501, "自动选目录只在 Windows 上可用——请直接把博客仓库路径填进输入框");
	}
	return new Promise((resolve) => {
		let child;
		try {
			child = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", PICK_SCRIPT], {
				cwd: REPO_DIR,
				shell: false,
				windowsHide: true,
			});
		} catch (err) {
			resolve({ error: `打不开选目录对话框：${String(err?.message || err)}` });
			return;
		}
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill();
		}, 10 * 60 * 1000);
		child.stdout.on("data", (b) => {
			stdout += b.toString("utf8");
		});
		child.stderr.on("data", (b) => {
			stderr += b.toString("utf8");
		});
		child.on("error", (err) => {
			clearTimeout(timer);
			resolve({ error: `选目录对话框起不来：${String(err?.message || err)}` });
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			if (timedOut) return resolve({ error: "等选目录超时（10 分钟）——关掉对话框后重试，或直接填路径" });
			if (code !== 0) return resolve({ error: `选目录对话框异常退出（${code}）：${(stderr || "").trim()}` });
			const picked = stdout.trim();
			resolve(picked ? { path: picked } : { cancelled: true });
		});
	});
}
