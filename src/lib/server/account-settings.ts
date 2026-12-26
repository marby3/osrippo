// 名前とログイン方法の設定。「わたしの記録」（/watashi）と「はじめの設定」（/hajimete。Issue #349）で、同じ確かめと同じ文を使う
import { fail, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '../copy/ja';
import { user as users } from '../db/schema';
import { openProviders, parseProvider } from '../domain/auth';
import { checkName } from '../domain/names';
import { nowOf, writeGuard } from './client';
import type { BatchDb, Db } from './law';
import { FRESH_FOR, loginMethods } from './login-methods';
import { changeName, dropName } from './names';
import { requireUser } from './require-user';
import { addProvider } from './sign-in';

/** ログインしてから10分以内か（ログイン方法を足せるか。docs/spec/269.md の3）。セッションの時刻は本当の時計なので、画面のテストの時計は使わない */
async function freshLogin({ locals, request }: Pick<RequestEvent, 'locals' | 'request'>): Promise<boolean> {
	const found = await locals.auth().api.getSession({ headers: request.headers });
	return found !== null && Date.now() - found.session.createdAt.getTime() < FRESH_FOR;
}

/** ログイン方法の欄に出すもの（Issue #269）。提供元から戻った結果は、決まった語にする。「足しました」は、本当に付いているときだけ */
export async function loginStateOf(event: RequestEvent, db: Db, userId: string) {
	const [using, fresh] = await Promise.all([loginMethods(db, userId), freshLogin(event)]);
	const query = event.url.searchParams;
	const reason = query.get('error');
	return {
		using,
		addable: openProviders(env).filter((p) => !using.includes(p)),
		fresh,
		added: reason === null ? parseProvider(query.get('tashita'), using) : null,
		failed: reason === null ? null : reason === 'account_already_linked_to_different_user' ? ('used' as const) : ('other' as const)
	};
}

/** ログイン方法を足す（Issue #269）。提供元の画面へ送る。back は、足したあとと、やめたときに戻る画面 */
export async function addLogin(event: RequestEvent, back: string) {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	const refused = (status: number, tasuError: string) => fail(status, { tasuError });
	const provider = parseProvider(String((await event.request.formData()).get('provider') ?? ''), openProviders(env));
	const guard = await writeGuard(event, db, user, nowOf(event), 'settle');
	if (!guard.ok) return refused(guard.failure.status, guard.failure.data.message);
	if (!provider || (await loginMethods(db, user.id)).includes(provider)) return refused(400, ja.watashi.login.failed.other);
	if (!(await freshLogin(event))) return refused(403, ja.watashi.login.stale);
	return addProvider(event, provider, back);
}

/** 名前を付ける・変える（Issue #290）。止められている人は writeGuard が断る。参加の書き込みではないので、議員もできる */
export async function setName(event: RequestEvent) {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	const now = nowOf(event);
	const raw = String((await event.request.formData()).get('name') ?? '');
	// 長すぎる値は、画面に返さない
	const refused = (status: number, nameError: string) => fail(status, { nameError, nameValue: raw.slice(0, 100) });
	const guard = await writeGuard(event, db, user, now, 'settle');
	if (!guard.ok) return refused(guard.failure.status, guard.failure.data.message);
	const checked = checkName(raw);
	if (!checked.ok) return refused(400, ja.names.errors[checked.error]);
	const result = await changeName(db as unknown as BatchDb, user.id, checked.value, now);
	if (!result.ok) return refused(result.reason === 'taken' ? 409 : 400, result.reason === 'wait' ? ja.names.mine.wait(result.nextAt) : ja.names.errors[result.reason]);
	// 同じ要求で描き直すページ（JS がないとき）に、新しい名前を出す
	user.name = checked.value;
	return { nameDone: true };
}

/** 番号の名前に戻す（Issue #290）。個人の情報を消したいことがあるので、いつでも、止められていてもできる */
export async function resetName(event: RequestEvent) {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	const now = nowOf(event);
	const confirmed = (await event.request.formData()).get('confirm') === '1';
	const guard = await writeGuard(event, db, user, now, 'settle', true);
	if (!guard.ok) return fail(guard.failure.status, { dropError: guard.failure.data.message });
	if (!confirmed) return fail(400, { dropError: ja.names.mine.drop.unconfirmed });
	if (!(await dropName(db as unknown as BatchDb, user.id, now))) return fail(409, { dropError: ja.names.mine.drop.already });
	const [row] = await db.select({ name: users.name }).from(users).where(eq(users.id, user.id));
	if (row) user.name = row.name;
	return { dropDone: true };
}
