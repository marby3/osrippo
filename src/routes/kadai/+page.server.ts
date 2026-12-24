// 課題の一覧（設計書 docs/spec/25.md 決めたこと4）
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { parseListQuery } from '#lib/domain/issues.ts';
import { parseQuery } from '#lib/domain/search.ts';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { currentTopic, listIssues } from '#lib/server/issues.ts';
import { issueSampleShown } from '#lib/server/samples.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { url } = event;
	const query = parseListQuery(url.searchParams);
	if (!query) error(404);
	const db = drizzle(env.DB);
	const topic = await currentTopic(db);
	// 「課題を探す」：言葉の形が違えば探さず、理由を出して一覧を空にする（設計書 docs/spec/38.md 決めたこと5）
	const search = parseQuery(query.q);
	const now = nowOf(event);
	// 立場を超えた支持順は直近に締め切った会期の票で分ける（Issue #126）
	const { session, previous } = sessionsAt(now);
	const { rows, hasNext, bridgeFallback } = search.ok
		? await listIssues(db, query, topic?.id ?? null, now, search.words, previous)
		: { rows: [], hasNext: false, bridgeFallback: false };
	// 2ページ目以降で課題がなければ 404
	if (query.page > 1 && rows.length === 0) error(404);
	// サンプルへの入口は、絞り込みも検索もしていない1ページ目だけ（Issue #295）
	const plain = query.page === 1 && query.topic === 'all' && !query.solutions && !query.bills && !query.q.trim();
	const sample = plain && (await issueSampleShown(db));
	// スマホの「＋課題を書く」は下のタブの上に留める（Issue #120）
	return { spBottomBar: true as const, session, sample, query, topic, rows, hasNext, bridgeFallback, searchError: search.ok ? null : search.error, searching: search.ok && search.words.length > 0 };
};
