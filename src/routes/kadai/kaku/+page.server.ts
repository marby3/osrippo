// 課題を書く（設計書 docs/spec/25.md 決めたこと2・3・12）
import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { validateIssue, type IssueField } from '#lib/domain/issues.ts';
import { requireAgreement } from '#lib/server/agreements.ts';
import { checkTurnstile, nowOf, refusalMessage, writeGuard } from '#lib/server/client.ts';
import { createIssue, currentTopic } from '#lib/server/issues.ts';
import { roleOf } from '#lib/server/reports.ts';
import { requireUser } from '#lib/server/require-user.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	// 書いた文が消えないよう、書く画面を開く前にお約束に同意してもらう（Issue #200）
	await requireAgreement(event, db, user.id);
	// スマホは段のボタンを画面の下に留める（Issue #121）
	return { spBottomBar: true as const, topic: await currentTopic(db), operator: (await roleOf(db, user.id)) === 'operator', siteKey: env.TURNSTILE_SITE_KEY };
};

const FIELDS: IssueField[] = ['title', 'affected', 'example', 'topic'];

export const actions: Actions = {
	default: async (event) => {
		const user = requireUser(event);
		const db = drizzle(env.DB);
		const now = nowOf(event);
		const form = await event.request.formData();
		// 断ったときも入力は残す
		const fields = Object.fromEntries(FIELDS.map((f) => [f, String(form.get(f) ?? '')])) as Record<IssueField, string>;
		// 「事務局として出す」（Issue #403）。断ったときに外れると、個人の投稿として出てしまうので、これも残す
		const office = form.get('office') === '1';
		const values = { ...fields, office };

		const guard = await writeGuard(event, db, user, now, 'participate');
		if (!guard.ok) return fail(guard.failure.status, { ...guard.failure.data, values });
		if (office && (await roleOf(db, user.id)) !== 'operator') return fail(403, { message: ja.issue.officeOnly, values });
		if (!(await checkTurnstile(event, String(form.get('cf-turnstile-response') ?? ''), guard.ip, 'kadai'))) {
			return fail(400, { message: ja.guard.turnstileFailed, values });
		}
		const topic = await currentTopic(db);
		const checked = validateIssue(values, topic?.id ?? null);
		if (!checked.ok) return fail(400, { errors: checked.errors, values });
		const result = await createIssue(db, guard.actor, checked.value, now, office);
		if (!result.ok) return fail(429, { message: refusalMessage(result.refusal), values });
		redirect(303, `/kadai/${result.id}`);
	}
};
