// わたしの記録（Issue #171。SpRecord・PcRecord）。本人だけが読む。得票・順位・票・立場・賛否の傾向は渡さない
import { fail, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { candidacySteps, electionOf } from '#lib/domain/chairs.ts';
import { ja } from '#lib/copy/ja.ts';
import { openProviders, parseProvider } from '#lib/domain/auth.ts';
import { user as users } from '#lib/db/schema.ts';
import { checkName } from '#lib/domain/names.ts';
import { electionSkipped } from '#lib/domain/launch-chair.ts';
import { sessionAt } from '#lib/domain/session.ts';
import { dividedCommittees, WHOLE_COMMITTEE } from '#lib/server/committees.ts';
import { candidacyChecks, committeeNameOf, settleElection, settleLaunchElection } from '#lib/server/chairs.ts';
import { nowOf, sessionsAt, writeGuard } from '#lib/server/client.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { FRESH_FOR, loginMethods } from '#lib/server/login-methods.ts';
import { changeName, dropName, nameStateOf } from '#lib/server/names.ts';
import { unreadCount } from '#lib/server/notification-page.ts';
import { requireUser } from '#lib/server/require-user.ts';
import { addProvider } from '#lib/server/sign-in.ts';
import { settleOnRead } from '#lib/server/results.ts';
import { adoptedAmendments, chairRoleOf, draftedBills, isMember } from '#lib/server/watashi.ts';
import { activeSuspension } from '#lib/server/suspensions.ts';
import { secureRandom } from '#lib/server/random.ts';
import type { Actions, PageServerLoad } from './$types';
import { logFailure } from '#lib/server/log.ts';

/** ログインしてから10分以内か（ログイン方法を足せるか。docs/spec/269.md の3）。セッションの時刻は本当の時計なので、画面のテストの時計は使わない */
async function freshLogin({ locals, request }: Pick<RequestEvent, 'locals' | 'request'>): Promise<boolean> {
	const found = await locals.auth().api.getSession({ headers: request.headers });
	return found !== null && Date.now() - found.session.createdAt.getTime() < FRESH_FOR;
}

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const db = drizzle(env.DB);
	const now = nowOf(event);
	const { session, previous, minutes } = sessionsAt(now);
	// 前の会期の委員長選挙を確定する（委員会のページと同じ。確定の印があれば1回読むだけ）。失敗してもページは出し、次に読まれたときか次の Cron でやり直す
	try {
		await settleElection(db as unknown as BatchDb, WHOLE_COMMITTEE, previous, now, secureRandom, minutes);
	} catch (e) {
		logFailure('委員長選挙を確定できませんでした', e);
	}
	// 1月の選挙（docs/spec/278.md）。前の会期の確定が失敗しても走らせる
	try {
		await settleLaunchElection(db as unknown as BatchDb, WHOLE_COMMITTEE, session, now, secureRandom);
	} catch (e) {
		logFailure('1月の委員長選挙を確定できませんでした', e);
	}
	// 自分の法案に、前の会期が終わって結果の行がない法案（集計中）があるときだけ、前の会期の結果を確定して読み直す
	const myBills = async () => {
		const first = await draftedBills(db, user.id, now, minutes);
		if (!first.rows.some((b) => b.stage === 'counting' && b.session === previous.key)) return first;
		await settleOnRead(db as unknown as BatchDb, previous, sessionAt(previous.startsAt - 1, minutes), now, minutes);
		return draftedBills(db, user.id, now, minutes);
	};
	const [suspension, unread, member, committee, role, bills, amendments, checks, nameState, using, fresh] = await Promise.all([
		activeSuspension(db, user.id, now),
		unreadCount(db, user.id, now, minutes),
		isMember(db, user.id, session),
		committeeNameOf(db, WHOLE_COMMITTEE),
		chairRoleOf(db, user.id, WHOLE_COMMITTEE, session, now),
		myBills(),
		adoptedAmendments(db, user.id),
		candidacyChecks(db, user.id, WHOLE_COMMITTEE, session, previous, now),
		nameStateOf(db, user.id, now),
		loginMethods(db, user.id),
		freshLogin(event)
	]);
	const query = event.url.searchParams;
	const reason = query.get('error');
	const divided = (await dividedCommittees(db)).length > 0;
	const election = electionOf(session, now);
	return {
		name: user.name,
		nameState,
		/** ログイン方法（Issue #269）。提供元から戻った結果は、決まった語にする。「足しました」は、本当に付いているときだけ */
		login: {
			using,
			addable: openProviders(env).filter((p) => !using.includes(p)),
			fresh,
			added: reason === null ? parseProvider(query.get('tashita'), using) : null,
			failed: reason === null ? null : reason === 'account_already_linked_to_different_user' ? ('used' as const) : ('other' as const)
		},
		registeredAt: user.createdAt.getTime(),
		unread,
		// 運営に止められていれば、理由、メモ、期限（Issue #231）
		suspension: suspension ? { reason: suspension.reason, note: suspension.note, until: suspension.until } : null,
		// その会期の役（解任されたものも）がある人も所属に数える
		committee: member || role !== null ? committee : null,
		// 委員会が2つ以上あるときも、所属は分けない（docs/spec/251.md）
		divided,
		role: role ? { ...role, sessionKey: session.key } : null,
		bills,
		amendments,
		candidacy: {
			session,
			next: sessionAt(session.endsAt, minutes),
			end: election.candidacyEnd,
			// 1月の委員長を決める選挙か（docs/spec/278.md）
			launch: election.launch,
			// 選挙をしない12月か
			skipped: electionSkipped(session),
			staff: checks.staff,
			steps: candidacySteps(checks, session, now, user.createdAt.getTime()),
			closed: now >= election.candidacyEnd
		}
	};
};

export const actions: Actions = {
	/** ログイン方法を足す（Issue #269）。提供元の画面へ送る */
	tasu: async (event) => {
		const user = requireUser(event);
		const db = drizzle(env.DB);
		const refused = (status: number, tasuError: string) => fail(status, { tasuError });
		const provider = parseProvider(String((await event.request.formData()).get('provider') ?? ''), openProviders(env));
		const guard = await writeGuard(event, db, user, nowOf(event), 'settle');
		if (!guard.ok) return refused(guard.failure.status, guard.failure.data.message);
		if (!provider || (await loginMethods(db, user.id)).includes(provider)) return refused(400, ja.watashi.login.failed.other);
		if (!(await freshLogin(event))) return refused(403, ja.watashi.login.stale);
		return addProvider(event, provider);
	},
	/** 名前を付ける・変える（Issue #290）。止められている人は writeGuard が断る。参加の書き込みではないので、議員もできる */
	name: async (event) => {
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
	},
	/** 番号の名前に戻す（Issue #290）。個人の情報を消したいことがあるので、いつでも、止められていてもできる */
	dropName: async (event) => {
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
};
