// src/params.ts から Node がそのまま読むので、ほかのファイルを実行時に読み込まない
import type { Heading } from './parse';

// 条文を画面に出すための小さな決まり。DB にも画面にも触れない

/** 時点を指定した条文が取れるのはこの日から。これ以前（当日を含む）で最新の版を起点にする（設計書 docs/spec/8.md 決定5） */
export const BASELINE_DATE = '2017-04-01';

/** e-Gov の Num の並び順：`_` で区切り、左から数値で比べ、同じなら短いほうが先（設計書「num と並び順」）。範囲（`29:31`）は始まりで比べる */
export function compareNum(a: string, b: string): number {
	const x = a.split(':')[0].split('_').map(Number);
	const y = b.split(':')[0].split('_').map(Number);
	for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
	return x.length - y.length;
}

/** まとめて削除された条の番号（`29:31`）か。中身は「削除」だけ（設計書 docs/spec/251.md） */
export const isNumRange = (num: string) => num.includes(':');

/** 範囲の番号（`29:31`、`42_7:42_8`、`9:11_2`）に、その番号が入るか。もう1段深い番号（`29:31` の `30_2`）は、あとから足せるように入れない */
export function rangeCovers(range: string, num: string): boolean {
	const [start, end] = range.split(':');
	if (!end || compareNum(num, start) < 0 || compareNum(num, end) > 0) return false;
	const above = (n: string) => n.split('_').slice(0, -1).join('_');
	return num.split('_').length <= start.split('_').length || above(num) === above(end);
}

/** まとめて削除された条や号の番号（"29:31"）の名前。e-Gov の題名と同じく、続いた2つは「A及びB」、ほかは「AからBまで」 */
export function rangeLabel(num: string, label: (n: string) => string): string {
	const [start, end] = num.split(':');
	const next = start.replace(/\d+$/, (n) => String(Number(n) + 1));
	return next === end ? `${label(start)}及び${label(end)}` : `${label(start)}から${label(end)}まで`;
}

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function kanji(n: number): string {
	if (n >= 1000) return String(n);
	const h = Math.floor(n / 100);
	const t = Math.floor((n % 100) / 10);
	const o = n % 10;
	return (h ? (h > 1 ? DIGITS[h] : '') + '百' : '') + (t ? (t > 1 ? DIGITS[t] : '') + '十' : '') + DIGITS[o];
}

/** 号の番号 "12_2" → "十二の二"。まとめて削除された号の "3:4" → "三及び四"、"10:15" → "十から十五まで" */
export function itemLabel(num: string): string {
	if (isNumRange(num)) return rangeLabel(num, itemLabel);
	return num.split('_').map((n) => kanji(Number(n))).join('の');
}

/** その時刻の日本時間の日付（YYYY-MM-DD） */
export function tokyoDate(ms: number): string {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date(ms));
}

/** from（YYYY-MM-DD）から today（YYYY-MM-DD）までの満年数 */
export function fullYears(from: string, today: string): number {
	const years = Number(today.slice(0, 4)) - Number(from.slice(0, 4));
	return today.slice(5) < from.slice(5) ? years - 1 : years;
}

type ParagraphTree = { num: string; text: string; items: { num: string; text: string }[] };

/**
 * 条の本文の文字列：項（2項からは番号付き）、号（漢数字付き）を行に分けてつなげる。
 * 法案の「変更後の条文」の欄も同じ形で、読み取りは parseArticleBody（domain/bills.ts）
 */
export function articleBodyText(paragraphs: ParagraphTree[]): string {
	return paragraphs
		.flatMap((p, i) => [i > 0 ? `${p.num}　${p.text}` : p.text, ...p.items.map((item) => `${itemLabel(item.num)}　${item.text}`)])
		.join('\n');
}

/**
 * まだ描いていない条の代わりに、読み上げへ渡す文：条の名前、見出し、本文（Issue #272。base.css の .lazy）。
 * numbered は LawParagraphs.svelte と同じ。before と after は、本文の前と後に出す印（IF法律のページ）
 */
export function spokenArticle(
	article: { label: string; caption: string; paragraphs: ParagraphTree[] },
	{ numbered = false, before = '', after = '' }: { numbered?: boolean; before?: string; after?: string } = {}
): string {
	const first = numbered && article.paragraphs.length > 1 ? `${article.paragraphs[0].num}　` : '';
	return [`${article.label}${article.caption}`, before, first + articleBodyText(article.paragraphs), after].filter(Boolean).join(' ').replace(/\n/g, ' ');
}

/** 比べるときの条の文字列：見出しと、条の本文 */
export function articleText(article: { caption: string; paragraphs: ParagraphTree[] }): string {
	// 項のない条（取り込みでは出ない）でも前と同じ文字列にする
	return article.paragraphs.length ? `${article.caption}\n${articleBodyText(article.paragraphs)}` : article.caption;
}

type HeadingTree = Pick<Heading, 'title' | 'articles'> & { children: HeadingTree[] };

/** 条の num → その条が属する見出しの題名（上から）。木の外の条は入らない */
export function headingPaths(tree: HeadingTree[]): Map<string, string[]> {
	const paths = new Map<string, string[]>();
	const walk = (nodes: HeadingTree[], above: string[]) => {
		for (const h of nodes) {
			const path = [...above, h.title];
			for (const num of h.articles) paths.set(num, path);
			walk(h.children, path);
		}
	};
	walk(tree, []);
	return paths;
}

/** 目次：見出しごとに、その下の木を深さ優先でたどって最初の条を付ける。条のない見出しは null */
export function tableOfContents(tree: HeadingTree[]): { title: string; first: string | null; children: ReturnType<typeof tableOfContents> }[] {
	const all = (h: HeadingTree): string[] => [...h.articles, ...h.children.flatMap(all)];
	return tree.map((h) => ({
		title: h.title,
		first: all(h)[0] ?? null,
		children: tableOfContents(h.children)
	}));
}

/** 条の番号の形（e-Gov の Num：`9`、`3_2`、範囲の `29:31`）。URL の条の番号は、この形のものだけを受ける（Issue #164） */
export function isArticleNum(value: string): boolean {
	return /^\d+(?:_\d+)*(?::\d+(?:_\d+)*)?$/.test(value);
}

/** 条だけのページ（Issue #164）：並んだ条から、その条と前後の条を選ぶ。ない条なら undefined */
export function articleAround<T extends { num: string; label: string; caption: string }>(articles: T[], num: string) {
	const i = articles.findIndex((a) => a.num === num);
	if (i < 0) return undefined;
	const near = (a: T | undefined) => (a ? { num: a.num, label: a.label, caption: a.caption } : null);
	return { article: articles[i], prev: near(articles[i - 1]), next: near(articles[i + 1]) };
}

/** e-Gov法令検索の、その法律のページ（法令 ID だけなら、いま効力のある版が出る） */
export const egovLawUrl = (lawId: string) => `https://laws.e-gov.go.jp/law/${encodeURIComponent(lawId)}`;
