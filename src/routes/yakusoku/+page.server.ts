// β版のお約束と同意（Issue #200。受入基準と決めたことは Issue #198 の「β版のお約束と同意」の節）。
// 読むだけならだれでも開ける。同意のボタンは、ログインしていて、いまの版に同意していない人にだけ出す
import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { AGREEMENT_VERSION, isCurrentAgreement } from '#lib/domain/agreement.ts';
import { safeNext } from '#lib/domain/auth.ts';
import { inviteRequired } from '#lib/domain/invites.ts';
import { agreedAt, recordAgreement } from '#lib/server/agreements.ts';
import { nowOf } from '#lib/server/client.ts';
import { requireUser } from '#lib/server/require-user.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { locals, url } = event;
	const user = locals.user;
	return {
		// 戻り先は、このサイトの中だけ（外への URL はホームにする）
		next: safeNext(url.searchParams.get('next'), url.origin),
		version: AGREEMENT_VERSION,
		/** 招待コードの文を出すか（一般公開より前だけ。Issue #235） */
		inviteRequired: inviteRequired(nowOf(event)),
		loggedIn: user !== null,
		agreedAt: user ? await agreedAt(drizzle(env.DB), user.id) : null
	};
};

export const actions: Actions = {
	default: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		// 読んだ版といまの版が違う（読んでいるあいだに版が上がった、または形の違う値）なら、記録しない
		if (!isCurrentAgreement(form.get('version'))) return fail(400, { message: ja.yakusoku.unknownVersion });
		await recordAgreement(drizzle(env.DB), user.id, AGREEMENT_VERSION, Date.now());
		redirect(303, safeNext(String(form.get('next') ?? ''), event.url.origin));
	}
};
