// Issue #256：あらましと疑問を、DB のいまの版と突き合わせる（設計書 docs/spec/256.md「古くなったときの見つけ方」）
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { LawGuide } from '../domain/law/guide';
import { guideOf, guideWarnings, hasGuide } from '../server/law-guide';
import { lawPage } from '../server/law';
import { openMemoryDb } from './memory';
import { seedStatements, TARGET_LAWS } from './seed';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));

test('いまの3本は、入っている版と全部合い、直しの知らせがない。文のない法律と、まだ入っていない法律には出さない', async () => {
	const { sqlite, db } = openMemoryDb();
	for (const sql of seedStatements(TARGET_LAWS, fixture)) sqlite.exec(sql);
	expect(await guideWarnings(db)).toEqual([]);
	for (const id of TARGET_LAWS) {
		const view = await guideOf(db, (await lawPage(db, id))!);
		expect(view?.questions, id).toHaveLength(8);
		expect(view?.about.concat(view.questions as never).some((x) => x.stale), id).toBe(false);
		expect(await hasGuide(db, id), id).toBe(true);
	}
	expect(await hasGuide(db, '322AC0000000049')).toBe(false);
	expect(await hasGuide(db, '129AC0000000089')).toBe(false);
});

/** 条ごとに別の漢字を並べた本文（似ている度合いが条のあいだで0になる） */
const textOf = (n: number) => String.fromCodePoint(0x4e00 + n * 97).repeat(40);
const lawOf = (articles: [num: string, text: number, tail?: string][]) => ({
	law_full_text: {
		tag: 'Law',
		children: [{ tag: 'LawBody', children: [{ tag: 'MainProvision', children: articles.map(([num, n, tail = '']) => ({ tag: 'Article', attr: { Num: num }, children: [{ tag: 'Paragraph', attr: { Num: '1' }, children: [{ tag: 'ParagraphSentence', children: [textOf(n) + tail] }] }] })) }] }]
	}
});

type Revision = [id: string, date: string, articles: [num: string, text: number, tail?: string][]];
/** 版を古い順に入れた DB。最後の版が「いまの版」 */
function lawWith(revisions: Revision[], data: Record<string, unknown> = {}) {
	const { sqlite, db } = openMemoryDb();
	const last = revisions.at(-1)![0];
	const texts: Record<string, unknown> = {
		law_revisions_L: {
			law_info: { law_num: '番号' },
			revisions: revisions.map(([id, date]) => ({ law_revision_id: id, law_title: '試験法', law_title_kana: null, amendment_enforcement_date: date, amendment_law_title: '改正法', amendment_law_num: null, amendment_promulgate_date: date, current_revision_status: id === last ? 'CurrentEnforced' : 'PreviousEnforced', repeal_status: 'None' })).reverse()
		},
		...Object.fromEntries(revisions.map(([id, , articles]) => [`law_data_${id}`, lawOf(articles)])),
		...data
	};
	for (const sql of seedStatements(['L'], (name) => texts[name])) sqlite.exec(sql);
	return { sqlite, db };
}
const ask = (ref: string) => ({ q: `第${ref}条の疑問`, a: '答え', refs: [ref] });
const guideAt = (revision: string, checkedOn: string, refs: string[]): LawGuide => ({ checkedOn, revision, purpose: { text: '目的', refs: ['1'] }, people: { text: '人', refs: ['1'] }, chapters: [], questions: refs.map(ask) });
const staleOf = async (db: Awaited<ReturnType<typeof lawWith>>['db'], guide: LawGuide) => Object.fromEntries((await guideOf(db, (await lawPage(db, 'L'))!, guide))!.questions.map((q) => [q.articles[0].num, q.stale]));

test('条の繰り下げで、同じ番号に別の条が入っても、古い説明だと分かる', async () => {
	const { db } = lawWith([
		['old', '2017-01-01', [['1', 1], ['2', 2], ['3', 3]]],
		// 第2条が新しくでき、前の第2条・第3条は、中身のまま1つずつ下がる
		['new', '2027-04-01', [['1', 1], ['2', 9], ['3', 2], ['4', 3]]]
	]);
	const guide = guideAt('old', '2017-01-01', ['1', '2', '3']);
	expect(await staleOf(db, guide)).toEqual({ '1': false, '2': true, '3': true });
	expect(await guideWarnings(db, { L: guide })).toEqual(['試験法のあらまし：疑問「第2条の疑問」：第2条が変わりました（2027-04-01）', '試験法のあらまし：疑問「第3条の疑問」：第3条が変わりました（2027-04-01）']);
});

