// 委員会（設計書 docs/spec/251.md「委員会を分ける」）。いまは、法律と法案の分類と表示だけを分ける。
// 発議の要件、定足数、割り当て、委員長と理事は、全体で1つのまま（本格的に分けるのは #172・#173）
import { asc, eq } from 'drizzle-orm';
import { committeeLaws, committees, laws } from '../db/schema';
import { repealedLawIds } from './if-world';
import type { Db } from './law';

/** 全体の今月の参加者、委員長と理事、選挙、解任を預かる委員会の番号。法案の分類には使わない */
export const WHOLE_COMMITTEE = 1;

export type OpenCommittee = { id: number; name: string; laws: { id: string; title: string }[] };

/**
 * 対象の法律がある委員会（番号の順）。行だけで法律がまだない委員会は、開いていないものとして出さない。
 * IF世界で廃止された法律も入る（法案の値の確かめで、廃止されたことを知らせるため）。画面に並べるときは dividedCommittees
 */
export async function openCommittees(db: Db): Promise<OpenCommittee[]> {
	const rows = await db
		.select({ id: committees.id, name: committees.name, lawId: laws.id, title: laws.title })
		.from(committeeLaws)
		.innerJoin(committees, eq(committees.id, committeeLaws.committeeId))
		.innerJoin(laws, eq(laws.id, committeeLaws.lawId))
		.orderBy(asc(committees.id), asc(laws.id));
	const open: OpenCommittee[] = [];
	for (const r of rows) {
		if (open.at(-1)?.id !== r.id) open.push({ id: r.id, name: r.name, laws: [] });
		open[open.length - 1].laws.push({ id: r.lawId, title: r.title });
	}
	return open;
}

/**
 * 画面に出す委員会。2つ以上開いているときだけで、1つのあいだは空（委員会を選ぶ欄、絞り込み、名前を画面に出さない）。
 * 法律は committeeLawList と同じく、IF世界で廃止されたものを除く。全部が廃止されても委員会は残す（前の法案の名前と、新しい法律を出す先に使う）
 */
export async function dividedCommittees(db: Db): Promise<OpenCommittee[]> {
	const open = await openCommittees(db);
	if (open.length < 2) return [];
	const repealed = await repealedLawIds(db);
	return open.map((c) => ({ ...c, laws: c.laws.filter((l) => !repealed.has(l.id)) }));
}
