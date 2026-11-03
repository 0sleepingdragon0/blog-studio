// 领域错误。service 只抛这些，routes 查表映射成 HTTP 状态码 + JSON 形状。
// 状态码与 detail 字段名必须和重构前一致，否则前端 savePost 的冲突/门禁分支会静默失效。
export class UnsupportedStructure extends Error {
	constructor(detail, contentHash) {
		super("frontmatter 里有这个工具解析不了的结构，拒写");
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail, contentHash });
	}
}
export class ConflictWrite extends Error {
	constructor(loadedHash, currentHash, current) {
		super("这个文件在你读它之后又被改过了，拒写");
		this.status = 409;
		this.toJSON = () => ({ error: this.message, conflict: true, loadedHash, currentHash, current });
	}
}
export class Unserializable extends Error {
	constructor(problems, contentHash) {
		super("有字段序列化不了，拒写");
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail: problems, contentHash });
	}
}
export class RoundTripFailed extends Error {
	constructor(gate, contentHash) {
		super(`round-trip 检查不通过：${gate.reason}`);
		this.status = 422;
		this.toJSON = () => ({ error: this.message, detail: gate.detail, contentHash });
	}
}
export class ValidationError extends Error {
	constructor(message) { super(message); this.status = 400; }
}
