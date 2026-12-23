// 失敗の記録（設計書 docs/spec/203.md の4）。Cloudflare の記録（observability）に残るので、失敗の文をそのまま書かない：
// drizzle の失敗の文には、SQL に渡した値（内部の番号、票、書いた文）が並び、全文検索の失敗の文には、探した言葉が入る。
// Worker の入口（src/worker）からも読むので、#lib と cloudflare:workers に頼らない

/** 決まった形の所だけを抜き出す。表と列の名前は残してよい */
const CONSTRAINT = /\b(?:UNIQUE|NOT NULL|CHECK|FOREIGN KEY) constraint failed(?:: \w+(?:\.\w+)?(?:, \w+\.\w+)*)?/;
const CODE = /\bSQLITE_[A-Z_]+\b/;
const TARGET = /\b(insert into|update|delete from|from)\s+["`]?(\w+)/i;

/** 失敗の種類だけを短い文にする。値も、失敗の文も入れない */
export function failureOf(e: unknown, depth = 0): string {
	if (!(e instanceof Error)) return '不明な失敗';
	const query = (e as { query?: unknown }).query;
	const name = typeof query === 'string' ? 'DrizzleQueryError' : /^\w{1,40}$/.test(e.name) ? e.name : 'Error';
	const target = typeof query === 'string' ? TARGET.exec(query) : null;
	const own = [name, target && `${target[1].toLowerCase()} ${target[2]}`, CONSTRAINT.exec(typeof query === 'string' ? '' : e.message)?.[0], CODE.exec(typeof query === 'string' ? '' : e.message)?.[0]];
	// 原因は、つながっていても3段まで。まとめた失敗は、はじめの5つまで
	const causes = depth >= 3 ? [] : e instanceof AggregateError ? e.errors.slice(0, 5) : e.cause === undefined ? [] : [e.cause];
	return [own.filter(Boolean).join(' '), ...causes.map((c) => failureOf(c, depth + 1))].join(' / ');
}

/** 失敗した場所。stack の頭には失敗の文が入るので、文のあとの行だけを使う */
function placeOf(e: unknown): string {
	if (!(e instanceof Error) || !e.stack) return '';
	const from = e.message ? e.stack.indexOf(e.message) : 0;
	// 文があとから変わって見つからなければ、どこまでが文か分からないので、何も出さない
	if (from < 0) return '';
	return e.stack.slice(from + e.message.length).split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 5).join('\n');
}

/** 失敗を記録する。what は、何をしていたか（コードに書いた文だけ。利用者の書いた文を入れない） */
export function logFailure(what: string, e: unknown): void {
	console.error([`${what}：${failureOf(e)}`, placeOf(e)].filter(Boolean).join('\n'));
}
