// 本番の秘密の値のひな形と、その確かめ（設計書 docs/spec/203.md の4）。確かめは名前だけを返し、値は返さない
import { randomBytes } from 'node:crypto';

const SITE = 'https://os-rippo.jp';
const random = () => randomBytes(32).toString('base64url');

/** 本番の Worker に要る名前と、ひな形に入れる値。空は、運営者が自分で書く */
const TEMPLATE = {
	BETTER_AUTH_URL: () => SITE,
	BETTER_AUTH_SECRET: random,
	ACCOUNT_ID_SECRET: random,
	GOOGLE_CLIENT_ID: () => '',
	GOOGLE_CLIENT_SECRET: () => '',
	LINE_CLIENT_ID: () => '',
	LINE_CLIENT_SECRET: () => '',
	TURNSTILE_SECRET_KEY: () => '',
	IP_HASH_SECRET: random,
	CONTACT_TO: () => '',
	MIRROR_TOKEN: random
};
export const SECRET_NAMES = Object.keys(TEMPLATE) as (keyof typeof TEMPLATE)[];

/** wrangler deploy --secrets-file に渡す JSON */
export const secretsTemplate = () => `${JSON.stringify(Object.fromEntries(SECRET_NAMES.map((n) => [n, TEMPLATE[n]()])), null, '\t')}\n`;

/** 直すところを、名前だけで返す（なければ空）。JSON の失敗の文と、知らない名前には、値が混ざりうるので出さない */
export function checkSecrets(text: string): string[] {
	let values: unknown;
	try {
		values = JSON.parse(text);
	} catch {
		return ['JSON の形になっていません（" や , の抜けを見てください）'];
	}
	if (typeof values !== 'object' || values === null || Array.isArray(values)) return ['JSON の形が違います（{ } で囲みます）'];
	const given = values as Record<string, unknown>;
	const found = SECRET_NAMES.flatMap((name) => {
		const v = given[name];
		if (v === undefined || v === '') return [`${name}：空`];
		if (typeof v !== 'string') return [`${name}：" で囲んでください`];
		if (v !== v.trim()) return [`${name}：前か後ろに、空白か改行が入っています`];
		if (name === 'ACCOUNT_ID_SECRET' && v.length < 32) return [`${name}：短すぎます（32文字以上）`];
		return name === 'BETTER_AUTH_URL' && v !== SITE ? [`${name}：${SITE} ではありません`] : [];
	});
	const unknown = Object.keys(given).filter((k) => !(SECRET_NAMES as string[]).includes(k)).length;
	return unknown ? [...found, `知らない名前が${unknown}個あります`] : found;
}
