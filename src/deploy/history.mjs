// 部署历史（ROADMAP F）：每次真实部署 / IndexNow 推送追加一条，写工具自己的 history/deploy.json。
// 不进博客仓库（.gitignore）；dryRun 演练绝不写。stats 域按路径读这个文件，不 import 本模块。
import fs from "node:fs";

import { HISTORY_DIR, HISTORY_FILE } from "../config.mjs";

const MAX_ENTRIES = 200;

export function readHistory() {
	try {
		const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

export function appendHistory(entry) {
	const list = readHistory();
	list.push({ at: new Date().toISOString(), ...entry });
	fs.mkdirSync(HISTORY_DIR, { recursive: true });
	fs.writeFileSync(HISTORY_FILE, JSON.stringify(list, null, "\t") + "\n", "utf8");
	// 只留最近 200 条：这个文件是给人看的近期记录，不是审计日志
	return list.slice(-MAX_ENTRIES);
}
