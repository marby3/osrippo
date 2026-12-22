// 答弁イベントの告知（Issue #153）。議員だけ。ほかの人には 404（送っても writeGuard の legislator で 403）
import { error, fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { parseToben } from '#lib/domain/toben.ts';
import { requireAgreement } from '#lib/server/agreements.ts';
import { nowOf, writeGuard } from '#lib/server/client.ts';
import { createToben, overlapsElection, tobenTarget } from '#lib/server/toben.ts';
import { legislatorAt } from '#lib/server/verifications.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	const db = drizzle(env.DB);
	if (!user || !(await legislatorAt(db, user.id, nowOf(event)))) error(404);
	// 書いた文が消えないよう、書く画面を開く前にお約束に同意してもらう（Issue #200）
	await requireAgreement(event, db, user.id);
	return {};
};

export const actions: Actions = {
	default: async (event) => {
		const user = event.locals.user;
		if (!user) error(403);
		const db = drizzle(env.DB);
		const now = nowOf(event);
		const guard = await writeGuard(event, db, user, now, 'legislator');
		if (!guard.ok) return guard.failure;
		const form = await event.request.formData();
		const field = (name: string) => (form.has(name) ? String(form.get(name)) : null);
		const values = { kind: field('kind'), target: field('target'), title: field('title'), starts: field('starts'), ends: field('ends') };
		const parsed = parseToben(values, now);
		if (!parsed.ok) return fail(400, { message: ja.toben.errors[parsed.error], values });
		const v = parsed.value;
		const target = await tobenTarget(db, v.kind, v.targetId);
		if (target === 'hidden') return fail(403, { message: ja.bill.hidden.op, values });
		if (target === 'missing') return fail(400, { message: ja.toben.errors.missing, values });
		if (await overlapsElection(db, v.startsAt, v.endsAt)) return fail(400, { message: ja.toben.errors.election, values });
		const id = await createToben(db, { userId: user.id, ...v }, now);
		if (id === null) return fail(403, { message: ja.bill.hidden.op, values });
		redirect(303, `/toben/${id}`);
	}
};
