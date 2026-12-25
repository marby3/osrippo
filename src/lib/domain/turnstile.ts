/**
 * Turnstile の action（Issue #329。設計書 docs/spec/329.md の9）。書き込みの入口の名前で、画面の部品とサーバーの確かめで同じものを使う。
 * 英数字と _ と - だけ、32字まで（Cloudflare の決まり）
 */
export const TURNSTILE_ACTIONS = [
	'login',
	'touroku',
	'kadai',
	'kaiketsu',
	'houan',
	'shitsugi',
	// 質疑のカードの答弁と補足
	'toben-hosoku',
	'shusei',
	'shusei-hyo',
	'kaisetsu',
	'saiketsu',
	// 委員会の立候補、投票、署名（画面で1つのトークンを分け合う）
	'iinkai',
	// 答弁の回への質問
	'toben-shitsumon',
	'toiawase'
] as const;
export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[number];
