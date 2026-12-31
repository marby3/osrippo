// 課題と「わかる」の DB（設計書 docs/spec/25.md）
import { and, count, countDistinct, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { actions, bans, issueSupports, issues, topics } from '../db/schema';
import { PAGE_SIZE, type IssueInput, type ListQuery } from '../domain/issues';
import {
	banUntil,
	checkPost,
	checkSupport,
	COUNTS_AS_VIOLATION,
	DAY,
	LIMITS,
	type Refusal
} from '../domain/limits';
import { LISTED } from '../domain/reports';
import type { Db } from './law';
import { indexTexts, issueMatchSql } from './search';
import { articlesTouchedBy, issueTexts, saveLawRefs } from './law-refs';
import { OFFICE_ID } from '../domain/office';
import { issueSearchSources, type Word } from '../domain/search';
import { billCounts, hasBills } from './issue-bills';
import { bridgeParts } from './bridge';
import { roundRatio } from '../domain/bridge';
import type { Session } from '../domain/session';

/** 押す操作として合わせて数える actions の種類 */
export const PRESS_KINDS = ['support_add', 'support_remove', 'reaction_add', 'reaction_remove'] as const;

/** 書き込む人。ipHash はハッシュにした IP（生の IP は受け取らない） */
export type Actor = { userId: string; registeredAt: number; ipHash: string };

/** 最近「わかる」が増えている順で数える長さ */
const RISING_WINDOW = 7 * DAY;

/** 事務局の行が書いた課題か（Issue #399） */
const writtenByOffice = sql<boolean>`${issues.userId} = ${OFFICE_ID}`.mapWith(Boolean);

/** 今回のお題：id が最大の行 */
export async function currentTopic(db: Db) {
	const [row] = await db.select().from(topics).orderBy(desc(topics.id)).limit(1);
	return row ?? null;
}

/** words は「課題を探す」の言葉（空なら探さない。設計書 docs/spec/38.md 決めたこと5） */
/**
 * 課題の一覧。previous は直近に締め切った会期で、立場を超えた支持順（sort が bridge）のときだけ使う（Issue #126）。
 * bridgeFallback は、立場を超えた支持順でグループの人数が足りず「わかる」の多い順にしたか（ほかの並びでは false）
 */
export async function listIssues(db: Db, q: ListQuery, topicId: number | null, now: number, words: Word[] = [], previous: Session | null = null, size = PAGE_SIZE, withRatio = false) {
	const supports = sql<number>`count(${issueSupports.userId})`;
	const recent = sql<number>`count(case when ${issueSupports.createdAt} > ${now - RISING_WINDOW} then 1 end)`;
	const bySupports = [desc(supports), desc(issues.id)];
	// 立場を超えた支持順の部品。ほかの並びのときはグループを作らない（設計書 6）。議員ダッシュボードは割合のためにどの並びでも作る（docs/spec/149.md）
	const bridge = (q.sort === 'bridge' || withRatio) && previous !== null ? bridgeParts(db, previous, supports) : null;
	const order =
		bridge && q.sort === 'bridge'
		? bridge.order
		: {
				bridge: bySupports,
				support: bySupports,
				new: [desc(issues.id)],
				rising: [desc(recent), desc(supports), desc(issues.id)]
			}[q.sort];
	let query = (bridge ? db.with(bridge.groups) : db)
		.select({
			id: issues.id,
			title: issues.title,
			topicName: topics.name,
			// 運営が用意した課題か（Issue #399）
			office: writtenByOffice,
			supports,
			// 「わかる」と同じ JOIN に足すと行が掛け算で増えるので、相関サブクエリで数える（設計書 docs/spec/34.md 決めたこと8）
			// 非表示の解決策は数えない（設計書 docs/spec/36.md 決めたこと4）
			solutions: sql<number>`(SELECT count(*) FROM solutions WHERE solutions.issue_id = ${issues.id} AND solutions.status IN ('visible', 'restored'))`,
			// 人数が足りなかったか（行には残さない）
			fallback: bridge ? bridge.fallback : sql<number>`0`,
			ratio: withRatio && bridge ? bridge.ratio : sql<number | null>`NULL`
		})
		.from(issues)
		.leftJoin(issueSupports, eq(issueSupports.issueId, issues.id))
		.leftJoin(topics, eq(topics.id, issues.topicId))
		.$dynamic();
	// グループは人ごとに1行なので、「わかる」の行は増えない
	if (bridge) query = query.leftJoin(bridge.groups, bridge.join);
	const rows = await query
		.where(
			and(
				// 非表示の課題は出さない（設計書 docs/spec/28.md 決めたこと4）
				inArray(issues.status, ['visible', 'restored']),
				// 今回のお題がまだないときは、絞り込むと0件
				q.topic === 'current' ? eq(issues.topicId, topicId ?? -1) : undefined,
				q.solutions
					? sql`EXISTS (SELECT 1 FROM solutions WHERE solutions.issue_id = ${issues.id} AND solutions.status IN ('visible', 'restored'))`
					: undefined,
				// 法案あり（Issue #125）。相関させず1回だけ評価する
				q.bills ? hasBills(sql`${issues}.id`) : undefined,
				words.length ? sql`${issues.id} IN (${issueMatchSql(words)})` : undefined
			)
		)
		.groupBy(issues.id)
		.orderBy(...order)
		.limit(size + 1)
		.offset((q.page - 1) * size);
	const page = rows.slice(0, size);
	// この課題から生まれた法案の数は、ページに出る課題の分だけ別に数える（Issue #125）
	const counts = await billCounts(db, page.map((r) => r.id));
	return {
		// 割合は議員ダッシュボードだけに返す（ほかの呼び方では列ごと落とす。#126 の基準5）
		rows: page.map(({ fallback: _, ratio, ...r }) => ({ ...r, bills: counts.get(r.id) ?? 0, ...(withRatio ? { ratio: roundRatio(ratio) } : {}) })),
		hasNext: rows.length > size,
		// 立場を超えた支持順を選んでいて、人数が足りなかった（行がないときは出さない）
		bridgeFallback: bridge !== null && q.sort === 'bridge' && Boolean(rows[0]?.fallback)
	};
}

export async function getIssue(db: Db, id: number, userId: string | null) {
	const [issue] = await db
		.select({
			id: issues.id,
			title: issues.title,
			affected: issues.affected,
			example: issues.example,
			topicName: topics.name,
			office: writtenByOffice,
			userId: issues.userId,
			status: issues.status,
			statusReason: issues.statusReason,
			mergedInto: issues.mergedInto
		})
		.from(issues)
		.leftJoin(topics, eq(topics.id, issues.topicId))
		.where(eq(issues.id, id));
	if (!issue) return null;
	return { ...issue, supports: await supportCount(db, id), supported: userId ? await isSupported(db, id, userId) : false };
}

/** 書いた人と状態だけ（操作の前の確かめ） */
export async function issueMeta(db: Db, id: number) {
	const [row] = await db.select({ userId: issues.userId, status: issues.status }).from(issues).where(eq(issues.id, id));
	return row ?? null;
}

async function supportCount(db: Db, issueId: number) {
	const [row] = await db.select({ n: count() }).from(issueSupports).where(eq(issueSupports.issueId, issueId));
	return row.n;
}

async function isSupported(db: Db, issueId: number, userId: string) {
	const [row] = await db
		.select({ n: count() })
		.from(issueSupports)
		.where(and(eq(issueSupports.issueId, issueId), eq(issueSupports.userId, userId)));
	return row.n > 0;
}

/** 締め出しの期限。締め出されていなければ null */
export async function activeBan(db: Db, userId: string, now: number): Promise<number | null> {
	const [row] = await db
		.select({ until: bans.until })
		.from(bans)
		.where(and(eq(bans.userId, userId), gt(bans.until, now)));
	return row?.until ?? null;
}

/** 断ったことを記録する。違反に数えるものは、24時間に3回でアカウントを締め出す */
export async function refuse(db: Db, actor: Actor, refusal: Refusal, now: number) {
	if (COUNTS_AS_VIOLATION[refusal.kind]) {
		await db.insert(actions).values({ kind: 'violation', userId: actor.userId, ipHash: actor.ipHash, createdAt: now });
		const [row] = await db
			.select({ n: count() })
			.from(actions)
			.where(and(eq(actions.userId, actor.userId), eq(actions.kind, 'violation'), gt(actions.createdAt, now - DAY)));
		const until = banUntil(row.n, now);
		if (until !== null) {
			await db
				.insert(bans)
				.values({ userId: actor.userId, until, createdAt: now })
				.onConflictDoUpdate({ target: bans.userId, set: { until, createdAt: now } });
		}
	}
	return { ok: false as const, refusal };
}

/** 課題を書く。asOffice は「事務局として出す」（Issue #403）。運営かどうかは、呼ぶ側で確かめる */
export async function createIssue(db: Db, actor: Actor, value: IssueInput, now: number, asOffice = false) {
	// 事務局の課題は、個人の投稿の上限にも、今月の参加者にも数えない（actions に行を足さない）
	if (asOffice) return insertIssue(db, { userId: OFFICE_ID, officeBy: actor.userId }, value, now);
	const since = now - DAY;
	const accountPosts = await db
		.select({ at: actions.createdAt })
		.from(actions)
		.where(and(eq(actions.userId, actor.userId), eq(actions.kind, 'issue_post'), gt(actions.createdAt, since)));
	const [ip] = await db
		.select({ n: count() })
		.from(actions)
		.where(and(eq(actions.ipHash, actor.ipHash), eq(actions.kind, 'issue_post'), gt(actions.createdAt, since)));
	const refusal = checkPost(
		{ accountPostTimes: accountPosts.map((r) => r.at), ipPosts: ip.n, registeredAt: actor.registeredAt },
		now
	);
	if (refusal) return refuse(db, actor, refusal, now);

	return insertIssue(db, { userId: actor.userId }, value, now, (id) =>
		db.insert(actions).values({ kind: 'issue_post', userId: actor.userId, ipHash: actor.ipHash, targetId: id, createdAt: now })
	);
}

/** 課題の行と、検索と条のリンク元の行を入れる。record は、課題の行のすぐあとに書く参加の記録 */
async function insertIssue(db: Db, author: { userId: string; officeBy?: string }, value: IssueInput, now: number, record?: (id: number) => PromiseLike<unknown>) {
	// 本文が触れている条（条のリンク元。Issue #166）。引くのは書く前、入れるのは書いたあと
	const touched = await articlesTouchedBy(db, issueTexts(value));
	const [row] = await db
		.insert(issues)
		.values({ ...value, ...author, createdAt: now })
		.returning({ id: issues.id });
	await record?.(row.id);
	// 全文検索の行（題名・困っている人・具体例を別の行に。設計書 docs/spec/38.md「行の作り方」）
	await indexTexts(db, 'issue', row.id, issueSearchSources(value));
	await saveLawRefs(db, 'issue', row.id, touched);
	return { ok: true as const, id: row.id };
}

/** 「わかる」を付ける・外す。いまと同じ状態への操作は何もせず、数えない。確かめたあとに課題が非表示か統合済みになっていたら、付けずに closed */
export async function setSupport(db: Db, actor: Actor, issueId: number, op: 'add' | 'remove', now: number) {
	const supported = await isSupported(db, issueId, actor.userId);
	if ((op === 'add') === supported) {
		return { ok: true as const, supported, count: await supportCount(db, issueId) };
	}

	// 課題の「わかる」と解決策の「わかる」「考えが変わった」は合わせて数える（設計書 docs/spec/34.md 決めたこと5）
	const supportKinds = inArray(actions.kind, PRESS_KINDS);
	const mine = eq(actions.userId, actor.userId);
	const [day] = await db
		.select({ n: count() })
		.from(actions)
		.where(and(mine, supportKinds, gt(actions.createdAt, now - DAY)));
	const [burst] = await db
		.select({ n: count() })
		.from(actions)
		.where(and(mine, supportKinds, gt(actions.createdAt, now - LIMITS.burstWindow)));
	// 同じ課題に付けた記録（取り消すと消える issue_supports ではなく、actions から数える）
	const addedHere = and(eq(actions.kind, 'support_add'), eq(actions.targetId, issueId), gt(actions.createdAt, now - DAY));
	const [others] = await db
		.select({ n: countDistinct(actions.userId) })
		.from(actions)
		.where(and(addedHere, eq(actions.ipHash, actor.ipHash), ne(actions.userId, actor.userId)));
	const [self] = await db.select({ n: count() }).from(actions).where(and(addedHere, mine));

	const refusal = checkSupport({
		op,
		accountDay: day.n,
		accountBurst: burst.n,
		otherAccountsOnIp: others.n,
		selfAddedRecently: self.n > 0
	});
	if (refusal) return refuse(db, actor, refusal, now);

	if (op === 'add') {
		const added = await db
			.insert(issueSupports)
			.select(sql`SELECT ${issueId}, ${actor.userId}, ${now} WHERE EXISTS (SELECT 1 FROM issues i WHERE i.id = ${issueId} AND i.status IN (${sql.join(LISTED.map((s) => sql`${s}`), sql`, `)}))`)
			.onConflictDoNothing()
			.returning({ issueId: issueSupports.issueId });
		if (!added.length) {
			// 同時の要求が先に付けていたら、付いている
			if (await isSupported(db, issueId, actor.userId)) return { ok: true as const, supported: true, count: await supportCount(db, issueId) };
			return { ok: false as const, reason: 'closed' as const };
		}
	} else {
		await db
			.delete(issueSupports)
			.where(and(eq(issueSupports.issueId, issueId), eq(issueSupports.userId, actor.userId)));
	}
	await db.insert(actions).values({
		kind: op === 'add' ? 'support_add' : 'support_remove',
		userId: actor.userId,
		ipHash: actor.ipHash,
		targetId: issueId,
		createdAt: now
	});
	return { ok: true as const, supported: op === 'add', count: await supportCount(db, issueId) };
}
