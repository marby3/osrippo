// Issue #229・#207：附則と別表を、画面に出す並びにする（設計書 docs/spec/207.md）
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { joinBlocks, pagesOf, parseExtras, sizeOf, splitBlocks, type Block } from './extras';
import { parseWholeMain, type EgovNode } from './parse';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8')).law_full_text as EgovNode;
const n = (tag: string, children: (EgovNode | string)[] = [], attr: Record<string, string> = {}): EgovNode => ({ tag, attr, children });
const law = (...children: EgovNode[]) => n('Law', [n('LawBody', children)]);
const s = (text: string) => n('Sentence', [text]);
const paragraph = (num: string, written: string, text: string, ...rest: EgovNode[]) => n('Paragraph', [n('ParagraphNum', written ? [written] : []), n('ParagraphSentence', [s(text)]), ...rest], { Num: num });

test('附則：新しい順に並び、抄・改正法の番号・条の見出し・項の番号・号が出る', () => {
	const [newer, older] = parseExtras(
		law(
			n('SupplProvision', [n('SupplProvisionLabel', ['附　則']), paragraph('1', '１', 'この法律は、公布の日から施行する。'), paragraph('2', '２', '経過措置')]),
			n('SupplProvision', [
				n('SupplProvisionLabel', ['附　則']),
				n('Article', [n('ArticleCaption', ['（施行期日）']), n('ArticleTitle', ['第一条の二']), paragraph('1', '', '次による。', n('Item', [n('ItemTitle', ['一']), n('ItemSentence', [n('Column', [s('第一条')], { Num: '1' }), n('Column', [s('公布の日')], { Num: '2' })])], { Num: '1' }))], { Num: '1_2' })
			], { AmendLawNum: '令和四年五月二五日法律第四八号', Extract: 'true' })
		)
	);
	expect(newer).toEqual({
		kind: 'suppl',
		title: '附則（抄）',
		lawNum: '令和四年五月二五日法律第四八号',
		blocks: [
			{ kind: 'title', text: '第1条の2（施行期日）' },
			{ kind: 'text', text: '次による。' },
			{ kind: 'text', num: '一', text: '第一条　公布の日', depth: 1 }
		]
	});
	expect(older).toMatchObject({ title: '附則', lawNum: null, blocks: [{ num: '1', text: 'この法律は、公布の日から施行する。' }, { num: '2', text: '経過措置' }] });
});

test('別表：表の形（つながったセル、セルの中の号）を保つ。文の中に引いた表も、表のまま出す', () => {
	const table = n('Table', [
		n('TableRow', [n('TableColumn', [s('区分')], { rowspan: '2' }), n('TableColumn', [s('額')], { colspan: '2' })]),
		n('TableRow', [n('TableColumn', [n('Item', [n('ItemTitle', ['一']), n('ItemSentence', [s('甲')])], { Num: '1' }), s('乙')]), n('TableColumn', [])])
	]);
	const [appdx, suppl] = parseExtras(
		law(
			n('AppdxTable', [n('AppdxTableTitle', ['別表第一']), n('RelatedArticleNum', ['（第二条関係）']), n('TableStruct', [table])]),
			n('SupplProvision', [n('Paragraph', [n('ParagraphNum'), n('ParagraphSentence', [n('Sentence', ['次の表', n('QuoteStruct', [n('TableStruct', [table])]), 'による。'])])], { Num: '1' })])
		)
	);
	const rows = [[{ text: '区分', rows: 2 }, { text: '額', cols: 2 }], [{ text: '一　甲\n乙' }, { text: '' }]];
	expect(appdx).toEqual({ kind: 'appdx', title: '別表第一（第二条関係）', lawNum: null, blocks: [{ kind: 'table', rows }] });
	expect(suppl.blocks).toEqual([{ kind: 'text', text: '次の表' }, { kind: 'table', rows }, { kind: 'text', text: 'による。' }]);
});

