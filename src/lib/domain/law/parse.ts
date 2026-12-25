// e-Gov法令API v2 の法令本文（law_full_text）を、本則の条・項・号に分ける

import { rangeLabel } from './display';

export type EgovNode = { tag: string; attr?: Record<string, string>; children?: (EgovNode | string)[] };

export type Item = { num: string; text: string };
export type Paragraph = { num: string; text: string; items: Item[] };
export type Article = { num: string; label: string; caption: string; paragraphs: Paragraph[] };

const elements = (node: EgovNode, tag: string) =>
	(node.children ?? []).filter((c): c is EgovNode => typeof c !== 'string' && c.tag === tag);

/** 子孫の文字をつなげる。skip の要素（条名や号名など）は飛ばす。号の細分（イ、ロ、ハ）は改行して見出しのあとを空ける */
function textOf(node: EgovNode | string, skip: string[] = []): string {
	if (typeof node === 'string') return node;
	if (skip.includes(node.tag)) return '';
	if (node.tag === 'TableStruct') return tableText(node);
	const text = (node.children ?? []).map((c) => textOf(c, skip)).join('');
	// 箇条書き（List）は1つずつ行にし、欄のあいだを空ける。図は載せず、題名と備考の文字だけを行にする（Issue #207）
	if (/^(?:List|Sublist\d+)Sentence$/.test(node.tag)) return `\n${(node.children ?? []).map((c) => textOf(c, skip)).join('　')}`;
	if (['FigStructTitle', 'Remarks'].includes(node.tag)) return `\n${text}`;
	if (/^Subitem\d+$/.test(node.tag)) return `\n${text}`;
	if (/^Subitem\d+Title$/.test(node.tag)) return `${text}　`;
	return text;
}

/** 文の中の、文字に続く要素 */
const INLINE = ['Ruby', 'Line', 'Sup', 'Sub', 'QuoteStruct', 'ArithFormula'];

/**
 * 条の中の表（設計書 docs/spec/251.md）：1行を1行の文字にして、前の文に続ける。セルは「｜」で始める。
 * 行の頭にも「｜」を置くのは、「一　…」のセルを号の行と読まないため（parseArticleBody）。空のセルだけの行は出さない
 */
function tableText(struct: EgovNode): string {
	const lines: string[] = [];
	const add = (cells: string[]) => {
		if (cells.some((c) => c)) lines.push(`\n${cells.map((c) => `｜${c}`).join('')}`);
	};
	const cellText = (cell: EgovNode) =>
		(cell.children ?? [])
			// 文（Sentence）どうしは空けて、文字とルビなどは続ける
			.map((c) => (typeof c === 'string' || INLINE.includes(c.tag) ? textOf(c) : `\n${textOf(c)}\n`))
			.join('')
			.split('\n')
			.map((s) => s.trim())
			.filter(Boolean)
			.join('　');
	for (const child of struct.children ?? []) {
		// 表の題名と備考
		if (typeof child === 'string' || child.tag !== 'Table') {
			add([textOf(child).trim().replaceAll('\n', '　')]);
			continue;
		}
		// 縦につながったセルの下は、データに出てこないので空ける。列の位置 → 残りの行の数
		let below = new Map<number, number>();
		for (const row of (child.children ?? []).filter((c): c is EgovNode => typeof c !== 'string')) {
			const cells: string[] = [];
			const next = new Map<number, number>();
			let column = 0;
			const fill = () => {
				for (let left = below.get(column); left; left = below.get(column)) {
					cells.push('');
					if (left > 1) next.set(column, left - 1);
					column++;
				}
			};
			for (const cell of (row.children ?? []).filter((c): c is EgovNode => typeof c !== 'string')) {
				fill();
				cells.push(cellText(cell));
				const rows = Number(cell.attr?.rowspan ?? 1);
				for (let i = Number(cell.attr?.colspan ?? 1); i > 0; i--, column++) if (rows > 1) next.set(column, rows - 1);
			}
			fill();
			below = next;
			add(cells);
		}
	}
	return lines.join('');
}

