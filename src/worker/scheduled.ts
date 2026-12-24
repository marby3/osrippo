// Cron の入口（設計書 docs/spec/71.md 決めたこと3・4）。Vite を通らず wrangler が束ねるので、
// ここから読むものは cloudflare:workers、import.meta.env、#lib に頼らない
import { drizzle } from 'drizzle-orm/d1';
import { sessionAt } from '../lib/domain/session';
import { sendCronFailure } from '../lib/server/contact';
import type { BatchDb } from '../lib/server/law';
import { failureOf, logFailure } from '../lib/server/log';
import { purgeOldNames } from '../lib/server/names';
import { runSessionEnd } from '../lib/server/results';

export async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
	const now = controller.scheduledTime;
	// 90日たった前の名前を消す（docs/spec/290.md の J）。失敗しても会期の終わりの処理は続け、次の日にまた消す
	try {
		await purgeOldNames(drizzle(env.DB), now);
	} catch (e) {
		logFailure('前の名前を消せませんでした', e);
	}
	try {
		await runSessionEnd(drizzle(env.DB) as unknown as BatchDb, now);
	} catch (e) {
		logFailure('会期の終わりの処理に失敗しました', e);
		const failure = failureOf(e);
		// この処理が終わらせるのは、いまの1つ前の会期
		await sendCronFailure(env.CONTACT_EMAIL, env.CONTACT_TO, now, sessionAt(sessionAt(now, null).startsAt - 1, null).key, failure);
		// Cron の記録にも失敗として残す。元の失敗には値が入りうるので、種類だけの失敗に替える
		throw new Error(`会期の終わりの処理に失敗しました：${failure}`);
	}
}
