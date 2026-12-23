// 法律のあらましと疑問を、DB のいまの版と突き合わせる（Issue #256）。文は長いので、サーバーだけで読み、その法律のページにだけ渡す
import { and, asc, eq, gte } from 'drizzle-orm';
import { LAW_GUIDES } from '../copy/laws';
import { guideProblems, guideView, type GuideChanges, type LawGuide } from '../domain/law/guide';
import { lawRevisions, provisions, provisionVersions } from '../db/schema';
import { lawPage, type Db } from './law';

type Page = NonNullable<Awaited<ReturnType<typeof lawPage>>>;

/**
 * 書いた版よりあとの版で変わった条。まだいまの版になっていない版で書いた文なら null。
 * 書いた版が DB にないとき（取り込みの起点より前など）は、施行日で比べる。
 * ふだんは、書いた版がいまの版なので、1つ目の問い合わせだけで終わる
 */
async function changesSince(db: Db, lawId: string, guide: LawGuide): Promise<GuideChanges | null> {
	const revisions = await db
		.select({ id: lawRevisions.id, seq: lawRevisions.seq, date: lawRevisions.enforcementDate })
		.from(lawRevisions)
		.where(and(eq(lawRevisions.lawId, lawId), eq(lawRevisions.branch, 'real'), eq(lawRevisions.status, 'enforced'), gte(lawRevisions.enforcementDate, guide.checkedOn)))
		.orderBy(asc(lawRevisions.seq));
	if (!revisions.length) return null;
	const written = revisions.find((r) => r.id === guide.revision);
	const later = revisions.filter((r) => (written ? r.seq > written.seq : r.date > guide.checkedOn));
	const changes: GuideChanges = { changed: new Map(), removed: [] };
	if (!later.length) return changes;

	/** later のどれかの版で始まった（終わった）条の行 */
	const rows = (at: typeof provisionVersions.fromRevisionId | typeof provisionVersions.toRevisionId) =>
		db
			.select({ id: provisionVersions.provisionId, num: provisionVersions.num, from: provisionVersions.fromRevisionId, to: provisionVersions.toRevisionId })
			.from(provisionVersions)
			.innerJoin(provisions, eq(provisions.id, provisionVersions.provisionId))
			.innerJoin(lawRevisions, eq(lawRevisions.id, at))
			.where(and(eq(provisions.lawId, lawId), eq(provisions.kind, 'article'), gte(lawRevisions.seq, later[0].seq)));
	const [started, ended] = await Promise.all([rows(provisionVersions.fromRevisionId), rows(provisionVersions.toRevisionId)]);
	const dates = new Map(later.map((r) => [r.id, r.date]));
	for (const v of started) {
		const date = dates.get(v.from);
		if (date && date > (changes.changed.get(v.num) ?? '')) changes.changed.set(v.num, date);
	}
	// 次の版に続きがない条が、なくなった条。同じ番号に別の条が入ったときは、変わった条として数えてある
	const continued = new Set(started.map((v) => `${v.id} ${v.from}`));
	for (const v of ended) {
		const date = v.to === null ? undefined : dates.get(v.to);
		if (date && !continued.has(`${v.id} ${v.to}`) && !changes.changed.has(v.num)) changes.removed.push({ num: v.num, date });
	}
	return changes;
}

/** 法令のページに出すもの。文のない法律は null */
export const guideOf = async (db: Db, page: Page, guide: LawGuide | undefined = LAW_GUIDES[page.law.id]) => (guide ? guideView(guide, page, await changesSince(db, page.law.id, guide)) : null);

/** 現実の法律のページに、あらましと疑問が出ているか（IF世界のページの案内に使う） */
export async function hasGuide(db: Db, lawId: string): Promise<boolean> {
	const guide = LAW_GUIDES[lawId];
	return Boolean(guide && (await changesSince(db, lawId, guide)));
}

/** 現実の改正で直しが要るようになった文（同期の入口が知らせる）。同期を失敗にしないよう、投げない */
export async function guideWarnings(db: Db, guides: Record<string, LawGuide> = LAW_GUIDES): Promise<string[]> {
	const out: string[] = [];
	for (const [id, guide] of Object.entries(guides)) {
		try {
			const page = await lawPage(db, id);
			if (page) out.push(...guideProblems(guide, page, await changesSince(db, id, guide)).map((p) => `${page.law.title}のあらまし：${p}`));
		} catch (e) {
			out.push(`${id} のあらまし：確かめられませんでした（${e instanceof Error ? e.message : String(e)}）`);
		}
	}
	return out;
}
