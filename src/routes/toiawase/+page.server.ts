// 問い合わせの窓口（Issue #231 基準4。設計書 docs/spec/231-b.md の A〜H）。
// writeGuard は使わない：書かれた側の人と、締め出された人が使えるように、ログイン、国、お約束への同意、締め出しのどれでも断らない
import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { parseContactKind, validateContact, type ContactErrors } from '#lib/domain/contact.ts';
import { checkTurnstile, clientOf, ipHashOf, isTestServer, nowOf } from '#lib/server/client.ts';
import { sendContact, takeContactSlot, type Mailer } from '#lib/server/contact.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ url, locals }) => ({
	kind: parseContactKind(url.searchParams.get('shurui')),
	/** ログインしていれば、添える表示名 */
	name: locals.user?.name ?? null,
	siteKey: env.TURNSTILE_SITE_KEY
});

/** 画面のテストのサーバーでは、x-test-mail: fail で送れなかったときにする */
const mailerOf = (event: RequestEvent): Mailer =>
	isTestServer(event.url) && event.request.headers.get('x-test-mail') === 'fail' ? { send: () => Promise.reject(new Error('x-test-mail')) } : env.CONTACT_EMAIL;

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const field = (name: string) => {
			const value = form.get(name);
			return typeof value === 'string' ? value : '';
		};
		const values = { kind: field('kind'), email: field('email'), target: field('target'), body: field('body') };
		const refuse = (status: number, message: string, errors: ContactErrors = {}) => fail(status, { values, message, errors });

		const checked = validateContact(values);
		if (!checked.ok) return refuse(400, ja.contact.invalid, checked.errors);
		const { ip } = clientOf(event);
		// 回線が分からなければ数えられないので、メールを案内する
		if (!ip) return refuse(503, ja.contact.failed);
		if (!(await checkTurnstile(event, field('cf-turnstile-response'), ip, 'toiawase'))) return refuse(400, ja.guard.turnstileFailed);
		if (!(await takeContactSlot(drizzle(env.DB), await ipHashOf(ip), checked.value.kind, nowOf(event)))) return refuse(429, ja.contact.tooMany);
		if (!(await sendContact(mailerOf(event), env.CONTACT_TO, checked.value, event.locals.user?.name ?? null))) return refuse(503, ja.contact.failed);
		return { sent: true as const };
	}
};
