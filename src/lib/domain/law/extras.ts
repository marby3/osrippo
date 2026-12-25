// 附則と別表（Issue #229。設計書 docs/spec/207.md）。e-Gov の本文を、画面に出す並び（Block）にする。
// 改正の対象にも検索の対象にもしないので、本則のように条・項・号の番号では持たず、上から読む順に並べる
import { articleLabel, type EgovNode } from './parse';

export type Cell = { text: string; head?: true; cols?: number; rows?: number };
export type Block =
	/** 章や条の見出し */
	| { kind: 'title'; text: string }
	/** 文。num は項の番号や号の名前、depth は字下げの深さ */
	| { kind: 'text'; text: string; num?: string; depth?: number }
	/** continued：長い表を分けた、2つ目から */
	| { kind: 'table'; rows: Cell[][]; continued?: true }
	/** 図や様式を省いた所 */
	| { kind: 'omitted' };

/** 附則1つか、別表1つ。前文と制定文は、法律のページの条の前に出す */
export type Extra = {
	kind: 'preamble' | 'suppl' | 'appdx';
	/** 「附則」「附則（抄）」「別表第一（第二条関係）」 */
	title: string;
	/** その附則の改正法の法令番号。制定のときの附則と別表は null */
	lawNum: string | null;
	blocks: Block[];
};

type Child = EgovNode | string;
const isNode = (c: Child): c is EgovNode => typeof c !== 'string';
const nodes = (n: EgovNode, ...tags: string[]) => (n.children ?? []).filter((c): c is EgovNode => isNode(c) && tags.includes(c.tag));

/** 図・様式。中身は載せず、省いた印にする */
const OMITTED = /^(?:Fig|FigStruct|Style|StyleStruct|Format|FormatStruct)$/;
/** 図・様式の題名と備考は、文字なので残す */
const KEPT = /^(?:FigStructTitle|StyleStructTitle|FormatStructTitle|Remarks)$/;
/** 文の中で、続けて書く要素 */
const INLINE = /^(?:Ruby|Line|Sup|Sub|ArithFormula|QuoteStruct)$/;

/** 続けて書く文字。読み仮名（Rt）は落とす。欄（Column）どうしは空ける */
function inline(node: Child): string {
	if (!isNode(node)) return node;
	if (node.tag === 'Rt') return '';
	const kids = node.children ?? [];
	if (kids.length && kids.every((c) => isNode(c) && c.tag === 'Column')) return kids.map(inline).filter(Boolean).join('　');
	return kids.map(inline).join('');
}

/** 表の題名・文・号など、中身を行に分けた文字（表のセルの中） */
function lines(node: Child): string[] {
	if (!isNode(node)) return [node];
	if (OMITTED.test(node.tag)) return ['（図は省いています）'];
	const kids = node.children ?? [];
	const flat = (n: EgovNode) => (n.children ?? []).every((c) => !isNode(c) || INLINE.test(c.tag) || c.tag === 'Rt' || c.tag === 'Column' || c.tag === 'Sentence');
	const title = kids.find((c): c is EgovNode => isNode(c) && /^(?:Item|Subitem\d+|Paragraph|Article|Class)(?:Title|Num)$/.test(c.tag));
	if (title) {
		const rest = kids.filter((c) => c !== title).flatMap(lines);
		const name = inline(title);
		return name ? [`${name}　${rest[0] ?? ''}`.trimEnd(), ...rest.slice(1)] : rest;
	}
	if (/Sentence$/.test(node.tag) && flat(node)) return [inline(node)];
	return kids.some((c) => isNode(c) && !INLINE.test(c.tag)) ? kids.flatMap(lines) : [inline(node)];
}

function tableOf(table: EgovNode): Block {
	const rows = nodes(table, 'TableHeaderRow', 'TableRow').map((row) =>
		nodes(row, 'TableHeaderColumn', 'TableColumn').map((c): Cell => {
			const [cols, spans] = [Number(c.attr?.colspan ?? 1), Number(c.attr?.rowspan ?? 1)];
			return {
				text: lines({ tag: 'Cell', children: c.children }).map((s) => s.trim()).filter(Boolean).join('\n'),
				...(c.tag === 'TableHeaderColumn' && { head: true as const }),
				...(cols > 1 && { cols }),
				...(spans > 1 && { rows: spans })
			};
		})
	);
	return { kind: 'table', rows };
}