test('図と様式：中身は載せず、題名と、省いた印を残す', () => {
	const [style, table] = parseExtras(
		law(
			n('AppdxStyle', [n('AppdxStyleTitle', ['別記様式']), n('StyleStruct', [n('Style', [n('Fig', [], { src: './pict/x.jpg' })])])]),
			n('AppdxTable', [n('AppdxTableTitle', ['別図']), n('FigStruct', [n('FigStructTitle', ['第一図']), n('Fig', [], { src: './pict/y.jpg' }), n('Remarks', [n('RemarksLabel', ['備考']), s('寸法')])])])
		)
	);
	expect(style).toMatchObject({ title: '別記様式', blocks: [{ kind: 'omitted' }] });
	expect(table.blocks).toEqual([{ kind: 'text', text: '第一図' }, { kind: 'omitted' }, { kind: 'text', text: '備考' }, { kind: 'text', text: '寸法' }]);
	expect(JSON.stringify([style, table])).not.toContain('pict');
});

test('本物のデータ：憲法の前文、条のない法律の本則', () => {
	expect(parseExtras(fixture('law_data_321CONSTITUTION_19470503_000000000000000'))).toMatchObject([{ kind: 'preamble', title: '前文' }]);
	expect(parseWholeMain(fixture('law_data_328AC0000000157_19530801_000000000000000'))).toMatchObject({ num: '0', label: '本則', caption: '', paragraphs: [{ num: '1' }, { num: '2' }, { num: '3' }, { num: '4' }] });
});

test('本則の項の中の箇条書きと、図の題名と備考も、読み飛ばさない。図そのものは載せない', () => {
	const list = (...texts: string[]) => n('List', [n('ListSentence', texts.map((t, i) => n('Column', [s(t)], { Num: `${i + 1}` })))]);
	const fig = n('FigStruct', [n('FigStructTitle', ['第一図']), n('Fig', [], { src: './pict/x.jpg' }), n('Remarks', [s('寸法')])]);
	const main = law(n('MainProvision', [paragraph('1', '', '次の法律は、廃止する。', list('第一', '甲法'), list('第二', '乙法'), fig)]));
	expect(parseWholeMain(main)?.paragraphs).toEqual([{ num: '1', text: '次の法律は、廃止する。\n第一　甲法\n第二　乙法\n第一図\n寸法', items: [] }]);
});

test('本則が空の法律（e-Gov に文がない）は、条のない法律として出さない', () => {
	expect(parseWholeMain(law(n('MainProvision', [paragraph('1', '', '')])))).toBeUndefined();
});

test('長い表と長い附則を、中身を落とさず、つながったセルの途中でない所で分ける。ページにも分ける', () => {
	const rows = Array.from({ length: 100 }, (_, i) => (i % 4 === 0 ? [{ text: `${i}`.padStart(50, 'あ'), rows: 4 }, { text: 'い' }] : [{ text: `う${i}` }]));
	const blocks: Block[] = [{ kind: 'text', text: '前'.repeat(300) }, { kind: 'title', text: '表' }, { kind: 'table', rows }];
	const parts = splitBlocks(blocks, 400);
	expect(parts.length).toBeGreaterThan(5);
	expect(parts.flat().flatMap((b) => (b.kind === 'table' ? b.rows : []))).toEqual(rows);
	for (const p of parts) for (const b of p) if (b.kind === 'table') expect(b.rows[0][0].rows).toBe(4);
	expect(joinBlocks(parts)).toEqual(blocks);
	// 見出しだけが、前の側の最後に残らない
	expect(parts.every((p) => p.length === 1 || p.at(-1)?.kind !== 'title')).toBe(true);
	expect(splitBlocks([])).toEqual([[]]);

	const pages = pagesOf(parts.map((p) => ({ size: sizeOf(p) })), 1000);
	expect(pages.flat()).toHaveLength(parts.length);
	expect(pages.every((p) => p.length === 1 || p.reduce((a, b) => a + b.size, 0) <= 1000)).toBe(true);
});
