// バックアップと索引の作り直しで、D1 に流す SQL を書く（Issue #202）。DB にも node: にも触れない
/** D1 の1文の上限は 100,000 バイト（https://developers.cloudflare.com/d1/platform/limits/）。これ未満にする */
export const MAX_STATEMENT_BYTES = 100_000;

const encoder = new TextEncoder();
export const byteLength = (s: string) => encoder.encode(s).length;

export const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;

const quoteText = (s: string) => `'${s.replaceAll("'", "''")}'`;

/** SQLite の値を SQL の書き方にする。DB から読んだ整数は bigint で受ける（2^53 を超える値も崩さない）。小数の値の REAL 列（1.0 など）は、列の型で REAL に戻る */
export function sqlLiteral(v: unknown): string {
	if (v === null || v === undefined) return 'NULL';
	if (typeof v === 'bigint') return v.toString();
	if (typeof v === 'number') {
		if (Number.isNaN(v)) return 'NULL';
		if (!Number.isFinite(v)) return v > 0 ? '9e999' : '-9e999';
		return String(v);
	}
	// 文字列の途中の NUL は、文の終わりと読まれないよう char(0) でつなぐ
	if (typeof v === 'string') return v.includes('\0') ? `(${v.split('\0').map(quoteText).join(' || char(0) || ')})` : quoteText(v);
	if (v instanceof Uint8Array) return `X'${Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')}'`;
	throw new Error(`SQL に書けない値です：${typeof v}`);
}

/** 大きい値を分けて置く、一時の表。使い終わったら消す */
const LARGE = 'osrippo_large_value';
/** この長さ（UTF-16）を超える文字列を分ける。UTF-8 で1文字は3バイトまで、「'」と NUL は書くと増えるので、上限より十分に小さくする */
const PIECE = 10_000;

/**
 * 1行で上限を超える行（地方税法第53条など）。大きい文字列を一時の表に分けて置き、つないで入れる。
 * 全文検索の表は、あとから文字を足せないので、UPDATE で継ぎ足さない（設計書 docs/spec/251.md）
 */
function* largeRow(head: string, row: unknown[]): Generator<string> {
	yield `DROP TABLE IF EXISTS ${LARGE};\n`;
	yield `CREATE TABLE ${LARGE} (n INTEGER PRIMARY KEY, text TEXT NOT NULL);\n`;
	let n = 0;
	const values: string[] = [];
	for (const v of row) {
		if (typeof v !== 'string' || v.length <= PIECE) {
			values.push(sqlLiteral(v));
			continue;
		}
		const pieces: string[] = [];
		for (let at = 0; at < v.length; ) {
			let end = Math.min(at + PIECE, v.length);
			// 2つで1文字の組（絵文字など）の間で切らない
			if (end < v.length && /[\uD800-\uDBFF]/.test(v[end - 1])) end--;
			yield `INSERT INTO ${LARGE} (n, text) VALUES (${++n}, ${sqlLiteral(v.slice(at, end))});\n`;
			pieces.push(`(SELECT text FROM ${LARGE} WHERE n = ${n})`);
			at = end;
		}
		values.push(pieces.join(' || '));
	}
	yield `${head}(${values.join(', ')});\n`;
	yield `DROP TABLE ${LARGE};\n`;
}

/** 行を、1文が上限未満の INSERT 文に分ける（文の終わりの ; と改行を付ける）。1行で上限を超える行は、値を分けて入れる */
export function* insertStatements(verb: string, table: string, columns: string[], rows: Iterable<unknown[]>): Generator<string> {
	const head = `${verb} ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) VALUES\n`;
	const headBytes = byteLength(head);
	let chunk: string[] = [];
	let size = headBytes;
	for (const row of rows) {
		const tuple = `(${row.map(sqlLiteral).join(', ')})`;
		const add = byteLength(tuple) + 2;
		const large = headBytes + add >= MAX_STATEMENT_BYTES;
		if (chunk.length && (large || size + add >= MAX_STATEMENT_BYTES)) {
			yield `${head}${chunk.join(',\n')};\n`;
			chunk = [];
			size = headBytes;
		}
		if (large) {
			yield* largeRow(head, row);
			continue;
		}
		chunk.push(tuple);
		size += add;
	}
	if (chunk.length) yield `${head}${chunk.join(',\n')};\n`;
}
