// 非表示の法案の代わりに出すページ（docs/spec/231.md の F）。題名も中身も渡さない
import { error, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { parseIssueId } from '#lib/domain/issues.ts';
import { canViewBill } from '#lib/server/bill-access.ts';
import { hasReportedBill } from '#lib/server/bill-moderation.ts';
import { billById } from '#lib/server/bills.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const id = parseIssueId(params.id);
	const db = drizzle(env.DB);
	const bill = id === null ? undefined : await billById(db, id);
	if (!bill) error(404);
	// 表示に戻ったときと、中身を見られる人は、法案のページへ
	if (await canViewBill(db, bill, locals.user?.id ?? null)) redirect(303, `/houan/${bill.id}`);
	// 自分の通報で隠れた人に、受け付けたことが分かるように（JS がないと、通報の返事がこのページになる）
	const reported = await hasReportedBill(db, bill.id, locals.user?.id ?? null);
	return { reported, hidden: { status: bill.moderationStatus, reason: bill.moderationReason } };
};
