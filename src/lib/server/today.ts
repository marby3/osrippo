// 今日の条文（Issue #128）。委員会の対象法令の短い条から、日本時間の日付で1日1本を選ぶ
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { committeeLaws, laws, lawRevisions, provisions, provisionVersions } from '../db/schema';
import { articleLabel, BASELINE_DATE, compareNum, fullYears } from '../domain/law';
import { lastAmendedDates, type Db } from './law';

/** 候補にする本文の長さの上限（カードに収まる長さ） */
const MAX_LENGTH = 120;

export type TodayArticle = { lawId: string; lawTitle: string; num: string; label: string; text: string; lastAmended: string | null; enacted: string | null };

/** 委員会の対象法令と、その「いまの版」（law.ts の currentRevision）・制定の日（同 enactmentRevision）。法令の番号の順 */
async function currentLaws(db: Db) {
	const rows = await db
		.selectDistinct({ id: laws.id, title: laws.title, revisionId: lawRevisions.id, seq: lawRevisions.seq, status: lawRevisions.status, date: lawRevisions.enforcementDate })
		.from(committeeLaws)
		.innerJoin(laws, eq(laws.id, committeeLaws.lawId))
		.innerJoin(lawRevisions, and(eq(lawRevisions.lawId, laws.id), eq(lawRevisions.branch, 'real')))
		.orderBy(asc(laws.id), asc(lawRevisions.seq));
	const out = new Map<string, { id: string; title: string; revisionId: string | null; enactedOn: string | null }>();
	for (const r of rows) {
		const law = out.get(r.id) ?? { id: r.id, title: r.title, revisionId: null, enactedOn: null };
		if (r.seq === 0 && r.date > BASELINE_DATE) law.enactedOn = r.date;
		// seq の小さい順に読むので、施行済みの最後の版が残る
		if (r.status === 'enforced') law.revisionId = r.revisionId;
		out.set(r.id, law);
	}
	return [...out.values()].flatMap((l) => (l.revisionId === null ? [] : [{ ...l, revisionId: l.revisionId }]));
}

/**
 * 版で有効な条・項・号の行（law.ts の provisionsAt）を、いくつもの版の分まとめて読む。
 * 上限より長い本文は運ばず、null にする（SQLite の length は JS の length 以下なので、残した分は JS でもう一度確かめる）
 */
async function shortProvisions(db: Db, revisionIds: string[]) {
	const current = alias(lawRevisions, 'current_revision');
	const from = alias(lawRevisions, 'from_revision');
	const to = alias(lawRevisions, 'to_revision');
	return db
		.select({
			id: provisions.id,
			lawId: provisions.lawId,
			kind: provisions.kind,
			parentId: provisions.parentId,
			num: provisionVersions.num,
			text: sql<string | null>`CASE WHEN length(${provisionVersions.text}) <= ${MAX_LENGTH} THEN ${provisionVersions.text} END`,
			empty: sql<number>`${provisionVersions.text} IS NULL`
		})
		.from(current)
		.innerJoin(provisions, eq(provisions.lawId, current.lawId))
		.innerJoin(provisionVersions, eq(provisionVersions.provisionId, provisions.id))
		.innerJoin(from, eq(from.id, provisionVersions.fromRevisionId))
		.leftJoin(to, eq(to.id, provisionVersions.toRevisionId))
		.where(and(inArray(current.id, revisionIds), eq(from.branch, current.branch), lte(from.seq, current.seq), or(isNull(to.id), gt(to.seq, current.seq))));
}

/**
 * 候補：いまの版で、項が1つで号がなく、本文が120字以内で、最後の改正（か制定）から1年以上たった条。「削除」は入れない。
 * 並びは法令の番号の順、その中は条の順。改正の日は法令のページ（lawPage）と同じ求め方。
 * 法令の本数で往復が増えないように、全部の法令の分をまとめて読む（Issue #393）
 */
export async function todayCandidates(db: Db, today: string): Promise<TodayArticle[]> {
	const list = await currentLaws(db);
	if (!list.length) return [];
	const [rows, amended] = await Promise.all([
		shortProvisions(db, list.map((l) => l.revisionId)),
		lastAmendedDates(db, ...list.map((l) => l.id))
	]);
	const articles = Map.groupBy(rows.filter((r) => r.kind === 'article'), (r) => r.lawId);
	const children = Map.groupBy(rows, (r) => r.parentId);
	const out: TodayArticle[] = [];
	for (const law of list) {
		for (const a of (articles.get(law.id) ?? []).sort((x, y) => compareNum(x.num, y.num))) {
			const paragraphs = children.get(a.id) ?? [];
			const [p] = paragraphs;
			if (paragraphs.length !== 1 || children.has(p.id)) continue;
			const text = p.empty ? '' : p.text;
			if (text === null || text.length > MAX_LENGTH || text === '削除') continue;
			const lastAmended = amended.get(a.id) ?? null;
			const enacted = lastAmended ? null : law.enactedOn;
			const changed = lastAmended ?? enacted;
			if (changed && fullYears(changed, today) < 1) continue;
			out.push({ lawId: law.id, lawTitle: law.title, num: a.num, label: articleLabel(a.num), text, lastAmended, enacted });
		}
	}
	return out;
}

/** 1970-01-01 から数えた日の番号（today は YYYY-MM-DD） */
const dayNumber = (today: string) => Math.floor(Date.parse(`${today}T00:00:00Z`) / 86_400_000);

/** その日の条。日が1つ進むと候補の並びで次の条になる。候補がなければ null */
export async function todayArticle(db: Db, today: string): Promise<TodayArticle | null> {
	const list = await todayCandidates(db, today);
	return list.length ? list[dayNumber(today) % list.length] : null;
}

let cached: { today: string; article: TodayArticle } | null = null;

/**
 * ホームから呼ぶ。同じ日は Workers の中で覚えておき、条を読み直さない（決めることC）。
 * 候補がなかった日は覚えない（取り込みの前に読んだ isolate が、その日ずっと出さないままにならないように）
 */
export async function cachedTodayArticle(db: Db, today: string): Promise<TodayArticle | null> {
	if (cached?.today === today) return cached.article;
	const article = await todayArticle(db, today);
	cached = article ? { today, article } : null;
	return article;
}
