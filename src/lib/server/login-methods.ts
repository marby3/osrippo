// アカウントに付いているログイン方法と、足せるか（Issue #269。設計書 docs/spec/269.md）。提供元の番号は読まない
import { and, eq } from 'drizzle-orm';
import { account } from '../db/schema';
import { PROVIDERS, type Provider } from '../domain/auth';
import type { Db } from './law';
import { logFailure } from './log';
import { notify, oneUser } from './notifications';

/** ログインしてから、足せるあいだ */
export const FRESH_FOR = 10 * 60_000;

/** 使っているログイン方法（ボタンの順） */
export async function loginMethods(db: Db, userId: string): Promise<Provider[]> {
	const rows = await db.select({ provider: account.providerId }).from(account).where(eq(account.userId, userId));
	return PROVIDERS.filter((p) => rows.some((r) => r.provider === p));
}

/** その人に、その提供元がもう付いているか */
export async function hasLoginMethod(db: Db, userId: string, provider: string): Promise<boolean> {
	return (await db.select({ id: account.id }).from(account).where(and(eq(account.userId, userId), eq(account.providerId, provider))).limit(1)).length > 0;
}

/** ログイン方法が増えたことを知らせる。登録のときの1つ目では知らせない。対象は提供元の番号（1から） */
export async function notifyLoginAdded(db: Db, userId: string, provider: string, now: number): Promise<void> {
	// 知らせられなくても、足すことと登録は失敗させない
	try {
		if ((await loginMethods(db, userId)).length > 1) await notify(db, oneUser(userId), 'account_login_added', PROVIDERS.indexOf(provider as Provider) + 1, now, now);
	} catch (e) {
		logFailure('ログイン方法が増えたことを知らせられませんでした', e);
	}
}
