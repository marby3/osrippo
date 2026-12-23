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
const lawOf = (articles: [num: string, text: number][]) => ({
	law_full_text: {
		tag: 'Law',
		children: [{ tag: 'LawBody', children: [{ tag: 'MainProvision', children: articles.map(([num, n]) => ({ tag: 'Article', attr: { Num: num }, children: [{ tag: 'Paragraph', attr: { Num: '1' }, children: [{ tag: 'ParagraphSentence', children: [textOf(n)] }] }] })) }] }]
	}
});

test('条の繰り下げで、同じ番号に別の条が入っても、古い説明だと分かる', async () => {
	const { sqlite, db } = openMemoryDb();
	const revision = (id: string, date: string, status: string) => ({
		law_revision_id: id, law_title: '試験法', law_title_kana: null, amendment_enforcement_date: date, amendment_law_title: '改正法', amendment_law_num: null, amendment_promulgate_date: date, current_revision_status: status, repeal_status: 'None'
	});
	const texts: Record<string, unknown> = {
		law_revisions_L: { law_info: { law_num: '番号' }, revisions: [revision('new', '2027-04-01', 'CurrentEnforced'), revision('old', '2017-01-01', 'PreviousEnforced')] },
		law_data_old: lawOf([['1', 1], ['2', 2], ['3', 3]]),
		// 第2条が新しくでき、前の第2条・第3条は、中身のまま1つずつ下がる
		law_data_new: lawOf([['1', 1], ['2', 9], ['3', 2], ['4', 3]])
	};
	for (const sql of seedStatements(['L'], (name) => texts[name])) sqlite.exec(sql);
	const ask = (q: string, ref: string) => ({ q, a: '答え', refs: [ref] });
	const guide: LawGuide = { checkedOn: '2026-01-01', purpose: { text: '目的', refs: ['1'] }, people: { text: '人', refs: ['1'] }, chapters: [], questions: [ask('変わらない条', '1'), ask('新しい条が入った番号', '2'), ask('別の条が下がってきた番号', '3')] };
	const page = (await lawPage(db, 'L'))!;
	expect((await guideOf(db, page, guide))?.questions.map((q) => [q.q, q.stale])).toEqual([['変わらない条', false], ['新しい条が入った番号', true], ['別の条が下がってきた番号', true]]);
	expect(await guideWarnings(db, { L: guide })).toEqual([
		'試験法のあらまし：疑問「新しい条が入った番号」：第2条が変わりました（2027-04-01）',
		'試験法のあらまし：疑問「別の条が下がってきた番号」：第3条が変わりました（2027-04-01）'
	]);
});
