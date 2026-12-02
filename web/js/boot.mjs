// 唯一入口：注入跨面板依赖（panel 之间不互相 import，全在这里接线），然后起界面。
import { getJSON } from "./api.mjs";
import { S, $ } from "./state.mjs";
import { toast } from "./toast.mjs";
import * as posts from "./panels/posts.mjs";
import * as editor from "./panels/editor.mjs";
import * as deploy from "./panels/deploy.mjs";
import * as quarantine from "./panels/quarantine.mjs";
import * as friends from "./panels/friends.mjs";
import * as music from "./panels/music.mjs";
import * as configForm from "./panels/config.mjs";
import * as configMore from "./panels/config-more.mjs";
import * as wallpaper from "./panels/wallpaper.mjs";
import * as tools from "./panels/tools.mjs";
import * as changelog from "./panels/changelog.mjs";
import * as configFile from "./panels/config-file.mjs";
import * as search from "./panels/search.mjs";
import * as gates from "./gates.mjs";
import { initCollapse, expandEditor } from "./collapse.mjs";

initCollapse();

/** 列表里点开文章 / 固定页 / 隔离区恢复时，把编辑器卡展开。boot 的初始 openPost 不走这里。 */
const openPostFromUi = (f, mode) => {
	expandEditor();
	return editor.openPost(f, mode);
};

posts.bind({ openPost: openPostFromUi, openSpecPage: (f) => openPostFromUi(f, "spec") });
editor.bind({
	renderPosts: posts.renderPosts,
	loadPosts: posts.loadPosts,
	loadGit: deploy.loadGit,
	loadSpecPages: posts.loadSpecPages,
	showConflict: gates.showConflict,
});
deploy.bind({
	loadPosts: posts.loadPosts,
	loadQuarantine: quarantine.loadQuarantine,
	askGate: gates.askGate,
	snapshotIsDirty: editor.snapshotIsDirty,
});
quarantine.bind({
	onEdit: editor.onEdit,
	loadPosts: posts.loadPosts,
	loadGit: deploy.loadGit,
	openPost: openPostFromUi,
});
friends.bind({ loadGit: deploy.loadGit });
music.bind({ loadGit: deploy.loadGit });
configForm.bind({ loadGit: deploy.loadGit });
configMore.bind({ loadGit: deploy.loadGit });
wallpaper.bind({ loadGit: deploy.loadGit });
tools.bind({ loadGit: deploy.loadGit });
changelog.bind({ loadGit: deploy.loadGit });
configFile.bind({ loadGit: deploy.loadGit });
search.bind();
gates.bindGate({ runDeploy: deploy.runDeploy, openCommit: deploy.openCommit });
gates.bindConflict({
	reload: () => editor.openPost(S.file),
	force: () => editor.savePost(true),
});

// 刷新按钮跨三个面板，就由组装层自己绑
$("#btn-reload").onclick = async () => {
	await deploy.loadGit();
	await posts.loadPosts();
	await quarantine.loadQuarantine();
	await deploy.loadStats();
	await deploy.loadDeployments();
	await tools.loadTools();
	await changelog.loadChangelog();
	await configFile.loadFiles();
	toast("状态已刷新");
};

async function boot() {
	const [postsData, images] = await Promise.all([getJSON("/api/posts"), getJSON("/api/images")]);
	S.posts = postsData.posts;
	S.images = images.images;
	S.fields = (await getJSON("/api/fields")).fields;
	posts.renderPosts();
	await posts.loadSpecPages();
	await deploy.loadGit();
	await quarantine.loadQuarantine();
	await deploy.loadStats();
	await deploy.loadDeployments();
	await friends.loadFriends();
	await music.loadMusic();
	await configForm.loadSiteConfig();
	await configMore.loadAll();
	await wallpaper.loadWallpaper();
	await tools.loadTools();
	await changelog.loadChangelog();
	await configFile.loadFiles();
	const first = [...S.posts].sort((a, b) => String(b.published).localeCompare(String(a.published)))[0];
	if (first) await editor.openPost(first.file);
}
boot().catch((e) => toast(e.message, "bad"));
