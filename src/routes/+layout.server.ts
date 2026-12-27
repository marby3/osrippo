// 全体のメニューのベル（Issue #85）。未読の数はページを移るたびに求め直す
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { fromOtherSite, nowOf, sessionsAt } from '#lib/server/client.ts';
import { menuState } from '#lib/server/notification-page.ts';
import { staffMenuOf } from '#lib/server/staff-work.ts';
import { legislatorNameAt } from '#lib/server/verifications.ts';
import type { ROLES } from '#lib/db/schema.ts';
import { isLaunchAt } from '#lib/domain/launch.ts';
import { electionActive } from '#lib/server/elections.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	// url を読むと、ページを移るたびにこの load が走り直す（読まないと、通知を読んだあとも古い数が残る）
	const { pathname, searchParams } = event.url;
	const user = event.locals.user;
	// 表示の設定（Issue #129）。法令のページの「表示の設定」が今の値を選んだ状態で出すために使う
	const display = event.locals.display;
	const now = nowOf(event);
	// 公開月か（Issue #228）。参加の決まりの説明の文を出し分ける
	const launch = isLaunchAt(now);
	// ステージングか（Issue #383）。ロゴとファビコンを赤にし、ヘッダーに「確認用」の札を出す
	const staging = env.STAGING === '1';
	if (!user) return { launch, staging, display, legislator: false, legislatorName: null, electionStopped: false, menu: { unread: null } };
	const db = drizzle(env.DB);
	// 議員か（設計書 docs/spec/158.md の 3）。議員には参加のボタンの代わりに文言を出し、ヘッダーに「議員用」と氏名を出す（docs/spec/149.md の 1）
	const legislatorName = await legislatorNameAt(db, user.id, now);
	const legislator = legislatorName !== null;
	// 選挙期間中の議員（Issue #151）。議員だけの書き込みと質疑のボタンの代わりに文言を出す
	const electionStopped = legislator && (await electionActive(db, now));
	const { minutes } = sessionsAt(now);
	const base = { launch, staging, display, legislator, legislatorName, electionStopped };
	const staffUser = { id: user.id, role: (user.role ?? null) as (typeof ROLES)[number] | null };
	// 運営の画面へのリンクと件数（Issue #289）。出さない人には、名前もデータに入れない
	const kanri = async (term: boolean) => {
		const menu = await staffMenuOf(db, staffUser, term, now, minutes);
		return menu ? { kanri: menu } : {};
	};
	// 通知の1ページ目（page なし。?page=1 は 404）は開くと既読になる。ページの load と並んで走るので、ここでは 0 として出す。
	// 委員長と理事の行はここでは読まないので、そのときのリンクはページの load が返す（src/routes/tsuchi/+page.server.ts）
	// ほかのサイトから開いたときは既読にならないので、ふつうに数える
	if (pathname === '/tsuchi' && searchParams.get('page') === null && !fromOtherSite(event.request)) return { ...base, menu: { unread: 0 }, ...(await kanri(false)) };
	const { unread, term } = await menuState(db, user.id, now, minutes);
	return { ...base, menu: { unread }, ...(await kanri(term)) };
};