/** 中身を、上から順に Block にする */
function blocksOf(root: EgovNode): Block[] {
	const out: Block[] = [];
	const text = (s: string, depth: number, num?: string) => {
		if (s.trim() || num) out.push({ kind: 'text', text: s.trim(), ...(num && { num }), ...(depth && { depth }) });
	};
	const omitted = () => {
		if (out.at(-1)?.kind !== 'omitted') out.push({ kind: 'omitted' });
	};

	/** 文の中に表や図が引かれていることがある（QuoteStruct）。前後の文を分けて、間に置く */
	const sentence = (kids: Child[], depth: number, num?: string) => {
		let buffer: Child[] = [];
		let name = num;
		const flush = () => {
			text(inline({ tag: 'Part', children: buffer }), depth, name);
			if (buffer.length || name) name = undefined;
			buffer = [];
		};
		const holdsBlock = (c: Child): boolean => isNode(c) && (/^Table(?:Struct)?$/.test(c.tag) || OMITTED.test(c.tag) || (c.children ?? []).some(holdsBlock));
		const each = (list: Child[]) => {
			for (const c of list) {
				if (!holdsBlock(c)) buffer.push(c);
				else if (isNode(c) && (/^Table(?:Struct)?$/.test(c.tag) || OMITTED.test(c.tag))) {
					flush();
					walk(c, depth);
				} else each((c as EgovNode).children ?? []);
			}
		};
		each(kids);
		if (buffer.length || name) flush();
	};

	const all = (node: EgovNode, depth: number, skip: (n: EgovNode) => boolean = () => false) => {
		for (const c of node.children ?? []) if (!isNode(c)) text(c, depth);
		else if (!skip(c)) walk(c, depth);
	};

	const walk = (node: EgovNode, depth: number): void => {
		const { tag } = node;
		if (OMITTED.test(tag)) {
			for (const k of nodes(node, 'FigStructTitle', 'StyleStructTitle', 'FormatStructTitle')) walk(k, depth);
			omitted();
			for (const c of node.children ?? []) if (isNode(c) && c.tag === 'Remarks') walk(c, depth);
			return;
		}
		if (tag === 'Table') return void out.push(tableOf(node));
		if (/^(?:Part|Chapter|Section|Subsection|Division)$/.test(tag)) {
			const title = inline({ tag, children: nodes(node, `${tag}Title`) });
			if (title) out.push({ kind: 'title', text: title });
			return all(node, depth, (n) => n.tag === `${tag}Title`);
		}
		if (tag === 'Article') {
			const caption = inline({ tag, children: nodes(node, 'ArticleCaption') });
			// 番号は本則と同じ書き方（第1条）にする
			const label = node.attr?.Num ? articleLabel(node.attr.Num) : inline({ tag, children: nodes(node, 'ArticleTitle') });
			if (label || caption) out.push({ kind: 'title', text: `${label}${caption}` });
			nodes(node, 'Paragraph').forEach((p, i) => paragraph(p, depth, i));
			return all(node, depth, (n) => ['ArticleCaption', 'ArticleTitle', 'Paragraph'].includes(n.tag));
		}
		if (tag === 'Paragraph') return paragraph(node, depth, 0);
		if (/^(?:Item|Subitem\d+|Class)$/.test(tag)) {
			const name = inline({ tag, children: nodes(node, `${tag}Title`) });
			const body = nodes(node, `${tag}Sentence`);
			sentence(body.length ? body : [], depth + 1, name || undefined);
			return all(node, depth + 1, (n) => n.tag === `${tag}Title` || n.tag === `${tag}Sentence`);
		}
		if (tag === 'List' || /^Sublist\d+$/.test(tag)) {
			for (const c of node.children ?? []) if (isNode(c)) /^Sublist\d+$/.test(c.tag) ? walk(c, depth + 1) : sentence([c], depth + 1);
			return;
		}
		if (tag === 'Sentence' || /(?:Sentence|Title|Label|Caption|Num)$/.test(tag) || INLINE.test(tag)) return sentence([node], depth);
		// 並んだ文（備考など）は、1つずつ行にする。知らない要素は、中の文字を落とさずにたどる
		all(node, depth);
	};

	const paragraph = (p: EgovNode, depth: number, index: number) => {
		text(inline({ tag: 'Caption', children: nodes(p, 'ParagraphCaption') }), depth);
		// 番号の付いていない古い法律も、2つ目からは番号を出す（本則の条と同じ）
		const written = inline({ tag: 'Num', children: nodes(p, 'ParagraphNum') });
		const num = written || index > 0 ? (p.attr?.Num ?? written) : undefined;
		sentence(nodes(p, 'ParagraphSentence'), depth, num || undefined);
		all(p, depth, (n) => ['ParagraphCaption', 'ParagraphNum', 'ParagraphSentence'].includes(n.tag));
	};

	const heads = /^(?:SupplProvisionLabel|(?:SupplProvision)?Appdx(?:Table|Note|Style|Fig|Format)Title|RelatedArticleNum)$/;
	// 附則の直下に並ぶ項は、1つ目から番号を出す
	const direct = root.tag === 'SupplProvision' ? nodes(root, 'Paragraph') : [];
	let i = 0;
	for (const c of root.children ?? []) {
		if (!isNode(c)) text(c, 0);
		else if (c.tag === 'Paragraph') paragraph(c, 0, direct.length > 1 ? 1 + i++ : 0);
		else if (/^SupplProvisionAppdx/.test(c.tag)) {
			out.push({ kind: 'title', text: headOf(c) || '別表' });
			all(c, 0, (n) => heads.test(n.tag));
			if (/(?:Style|Fig|Format)$/.test(c.tag)) omitted();
		} else if (!heads.test(c.tag)) walk(c, 0);
	}
	if (/^Appdx(?:Style|Fig|Format)$/.test(root.tag)) omitted();
	return out;
}

