// 设置域路由：读取/保存本机设置、弹出 Windows 选目录对话框。
// 这三条在任何状态下都放行（main 的 guard 只拦其它接口），保存成功后 live binding 立即生效。
import { readBody, sendJson } from "../http/respond.mjs";
import { saveSettings } from "./settings.mjs";
import { pickFolder, setupState } from "./service.mjs";

export const GET = {
	"/api/setup": (req, res) => sendJson(res, 200, setupState()),
};

export const POST = {
	"/api/setup": async (req, res) => {
		const body = await readBody(req);
		saveSettings(body);
		sendJson(res, 200, { ok: true, ...setupState() });
	},
	"/api/setup/pick-folder": async (req, res) => {
		const out = await pickFolder();
		if (out.error) return sendJson(res, 500, { error: out.error });
		sendJson(res, 200, out);
	},
};
