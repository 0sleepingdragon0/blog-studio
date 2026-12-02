// 音乐域服务（ROADMAP I）：musicConfig.ts 的标量/meting/playlist 三处读写 + 音频文件上传。
// 托管区（playlist 数组）重写为规范单行形——数据逐键保留（round-trip 门禁管的是数据不丢，
// 不是字节不变）；用户手填的多行条目保存一次后归一，diff 里看得见。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT, PUBLIC_DIR } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite, ValidationError } from "../posts/errors.mjs";
import * as codec from "./config-codec.mjs";

function configFile() {
	return path.join(BLOG_ROOT, "src", "config", "musicConfig.ts");
}
function musicDir() {
	return path.join(PUBLIC_DIR, "assets", "music");
}
const AUDIO_EXT = new Set(["mp3", "m4a", "ogg", "flac", "wav"]);
const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const MAX_AUDIO = 25 * 1024 * 1024; // Cloudflare Pages 单文件硬限 25MiB，别让用户传了部署不出去的东西

// 魔数白名单：不引解码库也能挡住"把文本改名叫 .mp3 传上来"
const MAGIC = [
	{ ext: "mp3", test: (b) => (b.length > 3 && b.subarray(0, 3).toString("latin1") === "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
	{ ext: "flac", test: (b) => b.subarray(0, 4).toString("latin1") === "fLaC" },
	{ ext: "ogg", test: (b) => b.subarray(0, 4).toString("latin1") === "OggS" },
	{ ext: "wav", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" },
	{ ext: "m4a", test: (b) => b.length > 7 && b.subarray(4, 8).toString("latin1") === "ftyp" },
];

function readConfig() {
	const buf = fs.readFileSync(configFile());
	return { text: buf.toString("utf8"), hash: sha256(buf), parsed: codec.parseMusicConfig(buf.toString("utf8")) };
}

export function getMusic() {
	const { text, hash, parsed } = readConfig();
	let audioFiles = [];
	if (fs.existsSync(musicDir())) {
		audioFiles = fs
			.readdirSync(musicDir())
			.filter((f) => AUDIO_EXT.has(f.split(".").pop()?.toLowerCase() || ""))
			.map((f) => ({ file: `/assets/music/${f}`, bytes: fs.statSync(path.join(musicDir(), f)).size }))
			.sort((a, b) => a.file.localeCompare(b.file));
	}
	return {
		contentHash: hash,
		scalars: Object.fromEntries(parsed.fields.map((f) => [f.key, f.value])),
		meting: parsed.meting
			? {
					...Object.fromEntries(parsed.meting.scalars.map((f) => [f.key, f.value])),
					readonly: parsed.meting.readonly.map((f) => f.key),
				}
			: null,
		playlist: codec.listPlaylist(parsed),
		audioFiles,
	};
}

function validateEntry(entry, index) {
	const where = `第 ${index + 1} 首`;
	for (const k of ["name", "artist", "url"]) {
		if (typeof entry[k] !== "string" || entry[k].trim() === "") throw new ValidationError(`${where}缺 ${k}`);
	}
	if (!entry.url.trim().startsWith("/")) throw new ValidationError(`${where}的 url 要以 / 开头（相对 public 的站内路径，如 /assets/music/x.mp3）`);
	if (entry.cover !== undefined && entry.cover !== null && entry.cover !== "" && !String(entry.cover).startsWith("/")) {
		throw new ValidationError(`${where}的 cover 要以 / 开头`);
	}
	if (entry.lrc !== undefined && entry.lrc !== null && typeof entry.lrc !== "string") {
		throw new ValidationError(`${where}的 lrc 要是字符串（LRC 歌词内容本身，不是文件路径）`);
	}
}

/** 保存（哪段传了就改哪段）。payload: { scalars?, meting?, playlist?, contentHash, force? } */
export function saveMusic(payload) {
	const { text, hash, parsed } = readConfig();
	if (!payload.force && payload.contentHash && payload.contentHash !== hash) {
		throw new ConflictWrite(payload.contentHash, hash, { file: "src/config/musicConfig.ts" });
	}
	const hasScalars = payload.scalars && typeof payload.scalars === "object";
	const hasMeting = payload.meting && typeof payload.meting === "object";
	let playlistPairs = null;
	if (Array.isArray(payload.playlist)) {
		payload.playlist.forEach((e, i) => validateEntry(e, i));
		// 固定键序：name, artist, url, cover, lrc（可选键有值才带）
		playlistPairs = payload.playlist.map((e) => {
			const pairs = [];
			for (const k of ["name", "artist", "url", "cover", "lrc"]) {
				if (e[k] !== undefined && e[k] !== null && e[k] !== "") pairs.push({ key: k, value: e[k] });
			}
			for (const [k, v] of Object.entries(e)) {
				if (!["name", "artist", "url", "cover", "lrc"].includes(k) && v !== undefined && v !== null) pairs.push({ key: k, value: v });
			}
			return pairs;
		});
	}
	if (!hasScalars && !hasMeting && !Array.isArray(payload.playlist)) throw apiError(400, "没有要改的东西");

	const after = codec.applyMusicConfig(parsed, {
		scalars: hasScalars ? payload.scalars : {},
		meting: hasMeting ? payload.meting : {},
		playlist: playlistPairs,
	});
	const expect = {};
	if (hasScalars) expect.scalars = payload.scalars;
	if (hasMeting) expect.meting = payload.meting;
	if (playlistPairs) expect.playlist = playlistPairs.map((pairs) => Object.fromEntries(pairs.map((x) => [x.key, x.value])));
	const gate = codec.verifyMusicConfig(text, after, expect);
	if (!gate.ok) throw apiError(422, `musicConfig.ts 的 round-trip 检查不通过：${gate.reason}`, gate.detail);

	fs.writeFileSync(configFile(), after, "utf8");
	return { ok: true, contentHash: sha256(fs.readFileSync(configFile())) };
}

/** 音频上传：原始字节 + ?name=<base>&ext=<mp3|m4a|...>。落 public/assets/music/<name>.<ext>。 */
export function uploadAudio(bytes, name, ext) {
	const clean = String(name ?? "").trim();
	const e = String(ext ?? "").trim().toLowerCase();
	if (!clean) throw apiError(400, "缺 name 参数（文件名，不带扩展名）");
	if (!NAME_RE.test(clean)) throw apiError(400, "文件名只能用小写字母/数字/连字符，字母或数字开头");
	if (!AUDIO_EXT.has(e)) throw apiError(400, `扩展名只支持 ${[...AUDIO_EXT].join(" / ")}，收到 ${e || "(空)"}`);
	if (!bytes || !bytes.length) throw apiError(400, "请求体是空的，没收到音频");
	if (bytes.length > MAX_AUDIO) throw apiError(413, "音频超过 25 MB——Cloudflare Pages 单文件就装不下了，先压一压或切一下");
	const magic = MAGIC.find((m) => m.ext === e);
	if (magic && !magic.test(bytes)) throw apiError(400, `内容不像 ${e}（魔数对不上）——是不是改了扩展名就传？`);

	const dest = path.join(musicDir(), `${clean}.${e}`);
	if (fs.existsSync(dest)) throw apiError(409, `public/assets/music/${clean}.${e} 已经存在，换个名字`);
	fs.mkdirSync(musicDir(), { recursive: true });
	const tmp = `${dest}.tmp`;
	fs.writeFileSync(tmp, bytes);
	fs.renameSync(tmp, dest);
	return { ok: true, file: `/assets/music/${clean}.${e}`, bytes: bytes.length };
}
