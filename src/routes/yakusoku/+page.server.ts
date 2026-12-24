// β版のお約束と、3つの文書への同意（Issue #200・#291、設計書 docs/spec/291.md）。
// 読むだけならだれでも開ける。同意のボタンは、ログインしていて、いまの版に同意していない人にだけ出す
import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { AGREEMENT_VERSION, readAgreement } from '#lib/domain/agreement.ts';
import { safeNext } from '#lib/domain/auth.ts';
import { agreedAt, recordAgreement } from '#lib/server/agreements.ts';
import { inviteRequired } from '#lib/server/invites.ts';
import { requireUser } from '#lib/server/require-user.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	// 戻り先は、このサイトの中だけ（外への URL はホームにする）
	const next = safeNext(url.searchParams.get('next'), url.origin);
	const at = user ? await agreedAt(drizzle(env.DB), user.id) : null;
	// ログインの直後に通ったとき。いまの版に同意していれば、画面を出さずに行き先へ送る
	if (at !== null && url.searchParams.get('login') === '1') redirect(303, next);
	return {
		next,
		version: AGREEMENT_VERSION,
		/** 招待コードの文を出すか（要るあいだだけ。Issue #274） */
		inviteRequired: await inviteRequired(drizzle(env.DB)),
		loggedIn: user !== null,
		agreedAt: at
	};
};

export const actions: Actions = {
	default: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		// 読んだ版といまの版が違う（読んでいるあいだに版が上がった、または形の違う値）なら、記録しない
		const { agreed, records } = readAgreement(form);
		if (!agreed || !records) {
			const old = [form.get('agree'), form.get('records')].some((v) => v !== null && v !== AGREEMENT_VERSION);
			return fail(400, {
				agreed,
				records,
				message: old ? ja.yakusoku.unknownVersion : null,
				agreeError: old || agreed ? null : ja.agreement.agreeRequired,
				recordsError: old || records ? null : ja.agreement.recordsRequired
			});
		}
		await recordAgreement(drizzle(env.DB), user.id, AGREEMENT_VERSION, Date.now());
		redirect(303, safeNext(String(form.get('next') ?? ''), event.url.origin));
	}
};
