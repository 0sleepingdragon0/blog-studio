// config-forms 域路由表：siteConfig.ts 顶层标量 + announcement/profile/pages 三份配置 + 壁纸 + 通用配置文件。
import { sendJson, readBody } from "../http/respond.mjs";
import * as site from "./service.mjs";
import { announcementConfig } from "./announcement-service.mjs";
import { profileConfig } from "./profile-service.mjs";
import { pagesConfig } from "./pages-service.mjs";
import { getWallpaperConfig, saveWallpaperConfig } from "./wallpaper-service.mjs";
import { getConfigFile, listConfigFiles, saveConfigFile } from "./generic.mjs";

const FORMS = {
	"/api/config/site": site.getSiteConfig,
	"/api/config/announcement": () => announcementConfig.get(),
	"/api/config/profile": () => profileConfig.get(),
	"/api/config/pages": () => pagesConfig.get(),
	"/api/config/wallpaper": getWallpaperConfig,
	"/api/config/files": () => ({ files: listConfigFiles() }),
	"/api/config/file": (query) => getConfigFile(query.get("file")),
};

const SAVERS = {
	"/api/config/site": site.saveSiteConfig,
	"/api/config/announcement": (payload) => announcementConfig.save(payload),
	"/api/config/profile": (payload) => profileConfig.save(payload),
	"/api/config/pages": (payload) => pagesConfig.save(payload),
	"/api/config/wallpaper": saveWallpaperConfig,
	"/api/config/file": saveConfigFile,
};

export const GET = Object.fromEntries(
	Object.entries(FORMS).map(([route, get]) => [route, (req, res, query) => sendJson(res, 200, get(query))]),
);

export const POST = Object.fromEntries(
	Object.entries(SAVERS).map(([route, save]) => [
		route,
		async (req, res) => sendJson(res, 200, save(await readBody(req))),
	]),
);
