// 名前を「参加者」＋6桁に戻す画面（Issue #290 基準7。設計書 docs/spec/290.md の L・P〜R）。運営だけ。ほかの人には表示も操作も 404
import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { parseIssueId } from '#lib/domain/issues.ts';
import { parseNameResetReason, parseNameSource } from '#lib/domain/names.ts';
import { allowedCountry, clientOf, nowOf } from '#lib/server/client.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { namesAt, resetName, verifiedAt } from '#lib/server/name-staff.ts';
import { roleOf } from '#lib/server/reports.ts';
import type { Operator } from '#lib/server/suspension-staff.ts';
import type { Actions, PageServerLoad } from './$types';

async function targetOf(event: Pick<RequestEvent, 'locals' | 'url'>) {
	const db = drizzle(env.DB);
	const user = event.locals.user;
	if (!user || (await roleOf(db, user.id)) !== 'operator') error(404);
	const staff: Operator = { userId: user.id, role: 'operator' };
	const kind = parseNameSource(event.url.searchParams.get('kind'));
	const id = parseIssueId(event.url.searchParams.get('id') ?? '');
	if (kind === null || id === null) error(404);
	return { db: db as unknown as BatchDb, staff, kind, id };
}

export const load: PageServerLoad = async (event) => {
	const { db, staff, kind, id } = await targetOf(event);
	const now = nowOf(event);
	return { kind, id, people: await namesAt(db, kind, id, staff, now), verified: await verifiedAt(db, kind, id, staff, now) };
};

export const actions: Actions = {
	default: async (event) => {
		const { db, staff, kind, id } = await targetOf(event);
		const form = await event.request.formData();
		const name = String(form.get('name') ?? '');
		if (!allowedCountry(clientOf(event).country)) return fail(403, { message: ja.guard.outsideJapan, name });
		const reason = parseNameResetReason(String(form.get('reason') ?? ''));
		if (reason === null) return fail(400, { message: ja.names.staff.invalid, name });
		if (!(await resetName(db, staff, kind, id, name, reason, nowOf(event)))) return fail(409, { message: ja.names.staff.changed, name });
		return { done: true };
	}
};
