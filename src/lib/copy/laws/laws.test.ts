// Issue #256：法律ごとの文の決まり（docs/spec/256.md「文の中立の決まり」）と、根拠の条がいまの版に本当にあるか。
// 足す3本は全文がリポジトリにないので、条の番号と章の名前だけを取っておいたもの（articles_256.json）と比べる。
// 本物の DB とは、毎日の同期のあとに比べる（src/lib/server/law-guide.ts）
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseHeadings, parseLaw, tableOfContents, type EgovNode } from '../../domain/law';
import { LAW_GUIDES } from '.';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));
type Revisions = { revisions: { law_revision_id: string; current_revision_status: string; amendment_enforcement_date: string }[] };
const LAST = 'この法律に反すると、どうなる？';
const lists = read('articles_256') as Record<string, { revision: string; chapters: string[]; articles: string[] }>;

/** いまの版の施行日、条の番号、章の名前 */
function currentOf(id: string) {
	if (lists[id]) {
		const day = lists[id].revision.split('_')[1];
		return { date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, ...lists[id] };
	}
	const current = (read(`law_revisions_${id}`) as Revisions).revisions.find((r) => r.current_revision_status === 'CurrentEnforced')!;
	const full = read(`law_data_${current.law_revision_id}`).law_full_text as EgovNode;
	return { date: current.amendment_enforcement_date, revision: current.law_revision_id, chapters: tableOfContents(parseHeadings(full)).map((h) => h.title), articles: parseLaw(full).map((a) => a.num) };
}

const ids = Object.keys(LAW_GUIDES);
test('改正できる6本の全部にある', () => {
	expect(ids.sort()).toEqual(['322AC0000000049', '323AC1000000194', '337AC0000000134', '345AC0000000048', '351AC0000000057', '412AC0000000061']);
});

test.each(ids)('%s：突き合わせた版がいまの版で、根拠の条が全部あり、章がひとつ残らずそろう', (id) => {
	const guide = LAW_GUIDES[id];
	const { date, revision, chapters, articles } = currentOf(id);
	expect(guide.checkedOn).toBe(date);
	expect(guide.revision).toBe(revision);
	const refs = [guide.purpose, guide.people, ...guide.questions].flatMap((x) => x.refs);
	expect(refs.filter((r) => !articles.includes(r))).toEqual([]);
	expect(guide.chapters.map((c) => c.title)).toEqual(chapters);
});

test.each(ids)('%s：疑問は8つ。答えは150字までで、根拠がある。評価や感情の言葉を使わない', (id) => {
	const guide = LAW_GUIDES[id];
	expect(guide.questions).toHaveLength(8);
	expect(guide.questions.at(-1)?.q).toBe(LAST);
	for (const q of guide.questions) {
		expect(q.a.length, q.q).toBeLessThanOrEqual(150);
		expect(q.refs.length, q.q).toBeGreaterThan(0);
	}
	const all = [guide.purpose.text, guide.people.text, ...guide.chapters.map((c) => c.text), ...guide.questions.flatMap((q) => [q.q, q.a])].join('\n');
	expect(all).not.toMatch(/大げさ|行きすぎ|うそ|嘘|悪質|だます|騙|ひどい|ひどく|つけこ|させられ|政治家|必ず|絶対|AI|〔|【/);
	// 知られた呼び名は、条文の言葉のあとに
	if (all.includes('マルチ商法')) expect(all.indexOf('連鎖販売取引')).toBeLessThan(all.indexOf('マルチ商法'));
});
