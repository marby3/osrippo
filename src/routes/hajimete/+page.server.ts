// はじめの設定（Issue #349、設計書 docs/spec/349.md）。登録した直後に1回だけ通る。設定の中身は「わたしの記録」と同じ
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { safeNext } from '#lib/domain/auth.ts';
import { addLogin, loginStateOf, resetName, setName } from '#lib/server/account-settings.ts';
import { nowOf } from '#lib/server/client.ts';
import { nameStateOf } from '#lib/server/names.ts';
import { requireUser } from '#lib/server/require-user.ts';
import { afterHajimete, hajimetePath } from '#lib/server/sign-in.ts';
import { activeSuspension } from '#lib/server/suspensions.ts';
import type { Actions, PageServerLoad } from './$types';

const nextOf = (url: URL) => afterHajimete(safeNext(url.searchParams.get('next'), url.origin));

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	const now = nowOf(event);
	const [nameState, login, suspension] = await Promise.all([nameStateOf(db, user.id, now), loginStateOf(event, db, user.id), activeSuspension(db, user.id, now)]);
	const next = nextOf(event.url);
	return {
		name: user.name,
		nameState,
		login,
		suspended: suspension !== null,
		/** 「次へ」の行き先。見ていたページがなければ、わたしの記録 */
		next: next === '/' ? '/watashi' : next,
		/** 送ったあとも、行き先を失わないように付ける */
		query: next === '/' ? '' : `&next=${encodeURIComponent(next)}`
	};
};

export const actions: Actions = {
	tasu: (event) => addLogin(event, hajimetePath(nextOf(event.url))),
	name: setName,
	dropName: resetName
};
