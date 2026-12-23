// 失敗の記録（設計書 docs/spec/203.md の4）。Cloudflare の記録（observability）に残るので、失敗の文をそのまま書かない：
// drizzle の失敗の文には、SQL に渡した値（内部の番号、票、書いた文）が並び、全文検索の失敗の文には、探した言葉が入る。
// Worker の入口（src/worker）からも読むので、#lib と cloudflare:workers に頼らない

/** 決まった形の所だけを抜き出す。表と列の名前は残してよい */
const CONSTRAINT = /\b(?:UNIQUE|NOT NULL|CHECK|FOREIGN KEY) constraint failed(?:: \w+(?:\.\w+)?(?:, \w+\.\w+)*)?/;
/** 値を含まない、決まった形の文 */
const FIXED = /\bno such (?:table|column): \w+(?:\.\w+)?|\btoo many SQL variables\b|\bD1 DB is overloaded\b|\bNetwork connection lost\b|\bdatabase is locked\b|\bstatement too long\b|\bExceeded maximum DB size\b/;
const CODE = /\bSQLITE_[A-Z_]+\b/;
const TARGET = /\b(insert into|update|delete from|from)\s+["`]?(\w+)/i;

/** 失敗の種類だけを短い文にする。値も、失敗の文も入れない */
export function failureOf(e: unknown, depth = 0): string {
	if (!(e instanceof Error)) return '不明な失敗';
	const query = (e as { query?: unknown }).query;
	const name = typeof query === 'string' ? 'DrizzleQueryError' : /^\w{1,40}$/.test(e.name) ? e.name : 'Error';
	const target = typeof query === 'string' ? TARGET.exec(query) : null;
	// drizzle の失敗の文には値が並ぶので読まない（元の失敗は cause にある）
	const message = typeof query === 'string' ? '' : e.message;
	const own = [name, target && `${target[1].toLowerCase()} ${target[2]}`, ...[CONSTRAINT, FIXED, CODE].map((form) => form.exec(message)?.[0])];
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

const textOf = (e: Error) => [failureOf(e), placeOf(e)].filter(Boolean).join('\n');

let originals = false;
/** もとの失敗も出すか。手元の pnpm dev だけで true にする（src/hooks.server.ts） */
export const showOriginals = (on: boolean) => void (originals = on);

/** 失敗を記録する。what は、何をしていたか（コードに書いた文だけ。利用者の書いた文を入れない） */
export function logFailure(what: string, e: unknown): void {
	console.error(`${what}：${e instanceof Error ? textOf(e) : failureOf(e)}`);
	if (originals) console.error(e);
}

/**
 * Better Auth の記録（src/lib/server/auth.ts の logger）。message にも、失敗の文、送られた URL、設定の値が続くことがあるので、
 * 決まった書き出し（英字の文の、記号の前まで）だけを残す。渡された物は、失敗だけを種類にして、ほかは書かない
 */
export function logLibrary(level: string, message: unknown, ...args: unknown[]): void {
	const head = typeof message === 'string' ? (/^[A-Za-z][A-Za-z0-9_ .-]{0,79}/.exec(message)?.[0].trim() ?? '') : '';
	const what = `Better Auth（${level}）${head ? ` ${head}` : ''}`;
	const e = [message, ...args].find((a) => a instanceof Error);
	if (e) return logFailure(what, e);
	console.error(what);
	if (originals) console.error(message, ...args);
}

const GUARDED = Symbol('値を落とす console');
/** 文に drizzle の失敗が混ざっていたら、そこから後ろを落とす */
const safeArg = (a: unknown): unknown => (a instanceof Error ? textOf(a) : typeof a === 'string' ? a.replace(/Failed query:[\s\S]*/, 'Failed query（省略）') : typeof a === 'object' && a !== null ? '（省略）' : a);

/**
 * 最後の守り：console に渡された失敗と物を、値を落とした形にする。ライブラリが logger を通さず直に書く所のため
 * （Better Auth のつながりの読み出し、better-call の「# SERVER_ERROR」）。Worker の入口（src/worker/fetch.ts）でかぶせるので、pnpm dev では効かない
 */
export function guardConsole(target: Console): void {
	const marked = target as Console & { [GUARDED]?: true };
	if (marked[GUARDED]) return;
	marked[GUARDED] = true;
	for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) {
		const write = target[method].bind(target);
		target[method] = (...args: unknown[]) => write(...args.map(safeArg));
	}
}
