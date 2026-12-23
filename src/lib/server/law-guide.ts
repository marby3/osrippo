// 法律のあらましと疑問を、DB のいまの版と突き合わせる（Issue #256）。文は長いので、サーバーだけで読み、その法律のページにだけ渡す
import { and, eq, gt, max } from 'drizzle-orm';
import { LAW_GUIDES } from '../copy/laws';
import { guideProblems, guideView, type LawGuide } from '../domain/law/guide';
import { lawRevisions, provisions, provisionVersions } from '../db/schema';
import { currentRevision, lawPage, type Db } from './law';

type Page = NonNullable<Awaited<ReturnType<typeof lawPage>>>;

/**
 * 書いたあとに番号だけが動いた条も、変わった条に数える。ページの lastAmended は番号だけの変更を数えないので、
 * 繰り下げで同じ番号に別の条が入ったことに気づけない
 */
async function withMoves(db: Db, page: Page, guide: LawGuide): Promise<Page> {
	if (page.current.enforcementDate <= guide.checkedOn) return page;
	const rows = await db
		.select({ num: provisionVersions.num, date: max(lawRevisions.enforcementDate) })
		.from(provisionVersions)
		.innerJoin(provisions, eq(provisions.id, provisionVersions.provisionId))
		.innerJoin(lawRevisions, eq(lawRevisions.id, provisionVersions.fromRevisionId))
		.where(and(eq(provisions.lawId, page.law.id), eq(provisions.kind, 'article'), eq(provisionVersions.change, 'renumbered'), eq(lawRevisions.branch, 'real'), eq(lawRevisions.status, 'enforced'), gt(lawRevisions.enforcementDate, guide.checkedOn)))
		.groupBy(provisionVersions.num);
	const moved = new Map(rows.map((r) => [r.num, r.date]));
	const later = (a: string | null, b: string | null) => ((a ?? '') > (b ?? '') ? a : b);
	return { ...page, articles: page.articles.map((a) => ({ ...a, lastAmended: later(a.lastAmended, moved.get(a.num) ?? null) })) };
}

/** 法令のページに出すもの。文のない法律は null */
export const guideOf = async (db: Db, page: Page, guide: LawGuide | undefined = LAW_GUIDES[page.law.id]) => (guide ? guideView(guide, await withMoves(db, page, guide)) : null);

/** 現実の法律のページに、あらましと疑問が出ているか（IF世界のページの案内に使う） */
export async function hasGuide(db: Db, lawId: string): Promise<boolean> {
	const guide = LAW_GUIDES[lawId];
	const current = guide && (await currentRevision(db, lawId));
	return Boolean(current && current.enforcementDate >= guide.checkedOn);
}

/** 現実の改正で直しが要るようになった文（同期の入口が知らせる。同期は失敗にしない） */
export async function guideWarnings(db: Db, guides: Record<string, LawGuide> = LAW_GUIDES): Promise<string[]> {
	const out: string[] = [];
	for (const [id, guide] of Object.entries(guides)) {
		const page = await lawPage(db, id);
		if (page) out.push(...guideProblems(guide, await withMoves(db, page, guide)).map((p) => `${page.law.title}のあらまし：${p}`));
	}
	return out;
}