test('書いた版と同じ施行日で、あとから入った版の変更も拾う。書いた版そのものの変更では印を付けない', async () => {
	const { db } = lawWith([
		['r0', '2017-01-01', [['1', 1], ['2', 2], ['3', 3]]],
		['r1', '2027-01-01', [['1', 1], ['2', 2, 'を改める'], ['3', 3]]],
		['r2', '2027-01-01', [['1', 1], ['2', 2, 'を改める'], ['3', 3, 'を改める']]]
	]);
	expect(await staleOf(db, guideAt('r1', '2027-01-01', ['1', '2', '3']))).toEqual({ '1': false, '2': false, '3': true });
	expect(await staleOf(db, guideAt('r2', '2027-01-01', ['1', '2', '3']))).toEqual({ '1': false, '2': false, '3': false });
	// 書いた版が DB にないときは、施行日で比べる
	expect(await staleOf(db, guideAt('ない版', '2026-12-31', ['1', '2', '3']))).toEqual({ '1': false, '2': true, '3': true });
	// 同じ施行日の版は、書いた版より前か後か分からないので、見落とさない側に倒して印を付ける
	expect(await staleOf(db, guideAt('ない版', '2027-01-01', ['1', '2', '3']))).toEqual({ '1': false, '2': true, '3': true });
});

test('条が番号を変えて別の章へ移り、元の番号が空いたら、元の章にも印が付く', async () => {
	const chapters = (first: [string, number][], second: [string, number][]) => {
		const law = lawOf([]);
		const main = law.law_full_text.children[0].children[0] as { children: unknown[] };
		main.children = [first, second].map((articles, i) => ({
			tag: 'Chapter',
			attr: { Num: String(i + 1) },
			children: [{ tag: 'ChapterTitle', children: [`第${'一二'[i]}章　章${i + 1}`] }, ...lawOf(articles).law_full_text.children[0].children[0].children]
		}));
		return law;
	};
	const { db } = lawWith([['old', '2017-01-01', []], ['new', '2027-04-01', []]], {
		law_data_old: chapters([['1', 1], ['2', 2], ['3', 3]], [['10', 10]]),
		// 第3条が、中身のまま第11条へ移る。第3条は空く
		law_data_new: chapters([['1', 1], ['2', 2]], [['10', 10], ['11', 3]])
	});
	const guide = { ...guideAt('old', '2017-01-01', ['1']), chapters: [{ title: '第一章　章1', text: '一' }, { title: '第二章　章2', text: '二' }] };
	const view = await guideOf(db, (await lawPage(db, 'L'))!, guide);
	expect(view?.chapters.map((c) => [c.title, c.stale])).toEqual([['第一章　章1', true], ['第二章　章2', true]]);
	expect((await guideWarnings(db, { L: guide })).join('\n')).toContain('章「第一章　章1」：第3条がなくなりました（2027-04-01）');
});

test('まだいまの版になっていない版で書いた文は出さない', async () => {
	const { db } = lawWith([['r0', '2017-01-01', [['1', 1]]], ['r1', '2027-01-01', [['1', 1, 'を改める']]]]);
	const page = (await lawPage(db, 'L'))!;
	expect(await guideOf(db, page, guideAt('r9', '2028-01-01', ['1']))).toBeNull();
});

test('知らせを作れない法律があっても、投げずに、ほかの法律の知らせを返す（同期を失敗にしない）', async () => {
	const { db } = lawWith([['r0', '2017-01-01', [['1', 1]]], ['r1', '2027-01-01', [['1', 1, 'を改める']]]]);
	const broken = { ...guideAt('r0', '2017-01-01', ['1']), questions: null } as unknown as LawGuide;
	const out = await guideWarnings(db, { X: broken, L: broken });
	expect(out).toEqual([expect.stringMatching(/^L のあらまし：確かめられませんでした/)]);
});
