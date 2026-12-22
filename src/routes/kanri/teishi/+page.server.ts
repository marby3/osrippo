// 投稿を書いた人のアカウントを止める画面（Issue #231 基準3。設計書 docs/spec/231-b.md の J・K）。運営だけ。ほかの人には表示も操作も 404
import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { parseIssueId } from '#lib/domain/issues.ts';
import { isRepeat, parseSuspensionSource, validateSuspension } from '#lib/domain/suspensions.ts';
import { allowedCountry, clientOf, nowOf } from '#lib/server/client.ts';
import { roleOf } from '#lib/server/reports.ts';
import { suspend, suspensionAccess, suspensionHistory, suspensionSubject, type Operator } from '#lib/server/suspension-staff.ts';
import type { Actions, PageServerLoad } from './$types';

/** 役職 → もとの投稿の形 → 扱えるか の順に見る。扱えない投稿は、あるかどうかも漏らさない */
async function targetOf(event: Pick<RequestEvent, 'locals' | 'url' | 'request'>) {
	const db = drizzle(env.DB);
	const user = event.locals.user;
	if (!user || (await roleOf(db, user.id)) !== 'operator') error(404);
	const staff: Operator = { userId: user.id, role: 'operator' };
	const kind = parseSuspensionSource(event.url.searchParams.get('kind'));
	const id = parseIssueId(event.url.searchParams.get('id') ?? '');
	if (kind === null || id === null) error(404);
	const access = await suspensionAccess(db, kind, id, staff);
	const subject = access === 'ok' || access === 'staff' ? await suspensionSubject(db, kind, id) : null;
	if (!subject) error(404);
	// 理由や解除のことは画面に渡さず、判定だけに使う
	return { db, staff, kind, id, subject, history: await suspensionHistory(db, kind, id), isStaff: access === 'staff' };
}

export const load: PageServerLoad = async (event) => {
	const { kind, id, subject, history, isStaff } = await targetOf(event);
	const now = nowOf(event);
	return {
		kind,
		id,
		...subject,
		/** 書いた人に役職がある（先に役職を外す） */
		isStaff,
		repeat: isRepeat(history, now),
		activeUntil: history.find((h) => h.liftedAt === null && h.until > now)?.until ?? null
	};
};

export const actions: Actions = {
	default: async (event) => {
		const { db, staff, kind, id, history } = await targetOf(event);
		const form = await event.request.formData();
		const field = (name: string) => (form.has(name) ? String(form.get(name)) : null);
		const values = { reason: field('reason'), days: field('days'), note: field('note'), staffNote: field('staffNote') };
		if (!allowedCountry(clientOf(event).country)) return fail(403, { message: ja.guard.outsideJapan, values });
		const now = nowOf(event);
		const checked = validateSuspension(values, history, now);
		if (!checked.ok) return fail(400, { message: ja.suspension.staff.errors[checked.error], values });
		const result = await suspend(db, staff, kind, id, checked.value, now);
		if (!result.ok) {
			if (result.reason === 'active') return fail(409, { message: ja.suspension.staff.errors.active, values });
			if (result.reason === 'staff') return fail(403, { message: ja.suspension.staff.isStaff, values });
			error(404);
		}
		redirect(303, '/kanri#suspensions-heading');
	}
};
