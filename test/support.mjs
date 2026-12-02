// 测试用 bootstrap：按本机 blog-studio.local.json（或 BLOG_ROOT）把配置灌好。
// 依赖真实博客文件的测试应把它作为第一个 import，并在未配置时 skip——
// 公开仓库的测试不指向任何人的本机路径，也不因为没设置就红。
import { loadAndApply } from "../src/setup/settings.mjs";

const state = loadAndApply();

export const configured = Boolean(state.blogRoot) && state.valid.ok && !state.error;
export const stateInfo = state;
