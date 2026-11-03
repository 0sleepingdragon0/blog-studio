// git 域的错误。形状靠 toJSON 固定，mapError 直接用它——detail 是 git 的输出，files 是已经 add 过的文件。
export class CommitFailed extends Error {
	constructor(files, detail) {
		super("git commit 失败");
		this.status = 500;
		this.toJSON = () => ({ error: this.message, detail, files });
	}
}
