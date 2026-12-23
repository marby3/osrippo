// 発言の役のタグ（Issue #169。#198 の決定2）。委員長と理事は /iinkai で名前を公開しているので、投稿にもタグを付ける。
// 書いた時点の会期（posts.session_key）の、chair_terms で決める。委員長と理事は全体で1組なので、どの委員会の法案でも同じ（docs/spec/251.md）。書いたあとで解任されても、書いたときの役のまま
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { chairTerms, committees, posts } from '../db/schema';
import type { ChairTag } from '../domain/post-tags';
import { dividedCommittees, WHOLE_COMMITTEE } from './committees';
import type { Db } from './law';

/** 投稿の番号 → 書いた人が書いた時点で委員長か理事なら、その役。どちらでもない投稿は入らない */
export async function chairTagsOf(db: Db, postIds: readonly number[]): Promise<Map<number, ChairTag>> {
	if (postIds.length === 0) return new Map();
	const rows = await db
		.select({ id: posts.id, role: chairTerms.role, committee: committees.name, sessionKey: chairTerms.sessionKey })
		.from(posts)
		.innerJoin(
			chairTerms,
			and(
				eq(chairTerms.committeeId, WHOLE_COMMITTEE),
				eq(chairTerms.sessionKey, posts.sessionKey),
				eq(chairTerms.userId, posts.userId),
				or(isNull(chairTerms.recalledAt), gt(chairTerms.recalledAt, posts.createdAt))
			)
		)
		.innerJoin(committees, eq(committees.id, chairTerms.committeeId))
		// 番号が多くても束ねる値の数の上限に当たらないように、JSON の1つの値で渡す
		.where(sql`${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(postIds)}))`);
	// 委員会が2つ以上あるときは、委員会の名前を付けない
	const divided = rows.length > 0 && (await dividedCommittees(db)).length > 0;
	return new Map(rows.map((r) => [r.id, { kind: 'chair' as const, role: r.role, committee: divided ? null : r.committee, sessionKey: r.sessionKey }]));
}