/** "6_2" → "第6条の2"。まとめて削除された条の "29:31" → "第29条から第31条まで" */
export function articleLabel(num: string): string {
	if (num.includes(':')) return rangeLabel(num, articleLabel);
	const [head, ...branches] = num.split('_');
	return `第${head}条${branches.map((b) => `の${b}`).join('')}`;
}

function parseArticle(node: EgovNode): Article {
	return {
		num: node.attr?.Num ?? '',
		label: articleLabel(node.attr?.Num ?? ''),
		caption: elements(node, 'ArticleCaption').map((c) => textOf(c)).join(''),
		paragraphs: elements(node, 'Paragraph').map((p) => ({
			num: p.attr?.Num ?? '',
			// 表、箇条書き、図の題名は、項の本文に続ける
			text: ['ParagraphSentence', 'TableStruct', 'List', 'FigStruct'].flatMap((tag) => elements(p, tag)).map((s) => textOf(s)).join(''),
			items: elements(p, 'Item').map((i) => ({ num: i.attr?.Num ?? '', text: textOf(i, ['ItemTitle']) }))
		}))
	};
}

/** 本則（MainProvision）の条を、編・章・節をたどって順に取り出す。附則と別表は含めない */
export function parseLaw(lawFullText: EgovNode): Article[] {
	const articles: Article[] = [];
	const walk = (node: EgovNode | string) => {
		if (typeof node === 'string') return;
		if (node.tag === 'Article') return void articles.push(parseArticle(node));
		if (['SupplProvision', 'AppdxTable', 'TOC'].includes(node.tag)) return;
		node.children?.forEach(walk);
	};
	walk(lawFullText);
	return articles;
}

/** 条に分かれていない本則に付ける番号。条の番号は1から始まるので、ぶつからない */
export const WHOLE_NUM = '0';

/** 本則に条がない法律（Issue #207）の、本則の項を1つの塊にしたもの。項がないか、文が空なら undefined（施行前の法律には、e-Gov が本則を空にしているものがある） */
export function parseWholeMain(lawFullText: EgovNode): Article | undefined {
	const find = (node: EgovNode): EgovNode | undefined =>
		node.tag === 'MainProvision' ? node : (node.children ?? []).filter((c): c is EgovNode => typeof c !== 'string').map(find).find(Boolean);
	const main = find(lawFullText);
	const whole = main && parseArticle(main);
	if (!whole?.paragraphs.some((p) => p.text || p.items.length)) return undefined;
	return { ...whole, num: WHOLE_NUM, label: '本則' };
}

const HEADING_KINDS = { Part: 'part', Chapter: 'chapter', Section: 'section', Subsection: 'subsection', Division: 'division' } as const;

/** 本則の編・章・節・款・目の見出し。articles は直下の条の num（設計書 docs/spec/21.md） */
export type Heading = {
	kind: (typeof HEADING_KINDS)[keyof typeof HEADING_KINDS];
	num: string;
	title: string;
	articles: string[];
	children: Heading[];
};

/** 本則の見出しの木。目次（TOC）は条番号を持たないので読まない。附則と別表も含めない */
export function parseHeadings(lawFullText: EgovNode): Heading[] {
	const walk = (node: EgovNode | string): Heading[] => {
		if (typeof node === 'string' || ['SupplProvision', 'AppdxTable', 'TOC'].includes(node.tag)) return [];
		const kind = HEADING_KINDS[node.tag as keyof typeof HEADING_KINDS];
		if (!kind) return (node.children ?? []).flatMap(walk);
		return [
			{
				kind,
				num: node.attr?.Num ?? '',
				title: elements(node, `${node.tag}Title`).map((t) => textOf(t)).join(''),
				articles: elements(node, 'Article').map((a) => a.attr?.Num ?? ''),
				children: (node.children ?? []).flatMap(walk)
			}
		];
	};
	return walk(lawFullText);
}
