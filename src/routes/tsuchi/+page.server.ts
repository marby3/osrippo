// 通知の一覧（Issue #78。設計書 docs/spec/78.md 決めたこと8・9）。1ページ目を開くと既読になる。
// ほかのサイトから開いたときは、本人が読むつもりとは限らないので既読にしない（docs/spec/329.md の15）
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import type { ROLES } from '#lib/db/schema.ts';
import { parsePage } from '#lib/domain/issues.ts';
import { fromOtherSite, nowOf, sessionsAt } from '#lib/server/client.ts';
import { notificationPage } from '#lib/server/notification-page.ts';
import { staffMenuOf } from '#lib/server/staff-work.ts';
import { requireUser } from '#lib/server/require-user.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const page = parsePage(event.url.searchParams.get('page'));
	if (page === null) error(404);
	const now = nowOf(event);
	const db = drizzle(env.DB);
	const { minutes } = sessionsAt(now);
	const { items, hasNext, term } = await notificationPage(db, user.id, now, minutes, page, !fromOtherSite(event.request));
	// 全体の枠は、1ページ目では委員長と理事の行を読まない。ここで読んだものから、運営の画面へのリンクを返す（Issue #289）
	const kanri = page === 1 && term ? await staffMenuOf(db, { id: user.id, role: (user.role ?? null) as (typeof ROLES)[number] | null }, term, now, minutes) : null;
	return { ...(kanri ? { kanri } : {}), items, hasNext, page, ifBand: true as const };
};
