// 書き込みの前の確かめ（設計書 docs/spec/25.md 決めたこと7〜9・12）：アクセス元の国と IP、Turnstile
import { env } from 'cloudflare:workers';
import { fail, type ActionFailure, type RequestEvent } from '@sveltejs/kit';
import { ja } from '../copy/ja';
import { hashIp } from '../domain/ip';
import type { Refusal } from '../domain/limits';
import type { TurnstileAction } from '../domain/turnstile';
import { sessionAt, sessionMinutes } from '../domain/session';
import { requireAgreement } from './agreements';
import { activeBan, type Actor } from './issues';
import { activeSuspension, type Suspension } from './suspensions';
import type { Db } from './law';
import { verifyTurnstile } from './turnstile';
import { expertStateAt, legislatorAt } from './verifications';
import { electionActive } from './elections';

const isLocalHost = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname);

/** 画面のテストのサーバー：TEST_LOGIN が "1" で、要求のホストが手元（docs/spec/23.md 決めたこと10と同じ条件） */
export const isTestServer = (url: URL) => env.TEST_LOGIN === '1' && isLocalHost(url);

/** タイムゾーン付きの ISO 8601（秒と小数は任意）。日付だけ、タイムゾーンなしは受け付けない */
const TEST_NOW = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * x-test-now を読む。形の違う値は null。Date.parse は 2月30日を3月2日に、24時を翌日0時に繰り上げるので使わず、
 * 年・月・日・時・分・秒を組み立て直して、元の値と同じになるものだけを通す
 */
function parseTestNow(raw: string): number | null {
	const m = TEST_NOW.exec(raw);
	if (!m) return null;
	const [y, mo, d, h, mi, sec] = [1, 2, 3, 4, 5, 6].map((i) => Number(m[i] ?? 0));
	const local = Date.UTC(y, mo - 1, d, h, mi, sec);
	const t = new Date(local);
	if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || t.getUTCHours() !== h || t.getUTCMinutes() !== mi || t.getUTCSeconds() !== sec) {
		return null;
	}
	const offset = m[8] === 'Z' ? 0 : (m[9] === '-' ? -1 : 1) * (Number(m[10]) * 60 + Number(m[11])) * 60 * 1000;
	return local + Math.round(Number(m[7] ?? 0) * 1000) - offset;
}

/**
 * サーバーの「いま」（Issue #44）。画面のテストのサーバーでは x-test-now で決められる（会期の表示、書き込みの時刻、
 * レート制限と締め出しの数え）。形の違う値と、フラグのないサーバーでは本当の時刻。ログインと登録の日時はこれを使わない
 */
export function nowOf(event: Pick<RequestEvent, 'url' | 'request'>): number {
	if (isTestServer(event.url)) {
		const ms = parseTestNow(event.request.headers.get('x-test-now') ?? '');
		if (ms !== null) return ms;
	}
	return Date.now();
}

/**
 * now を含む会期と一つ前の会期（Issue #44・#49）。発議の時刻と発議要件が同じ会期になるよう、呼ぶ側の now を受け取る。
 * 開発用の短い会期は pnpm dev のときだけ（ビルドしたサーバーでは import.meta.env.DEV が false）
 */
export function sessionsAt(now: number) {
	const minutes = sessionMinutes(import.meta.env.DEV, env.SESSION_MINUTES);
	const session = sessionAt(now, minutes);
	return { session, previous: sessionAt(session.startsAt - 1, minutes), minutes };
}

/**
 * アクセス元の国と IP。手元では国を JP とし（手元の wrangler は US などにするため）、画面のテストではヘッダーで差し替えられる。
 * 本番は公開のホスト名で届くので、手元の分岐には入らない
 */
export function clientOf(event: Pick<RequestEvent, 'url' | 'request'>): { country: string | null; ip: string | null } {
	const headers = event.request.headers;
	if (isLocalHost(event.url)) {
		const test = isTestServer(event.url);
		return {
			country: (test && headers.get('x-test-country')) || 'JP',
			ip: (test && headers.get('x-test-ip')) || headers.get('cf-connecting-ip') || '127.0.0.1'
		};
	}
	// SvelteKit 3 の adapter は platform を作らず、Worker が受け取った要求をそのまま event.request に渡す。
	// その要求に Cloudflare が付ける request.cf だけを信じる（ヘッダーはクライアントが送れるので使わない）
	const cf = (event.request as Request & { cf?: { country?: string } }).cf;
	return { country: cf?.country ?? null, ip: headers.get('cf-connecting-ip') };
}

/** 日本からのアクセスだけ（Tor の T1、分からないときは断る） */
export const allowedCountry = (country: string | null) => country === 'JP';

export const ipHashOf = (ip: string) => hashIp(env.IP_HASH_SECRET, ip);

/** ほかのサイトのリンクなどから開いた要求か（docs/spec/329.md の15）。ブラウザが知らせないときは false */
export const fromOtherSite = (request: Request) => request.headers.get('sec-fetch-site') === 'cross-site';

