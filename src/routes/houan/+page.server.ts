// 法案の一覧（Issue #48）。下書きもだれでも見られる
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { billProgress, lapsedBefore, parseBillTab, pickCommittee, referralSession } from '#lib/domain/bills.ts';
import { sessionAt } from '#lib/domain/session.ts';
import { billStage } from '#lib/domain/votes.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { adjustmentsFor } from '#lib/server/if-world.ts';
import { resultsFor, reviewsFor, settleOnRead } from '#lib/server/results.ts';
import { PAGE_SIZE, parsePage } from '#lib/domain/issues.ts';
import { billTabCounts, listBills } from '#lib/server/bills.ts';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { dividedCommittees } from '#lib/server/committees.ts';
import { billSampleShown } from '#lib/server/samples.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { url } = event;
	const tab = parseBillTab(url.searchParams.get('tab'));
	const page = parsePage(url.searchParams.get('page'));
	if (tab === null || page === null) error(404);
	const db = drizzle(env.DB);
	const now = nowOf(event);
	// 委員会の絞り込みは、2つ以上あるときだけ受ける（1つのあいだは、知らない値と同じく見ない）
	const committees = await dividedCommittees(db);
	const committee = pickCommittee(url.searchParams.get('iinkai'), committees.map((c) => c.id));
	if (committee === undefined) error(404);
	const { session, previous, minutes } = sessionsAt(now);
	const before = lapsedBefore(previous);
	// 「終わった」のタブだけ結果を出す。1つ前の会期がまだなら、ここで確定する（docs/spec/71.md 決めたこと5）
	if (tab === 'owari') await settleOnRead(db as unknown as BatchDb, previous, sessionAt(previous.startsAt - 1, minutes), now, minutes);
	const { rows, hasNext } = await listBills(db, tab, page, before, PAGE_SIZE, committee);
	// 2ページ目以降で法案がなければ 404（課題の一覧と同じ）
	if (page > 1 && rows.length === 0) error(404);
	const ids = rows.map((r) => r.id);
	// 確認の行は結果の行より先に入るので、結果を読んでから確認の行を読む（結果だけが見えて可否が漏れないように。docs/spec/73.md 決めたこと3）
	const results = tab === 'owari' ? await resultsFor(db, ids) : [];
	const [adjustments, reviews] = tab === 'owari' ? await Promise.all([adjustmentsFor(db, ids), reviewsFor(db, ids)]) : [[], []];
	const keyOf = (proposedAt: number) => referralSession(proposedAt, minutes).key;
	const outcomeOf = (id: number, proposedAt: number) => results.find((r) => r.billId === id && r.sessionKey === keyOf(proposedAt))?.outcome ?? null;
	const reviewOf = (id: number, proposedAt: number) => reviews.find((r) => r.billId === id && r.sessionKey === keyOf(proposedAt))?.status ?? null;
	const adjustmentOf = (id: number, proposedAt: number) => adjustments.find((a) => a.billId === id && a.sessionKey === keyOf(proposedAt) && a.resolvedAt === null) ?? null;
	return {
		session,
		// サンプルへの入口は、委員会で絞り込んでいない1ページ目だけ（Issue #295）
		sample: page === 1 && committee === null && (await billSampleShown(db)),
		tab,
		page,
		committee,
		committees: committees.map(({ id, name }) => ({ id, name })),
		rows: rows.map(({ id, kind, title, supports, status, proposedAt, committeeId }) => {
			const progress = billProgress({ status, proposedAt }, now, minutes);
			const ended = progress === 'lapsed';
			return { id, kind, title, supports, committee: committees.find((c) => c.id === committeeId)?.name ?? null, stage: billStage(progress, ended ? outcomeOf(id, proposedAt as number) : null, ended ? adjustmentOf(id, proposedAt as number) : null, now, ended ? reviewOf(id, proposedAt as number) : null) };
		}),
		hasNext,
		counts: await billTabCounts(db, before, committee)
	};
};