/** 別表などの題名と、関係する条（「別表第一」「（第二条関係）」） */
const headOf = (node: EgovNode) =>
	(node.children ?? [])
		.filter((c): c is EgovNode => isNode(c) && /^(?:(?:SupplProvision)?Appdx(?:Table|Note|Style|Fig|Format)Title|RelatedArticleNum)$/.test(c.tag))
		.map(inline)
		.join('');

/** 前文・制定文と、附則と別表。別表を文書の順に先に、附則を新しい順にあとに並べる（e-Gov の附則は、制定のときのものから古い順） */
export function parseExtras(law: EgovNode): Extra[] {
	const body = nodes(law, 'LawBody')[0];
	if (!body) return [];
	const appdx = (body.children ?? [])
		.filter((c): c is EgovNode => isNode(c) && /^Appdx/.test(c.tag))
		.map((c): Extra => ({ kind: 'appdx', title: headOf(c) || '別表', lawNum: null, blocks: blocksOf(c) }));
	const suppl = nodes(body, 'SupplProvision').map((c): Extra => ({
		kind: 'suppl',
		title: `附則${c.attr?.Extract === 'true' ? '（抄）' : ''}`,
		lawNum: c.attr?.AmendLawNum ?? null,
		blocks: blocksOf(c)
	}));
	const preamble = nodes(body, 'EnactStatement', 'Preamble');
	const before: Extra[] = preamble.length
		? [{ kind: 'preamble', title: preamble.some((c) => c.tag === 'Preamble') ? '前文' : '制定文', lawNum: null, blocks: blocksOf({ tag: 'Preamble', children: preamble.flatMap((c) => (c.tag === 'Preamble' ? (c.children ?? []) : [c])) }) }]
		: [];
	return [...before, ...appdx, ...suppl.reverse()];
}

/** 1行（readable_extras）に入れる大きさの目安（文字）。表のセルは枠の分を足して数える */
export const PART_SIZE = 15_000;
/** 1ページに出す大きさの目安。本則の長い法律のページ（特定商取引法で約9万字）より軽くする */
export const PAGE_SIZE = 30_000;

const rowSize = (row: Cell[]) => row.reduce((n, c) => n + c.text.length + 10, 0);
export const sizeOf = (blocks: Block[]) => blocks.reduce((n, b) => n + (b.kind === 'table' ? b.rows.reduce((m, r) => m + rowSize(r), 0) : b.kind === 'omitted' ? 10 : b.text.length + 10), 0);

/** 長い表を、縦につながったセルの途中でない所で分ける */
function splitTable(rows: Cell[][], max: number): Cell[][][] {
	const parts: Cell[][][] = [];
	let part: Cell[][] = [];
	let size = 0;
	let open = 0;
	for (const row of rows) {
		if (part.length && open <= 0 && size + rowSize(row) > max) {
			parts.push(part);
			[part, size] = [[], 0];
		}
		part.push(row);
		size += rowSize(row);
		open = Math.max(open, ...row.map((c) => c.rows ?? 1)) - 1;
	}
	if (part.length) parts.push(part);
	return parts;
}

/** 長い附則や別表を、いくつかに分ける。中身がなくても1つは返す */
export function splitBlocks(blocks: Block[], max = PART_SIZE): Block[][] {
	const parts: Block[][] = [];
	let part: Block[] = [];
	let size = 0;
	for (const b of blocks.flatMap((b): Block[] => (b.kind === 'table' ? splitTable(b.rows, max).map((rows, i) => ({ kind: 'table', rows, ...(i > 0 && { continued: true as const }) })) : [b]))) {
		const s = sizeOf([b]);
		if (part.length && size + s > max) {
			// 見出しだけを、前の側の最後に残さない
			const carried = part.length > 1 && part.at(-1)?.kind === 'title' ? [part.pop()!] : [];
			parts.push(part);
			[part, size] = [carried, sizeOf(carried)];
		}
		part.push(b);
		size += s;
	}
	if (part.length || !parts.length) parts.push(part);
	return parts;
}

/** 分けた行を、同じページの中でつなぎ直す（分けた表は、1つの表に戻す） */
export function joinBlocks(parts: Block[][]): Block[] {
	const out: Block[] = [];
	for (const b of parts.flat()) {
		const last = out.at(-1);
		if (b.kind === 'table' && b.continued && last?.kind === 'table') out[out.length - 1] = { ...last, rows: [...last.rows, ...b.rows] };
		else out.push(b);
	}
	return out;
}

/** 並びを、大きさの目安でページに分ける */
export function pagesOf<T extends { size: number }>(parts: T[], max = PAGE_SIZE): T[][] {
	const pages: T[][] = [];
	let size = 0;
	for (const p of parts) {
		if (!pages.length || size + p.size > max) {
			pages.push([]);
			size = 0;
		}
		pages[pages.length - 1].push(p);
		size += p.size;
	}
	return pages;
}