/**
 * Turnstile のトークンを確かめる。action は入口の名前で、画面の部品に渡したものと同じにする。
 * 画面のテストのサーバーでは外部に問い合わせず、test-pass と、入口の名前を付けた test-pass:<action> だけを通す
 */
export function checkTurnstile(event: Pick<RequestEvent, 'url'>, token: string, ip: string, action: TurnstileAction): Promise<boolean> {
	if (isTestServer(event.url)) return Promise.resolve(token === 'test-pass' || token === `test-pass:${action}`);
	return verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, ip, isLocalHost(event.url) ? null : { hostname: event.url.hostname, action });
}

/** 断るときの文言（画面には実装用語を出さない） */
export function refusalMessage(refusal: Refusal): string {
	const message = ja.guard.refusals[refusal.kind];
	return typeof message === 'function' ? message(refusal.retryAt ?? Date.now(), refusal.max ?? 1) : message;
}

/** 運営に止められている人の書き込みを断る */
export const suspendedFail = (s: Suspension) => fail(403, { message: ja.suspension.refused(s.reason, s.until) });

/**
 * 何のための書き込みか（設計書 docs/spec/158.md の 2）。participate はゲームに参加する書き込みで、議員は断る。
 * speak は法案の質疑・答弁・補足、read は「読んだ」の記録、report は通報、settle は前にした参加の取り消しと、
 * 提出者・共同提出者としての同意や後始末で、議員もできる（議員になる前の約束を果たせるように）。自分の名前を変えるのも settle（Issue #290）。
 * legislator は議員だけの書き込み（「拾った」ステータス。Issue #150）で、議員でなければ断る。
 * expert は有識者だけの書き込み（専門家の解説。Issue #152）で、有識者でなければ断り、立候補した選挙の期間中も断る。
 * 選挙期間中の議員は、legislator と speak（質疑・答弁・補足）を断る（Issue #151）。read（「読んだ」の記録）はだれでも通す。
 * staff は委員長・理事・運営の操作（質疑の論点。Issue #168）で、役職は呼ぶ側が確かめる。国と締め出しだけを見る
 */
export type WriteUse = 'participate' | 'speak' | 'read' | 'report' | 'settle' | 'legislator' | 'expert' | 'staff';

/**
 * 書き込みの前の確かめ：国 → β版のお約束への同意（Issue #200）→ 運営による停止（Issue #231）→ 締め出し（設計書 決めたこと12）→ 議員（docs/spec/158.md）。
 * allowSuspended は、止まっていても通すかもしれない書き込み（割り当ての票と、要調整を直すこと。docs/spec/231-b.md の M。番号の名前に戻すこと。docs/spec/290.md の M3）。呼ぶ側が、返した suspension を見て決める
 * 通れば書き込む人（IP はハッシュ）を、通らなければ画面に出す失敗を返す。
 * いまの版のお約束に同意していなければ、失敗を返さず、お約束のページへ 303 で送る（同意すると送った画面に戻る）
 */
export async function writeGuard(
	event: Pick<RequestEvent, 'url' | 'request'>,
	db: Db,
	user: { id: string; createdAt: Date },
	now: number,
	use: WriteUse,
	allowSuspended = false
): Promise<{ ok: true; actor: Actor; ip: string; suspension: Suspension | null } | { ok: false; failure: ActionFailure<{ message: string }> }> {
	const { country, ip } = clientOf(event);
	if (!allowedCountry(country) || !ip) return { ok: false, failure: fail(403, { message: ja.guard.outsideJapan }) };
	await requireAgreement(event, db, user.id);
	const suspension = await activeSuspension(db, user.id, now);
	// 「読んだ」の記録は止めない（読むことは続けられ、投稿の評価の計算も変えない。docs/spec/231-b.md の L）
	if (suspension && use !== 'read' && !allowSuspended) return { ok: false, failure: suspendedFail(suspension) };
	const until = await activeBan(db, user.id, now);
	if (until !== null) return { ok: false, failure: fail(429, { message: ja.guard.banned(until) }) };
	if (use === 'participate' && (await legislatorAt(db, user.id, now))) return { ok: false, failure: fail(403, { message: ja.guard.legislator }) };
	if (use === 'expert') {
		const state = await expertStateAt(db, user.id, now);
		if (state === null) return { ok: false, failure: fail(403, { message: ja.commentary.onlyExpert }) };
		if (state === 'stopped') return { ok: false, failure: fail(403, { message: ja.commentary.electionStopped }) };
	}
	if (use === 'legislator' || use === 'speak') {
		const legislator = await legislatorAt(db, user.id, now);
		if (use === 'legislator' && !legislator) return { ok: false, failure: fail(403, { message: ja.guard.onlyLegislator }) };
		if (legislator && (await electionActive(db, now))) return { ok: false, failure: fail(403, { message: ja.election.stopped }) };
	}
	return { ok: true, ip, suspension, actor: { userId: user.id, registeredAt: user.createdAt.getTime(), ipHash: await ipHashOf(ip) } };
}
