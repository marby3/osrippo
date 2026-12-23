// 法律の読み取りの直し（Issue #251、設計書 docs/spec/251.md「見つかった、先に直すこと」）。
// parts_251 は、2026-12-23 の e-Gov の応答から、要る条だけを抜いたもの
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { checkChanges, parseArticleBody, type BillChange } from '../domain/bills';
import { articleAround, articleBodyText, articleLabel, compareNum, isArticleNum, itemLabel, parseLaw, rangeCovers, type Article, type EgovNode } from '../domain/law';
import { mirrorFiles } from '../domain/mirror';
import { readRevisionList, type FetchJson } from '../egov/client';
import { amendableArticles } from '../server/amendments';
import { draftArticles } from '../server/bills';
import { articlesOfRevision, currentRevision } from '../server/law';
import { syncLaw } from '../server/law-sync';
import { openMemoryDb } from './memory';
import { seedStatements } from './seed';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const parts = JSON.parse(readFileSync(new URL('../../../tests/fixtures/egov/parts_251.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const articlesOf = (name: string) => parseLaw(parts[name] as EgovNode);
const article = (name: string, num: string) => articlesOf(name).find((a) => a.num === num) as Article;

const SEIJI = '323AC1000000194';
const CURRENT = `${SEIJI}_20260101_507AC0000000041`;

// ---- まとめて削除された条（労働基準法の第29〜31条、第43〜55条） ----

test('範囲の条：始まりの番号で並び、「第29条から第31条まで」と読め、条だけのページに行ける', () => {
	const nums = articlesOf('rodo').map((a) => a.num);
	expect(nums).toEqual(['28', '29:31', '32', '39', '43:55', '56']);
	expect([...nums].reverse().sort(compareNum)).toEqual(nums);
	expect(['42_9', '42_7:42_8', '42_6', '43', '42_10'].sort(compareNum)).toEqual(['42_6', '42_7:42_8', '42_9', '42_10', '43']);

	expect(article('rodo', '29:31').label).toBe('第29条から第31条まで');
	expect(articleLabel('42_7:42_8')).toBe('第42条の7及び第42条の8');
	// 続いた2つは、e-Gov の題名と同じ「及び」（民法の第三百六十七条及び第三百六十八条、租税特別措置法2条の「三及び四」）
	expect(articleLabel('367:368')).toBe('第367条及び第368条');
	expect(articleLabel('57:57_3')).toBe('第57条から第57条の3まで');
	expect(itemLabel('3:4')).toBe('三及び四');
	expect(itemLabel('2_2:2_4')).toBe('二の二から二の四まで');

	for (const num of ['29:31', '42_7:42_8', '57:57_3', '9', '3_2']) expect(isArticleNum(num), num).toBe(true);
	for (const num of ['29:', ':31', '29:31:33', '29-31', '', '3_']) expect(isArticleNum(num), num).toBe(false);
	expect(articleAround(articlesOf('rodo'), '29:31')).toMatchObject({ prev: { num: '28' }, next: { num: '32', label: '第32条' } });
});

test('範囲の条：公開ミラーのファイルになる', () => {
	const files = mirrorFiles({ key: '2027-01', laws: [{ id: '322AC0000000049', title: '労働基準法', enacted: false, articles: articlesOf('rodo') }] });
	expect(files.get('322AC0000000049/第29条から第31条まで.md')).toMatch(/^# 第29条から第31条まで\n\n削除\n$/);
});

test('範囲の条：改正も削除もできない。枝番号の条は、範囲に入る番号を親にして足せる', () => {
	const base = [...articlesOf('rodo'), { num: '57:57_3', label: '', caption: '', paragraphs: [{ num: '1', text: '削除', items: [] }] }].map((a, i) => ({ ...a, id: i + 1 }));
	const paragraphs = [{ num: '1', text: '新しい文', items: [] }];
	const check = (change: Partial<BillChange>) => {
		const result = checkChanges('amend', base, [{ op: 'add', num: '', provisionId: null, caption: '', paragraphs, ...change }]);
		return result.ok ? 'ok' : result.errors[0].error;
	};
	expect(check({ op: 'amend', num: '29:31', provisionId: 2 })).toBe('deleteDeleted');
	expect(check({ op: 'delete', num: '29:31', provisionId: 2, caption: null, paragraphs: null })).toBe('deleteDeleted');
	for (const num of ['29_2', '30_2', '31_2', '57_4', '57_2_2']) expect(check({ num }), num).toBe('ok');
	for (const num of ['33_2', '42_2', '58_2']) expect(check({ num }), num).toBe('addNoParent');
	expect(check({ num: '57_2' })).toBe('addExists');
	expect(check({ num: '29:31' })).toBe('addNotBranch');
});

test('範囲の号：「三及び四　削除」「十から十五まで　削除」も、書く画面の文から同じ形に戻る', () => {
	const item = (num: string, text = '削除') => ({ num, text });
	const paragraphs = [{ num: '1', text: '用語の意義は、次のとおりとする。', items: [item('1', '国内'), item('2_2:2_4'), item('3:4'), item('5', '法人'), item('10:15'), item('16', '個人')] }];
	const body = articleBodyText(paragraphs);
	expect(body).toContain('\n三及び四　削除\n五　法人\n十から十五まで　削除\n');
	expect(parseArticleBody(body)).toEqual({ ok: true, paragraphs });

	// 範囲の中や前の番号には戻れない。逆の範囲と、続いていない「及び」は、号の行と読まない
	expect(parseArticleBody('本文\n三から五まで　削除\n四　あ')).toEqual({ ok: false, line: 3, error: 'itemOrder' });
	for (const line of ['五から三まで　あ', '一及び三　あ']) {
		expect(parseArticleBody(`本文\n${line}`), line).toEqual({ ok: true, paragraphs: [{ num: '1', text: `本文\n${line}`, items: [] }] });
	}
});

test('範囲の条：終わりが枝番号の範囲でも、入る番号が分かる', () => {
	for (const num of ['9', '10', '11', '11_2']) expect(rangeCovers('9:11_2', num), num).toBe(true);
	// 範囲の中の条に、枝番号の条を足せるように、もう1段深い番号は入れない
	for (const num of ['8', '9_2', '10_2', '11_3', '12']) expect(rangeCovers('9:11_2', num), num).toBe(false);
	expect(rangeCovers('42_7:44', '42_8')).toBe(true);
	expect(rangeCovers('42_7:44', '43')).toBe(true);
	expect(rangeCovers('42_7:44', '42_6')).toBe(false);
	expect(rangeCovers('57:57_3', '57_2_2')).toBe(false);
});

test('範囲の条：書く画面でも修正案でも選べない。表のある条は、表の付いた文で選べる', async () => {
	const RODO = '322AC0000000049';
	const revision = `${RODO}_20250601_504AC0000000068`;
	const data: Record<string, unknown> = {
		[`law_revisions_${RODO}`]: {
			law_info: { law_num: '昭和二十二年法律第四十九号' },
			revisions: [{ law_revision_id: revision, law_title: '労働基準法', law_title_kana: null, amendment_enforcement_date: '2025-06-01', amendment_law_title: null, amendment_law_num: null, amendment_promulgate_date: null, current_revision_status: 'CurrentEnforced' }]
		},
		[`law_data_${revision}`]: { law_full_text: parts.rodo }
	};
	const { sqlite, db } = openMemoryDb();
	for (const statement of seedStatements([RODO], (name) => data[name])) sqlite.exec(statement);
	sqlite.prepare('INSERT INTO committee_laws (committee_id, law_id) VALUES (1, ?)').run(RODO);

	const draft = await draftArticles(db, RODO);
	expect(draft?.articles.map((a) => a.num)).toEqual(['28', '32', '39', '56']);
	expect(draft?.articles[2].body).toContain('\n｜一年｜一労働日\n');

	const bill = { laws: [{ seq: 0, action: 'amend', lawId: RODO, newTitle: null, baseRevisionId: revision, baseIfSeq: 0, changes: [] }] };
	const choices = await amendableArticles(db, bill as unknown as Parameters<typeof amendableArticles>[1]);
	expect(choices.map((a) => a.num)).toEqual(['28', '32', '39', '56']);
});

// ---- 条の中の表 ----

test('表：労働基準法39条2項の、有給休暇の日数が読める', () => {
	expect(article('rodo', '39').paragraphs[1].text.split('\n').slice(1)).toEqual([
		'｜六箇月経過日から起算した継続勤務年数｜労働日',
		'｜一年｜一労働日',
		'｜二年｜二労働日',
		'｜三年｜四労働日',
		'｜四年｜六労働日',
		'｜五年｜八労働日',
		'｜六年以上｜十労働日'
	]);
});

test('表：空の行は出さず、縦につながったセルの下は空けて、列をそろえる（政治資金規正法21条の3）', () => {
	const lines = article('seiji', '21_3').paragraphs[0].text.split('\n').slice(1);
	expect(lines[0]).toBe('｜一　個人のする寄附｜｜二千万円｜');
	expect(lines).toContain('｜｜｜五十億円以上｜三千万円｜');
	expect(lines).toContain('｜｜｜十億円以上五十億円未満｜千五百万円｜');
	expect(lines.filter((l) => !l.replaceAll('｜', '').trim())).toEqual([]);
});

test('表：表のある条も、書く画面の文から同じ形に戻る', () => {
	for (const a of [...articlesOf('rodo'), ...articlesOf('chosaku'), ...articlesOf('seiji')]) {
		expect(parseArticleBody(articleBodyText(a.paragraphs)), a.num).toEqual({ ok: true, paragraphs: a.paragraphs });
	}
});

test('表：号や号の細分の中の表も、行に分かれる', () => {
	const el = (tag: string, children: (EgovNode | string)[], attr = {}): EgovNode => ({ tag, attr, children });
	const cell = (...sentences: string[]) => el('TableColumn', sentences.map((s) => el('Sentence', [s])));
	const table = el('TableStruct', [el('Table', [el('TableRow', [cell('一　ア', '二　イ'), cell('ウ')])])]);
	const law = el('Law', [
		el('Article', [
			el('Paragraph', [
				el('ParagraphSentence', ['本文']),
				el('Item', [el('ItemTitle', ['一']), el('ItemSentence', ['号の文']), table], { Num: '1' }),
				el('Item', [el('ItemTitle', ['二']), el('ItemSentence', ['次の号']), el('Subitem1', [el('Subitem1Title', ['イ']), el('Subitem1Sentence', ['細分']), table])], { Num: '2' })
			], { Num: '1' })
		], { Num: '1' })
	]);
	const [a] = parseLaw(law);
	expect(a.paragraphs[0].items.map((i) => i.text)).toEqual(['号の文\n｜一　ア　二　イ｜ウ', '次の号\nイ　細分\n｜一　ア　二　イ｜ウ']);
	expect(parseArticleBody(articleBodyText(a.paragraphs))).toEqual({ ok: true, paragraphs: a.paragraphs });
});

test('表：見出しの行のルビで、語を割らない', () => {
	const text = (s: string): EgovNode => ({ tag: 'Rt', children: [s] });
	const header: EgovNode = { tag: 'TableHeaderRow', children: [{ tag: 'TableHeaderColumn', children: ['勾', { tag: 'Ruby', children: ['留', text('りゆう')] }, 'の日数'] }, { tag: 'TableHeaderColumn', children: ['額'] }] };
	const law: EgovNode = { tag: 'Law', children: [{ tag: 'Article', attr: { Num: '1' }, children: [{ tag: 'Paragraph', attr: { Num: '1' }, children: [{ tag: 'TableStruct', children: [{ tag: 'Table', children: [header] }] }] }] }] };
	expect(parseLaw(law)[0].paragraphs[0].text).toBe('\n｜勾留りゆうの日数｜額');
});

// ---- 同じ施行日の「いまの版」（政治資金規正法 2026-01-01 の4つの版） ----

const fetchJson: FetchJson = async (url) => {
	const name = new URL(url).pathname.split('/').slice(-2).join('_');
	if (!parts[name]) throw new Error(`テストデータにない URL ${url}`);
	return parts[name];
};

test('同じ施行日の版は、e-Gov の「現行」を最後に並べる。施行予定の版は動かさない', async () => {
	expect((await readRevisionList(fetchJson, SEIJI)).map((r) => r.law_revision_id.slice(SEIJI.length + 1))).toEqual([
		'20251001_506AC1000000064',
		'20260101_506AC1000000064',
		'20260101_507AC1000000001',
		'20260101_507AC1000000002',
		'20260101_507AC0000000041',
		'20270101_506AC1000000064',
		'20270101_507AC1000000002'
	]);
});

test('入れた DB の「いまの版」が e-Gov の「現行」になり、22条の7が新しい条文で、同期しても変わらない', async () => {
	const { sqlite, db } = openMemoryDb();
	for (const statement of seedStatements([SEIJI], (name) => parts[name])) sqlite.exec(statement);
	const current = await currentRevision(db, SEIJI);
	expect(current?.id).toBe(CURRENT);
	const [a] = await articlesOfRevision(db, CURRENT);
	expect(a.num).toBe('22_7');
	expect(articleBodyText(a.paragraphs)).toContain('製造その他の行為の委託に係る代金');
	expect(articleBodyText(a.paragraphs)).not.toContain('下請代金');
	expect(await syncLaw(db, SEIJI, fetchJson)).toEqual({ changed: false, skipped: [] });
});
