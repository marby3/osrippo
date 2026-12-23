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
export const LARGE_VALUE_TABLE = 'osrippo_large_value';
/** 1文に書く長さ（UTF-16）。UTF-8 で1文字は3バイトまで、「'」と NUL は書くと増えるので、上限より十分に小さくする */
const PIECE = 10_000;
/** 大きい行では、これより長い文字列を一時の表に置く（小さい値がたくさんあっても、最後の文が上限を超えないように） */
const KEEP = 500;

/**
 * 1行で上限を超える行（地方税法第53条など）。文字列を一時の表に少しずつ書き足し、最後にそこから入れる。
 * つなぐのを1文に1回だけにするのは、D1 が式の深さにも上限を持つため。
 * 入れる先に直に書き足さないのは、全文検索の表が、あとから文字を足せないため（設計書 docs/spec/251.md）
 */
function* largeRow(table: string, head: string, row: unknown[]): Generator<string> {
	yield `DROP TABLE IF EXISTS ${LARGE_VALUE_TABLE};\n`;
	yield `CREATE TABLE ${LARGE_VALUE_TABLE} (n INTEGER PRIMARY KEY, text TEXT NOT NULL);\n`;
	const values: string[] = [];
	for (const [n, v] of row.entries()) {
		if (typeof v !== 'string' || v.length <= KEEP) {
			values.push(sqlLiteral(v));
			continue;
		}
		for (let at = 0; at < v.length; ) {
			let end = Math.min(at + PIECE, v.length);
			// 2つで1文字の組（絵文字など）の間で切らない
			if (end < v.length && /[\uD800-\uDBFF]/.test(v[end - 1])) end--;
			const piece = sqlLiteral(v.slice(at, end));
			yield at === 0 ? `INSERT INTO ${LARGE_VALUE_TABLE} (n, text) VALUES (${n}, ${piece});\n` : `UPDATE ${LARGE_VALUE_TABLE} SET text = text || ${piece} WHERE n = ${n};\n`;
			at = end;
		}
		values.push(`(SELECT text FROM ${LARGE_VALUE_TABLE} WHERE n = ${n})`);
	}
	const last = `${head}(${values.join(', ')});\n`;
	if (byteLength(last) >= MAX_STATEMENT_BYTES) throw new Error(`${table} の1行が ${MAX_STATEMENT_BYTES} バイトを超えています`);
	yield last;
	yield `DROP TABLE ${LARGE_VALUE_TABLE};\n`;
}

/** 行を、1文が上限未満の INSERT 文に分ける（文の終わりの ; と改行を付ける）。1行で上限を超える行は、値を分けて入れる。それでも超えたら例外 */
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
			yield* largeRow(table, head, row);
			continue;
		}
		chunk.push(tuple);
		size += add;
	}
	if (chunk.length) yield `${head}${chunk.join(',\n')};\n`;
}
