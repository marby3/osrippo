// Issue #203：取り込みを、ステージングと本番の D1 につなぐ（設計書 docs/spec/203.md の6・7）。本物にはつながず、手元の SQLite で代える
import { existsSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import { readableSeedStatements } from '../db/seed-readable';
import { EgovStatusError, type FetchJson } from '../egov/client';
import type { BatchDb } from '../server/law';
import { isDisconnected, syncReadable } from '../server/readable-sync';
import { drizzle } from 'drizzle-orm/d1';
import { launchAllSql, launchSeedSql } from './seed';
import { meterD1, runTask, type TaskDeps } from './target';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));
const ID = '12345678-1234-4234-8234-123456789abc';

/** 手元の SQLite を、本物の D1 と同じ形（結果に書いた行数が付く）で見せる */
function d1Of(sqlite: DatabaseSync): D1Database {
	type Stmt = { bind: (...p: unknown[]) => Stmt; all: () => Promise<unknown>; run: () => Promise<unknown>; raw: () => Promise<unknown> };
	const changes = () => Number((sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
	const make = (sql: string, params: unknown[]): Stmt => {
		const go = (arrays: boolean) => {
			const s = sqlite.prepare(sql);
			s.setReturnArrays(arrays);
			const before = changes();
			const results = s.all(...(params as []));
			return { results, success: true, meta: { rows_written: changes() - before } };
		};
		return { bind: (...p) => make(sql, p), all: async () => go(false), run: async () => go(false), raw: async () => go(true).results, first: async () => go(false).results[0] ?? null } as Stmt;
	};
	// 本物と同じく、自分の作った文だけを受け取る
	const own = new WeakSet<object>();
	const track = (s: Stmt): Stmt => {
		own.add(s);
		return Object.assign(s, { bind: ((bind) => (...p: unknown[]) => track(bind(...p)))(s.bind) });
	};
	return {
		prepare: (sql: string) => track(make(sql, [])),
		batch: async (list: Stmt[]) => {
			if (list.some((s) => !own.has(s))) throw new TypeError('D1 の文ではありません');
			sqlite.exec('BEGIN');
			try {
				const out = [];
				for (const s of list) out.push(await s.all());
				sqlite.exec('COMMIT');
				return out;
			} catch (e) {
				sqlite.exec('ROLLBACK');
				throw e;
			}
		}
	} as unknown as D1Database;
}

let sqlite: DatabaseSync;
let opened: { options: Record<string, unknown>; config: Record<string, unknown> | null; path: string | null }[];
let lines: string[];
let disposed: number;
beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	sqlite = openMemoryDb().sqlite;
	for (const s of seedStatements(TARGET_LAWS, fixture)) sqlite.exec(s);
	opened = [];
	lines = [];
	disposed = 0;
});

const CONFIG = (id = ID) => ({ compatibility_date: '2026-10-30', env: { staging: { d1_databases: [{ binding: 'DB', database_name: 'st', database_id: 'ca1c0d81-d4ea-4b62-a31e-58048ac622c6' }] }, production: { d1_databases: [{ binding: 'DB', database_name: 'pr', database_id: id }] } } });
const deps = (over: Partial<TaskDeps> = {}): TaskDeps => ({
	config: CONFIG(),
	commit: { id: 'abc1234', clean: true },
	onInterrupt: () => () => {},
	batch: undefined,
	print: (line) => void lines.push(line),
	now: () => 0,
	open: async (options) => {
		const path = (options.configPath as string | undefined) ?? null;
		opened.push({ options, path, config: path ? JSON.parse(readFileSync(path, 'utf8')) : null });
		return { env: { DB: d1Of(sqlite) }, dispose: async () => void disposed++ };
	},
	...over
});
const REMOTE = ['--env', 'production', '--remote'];
/** 呼ばれたかどうかと、DB を1行変える仕事 */
const work = () => vi.fn(async (db: BatchDb) => (await db.run("INSERT INTO topics (name, created_at) VALUES ('x', 0)" as never), true));
const shown = () => lines.join('\n');
const wordOf = () => /--confirm (production-[0-9a-f]{8})/.exec(shown())?.[1];

test('引数の間違いは、どこにもつながずに終了コード2', async () => {
	for (const args of [['--remote'], ['--env', 'staging'], ['--env', 'honban', '--remote'], [...REMOTE, '--persist-to', 'x'], ['--confirm', 'x'], ['--env', 'staging', '--remote', '--confirm', 'x'], ['--limit', '0'], ['--limit', 'x'], ['--nani']]) {
		const run = work();
		expect(await runTask('sync:readable', args, deps(), run), args.join(' ')).toBe(2);
		expect(run).not.toHaveBeenCalled();
	}
	// 数を区切れるのは、読める法律だけ
	expect(await runTask('sync:laws', ['--limit', '3'], deps(), work())).toBe(2);
	expect(opened).toEqual([]);
});

test('引数がなければ、いままでどおり手元の D1 につなぐ', async () => {
	expect(await runTask('sync:laws', [], deps(), work())).toBe(0);
	expect(await runTask('sync:laws', ['--persist-to', '/x'], deps(), work())).toBe(0);
	expect(opened.map((o) => o.options)).toEqual([{ persist: true, remoteBindings: false }, { persist: { path: expect.stringMatching(/x.v3$/) }, remoteBindings: false }]);
	expect(disposed).toBe(2);
});

test('--env --remote は、その環境の D1 だけを書いた一時の設定でつなぎ、終わったら（失敗しても）消す', async () => {
	expect(await runTask('sync:laws', ['--env', 'staging', '--remote'], deps(), work())).toBe(0);
	expect(opened[0].config).toEqual({ name: 'osrippo-torikomi', compatibility_date: '2026-10-30', d1_databases: [{ binding: 'DB', database_name: 'st', database_id: 'ca1c0d81-d4ea-4b62-a31e-58048ac622c6', remote: true }] });
	// 手元の .dev.vars を読まない
	expect(opened[0].options).toMatchObject({ persist: false, envFiles: [] });
	const boom = vi.fn(async () => Promise.reject(new Error('x')));
	expect(await runTask('sync:laws', ['--env', 'staging', '--remote'], deps(), boom)).toBe(1);
	for (const o of opened) expect(existsSync(o.path!)).toBe(false);
	expect(disposed).toBe(2);
});

test('本番は、確認の言葉がなければ、することを書き出すだけで何も変えず、終了コード3', async () => {
	const run = work();
	const before = JSON.stringify(sqlite.prepare('SELECT * FROM topics').all());
	expect(await runTask('sync:laws', REMOTE, deps(), run)).toBe(3);
	expect(run).not.toHaveBeenCalled();
	expect(JSON.stringify(sqlite.prepare('SELECT * FROM topics').all())).toBe(before);
	for (const word of ['本番', 'sync:laws', ID, 'abc1234', '対象3法 3本']) expect(shown()).toContain(word);
	const word = wordOf()!;
	expect(word).toBeDefined();
	// 違う言葉では動かない
	expect(await runTask('sync:laws', [...REMOTE, '--confirm', 'production-00000000'], deps(), run)).toBe(3);
	expect(run).not.toHaveBeenCalled();
	expect(await runTask('sync:laws', [...REMOTE, '--confirm', word], deps(), run)).toBe(0);
	expect(run).toHaveBeenCalledTimes(1);
});

test('確認の言葉は、コード、つなぐ先、DB の状態、する仕事のどれかが変わると使えなくなる', async () => {
	await runTask('sync:laws', REMOTE, deps(), work());
	const word = wordOf()!;
	const again = (over: Partial<TaskDeps>, task: 'sync:laws' | 'sync:readable' = 'sync:laws') => runTask(task, [...REMOTE, '--confirm', word], deps(over), work());
	expect(await again({ commit: { id: 'abc1235', clean: true } })).toBe(3);
	expect(await again({ config: CONFIG('22345678-1234-4234-8234-123456789abc') })).toBe(3);
	expect(await again({}, 'sync:readable')).toBe(3);
	sqlite.exec("INSERT INTO readable_laws (id, title, law_num, law_type, promulgation_date, revision_id, updated) VALUES ('x', 'x', 'x', 'Act', 'x', 'x', 'x')");
	expect(await again({})).toBe(3);
});

test('自宅サーバーの印があれば、毎日の同期の2つだけは確認の言葉なしで動く', async () => {
	expect(await runTask('sync:laws', REMOTE, deps({ batch: '1' }), work())).toBe(0);
	expect(await runTask('sync:readable', REMOTE, deps({ batch: '1' }), work())).toBe(0);
	expect(await runTask('backfill:law-refs', REMOTE, deps({ batch: '1' }), work())).toBe(3);
	expect(await runTask('sync:laws', REMOTE, deps({ batch: 'true' }), work())).toBe(3);
});

test('仮の D1 の ID では、つながずに止まる。対象3法のない D1 では、取り込まずに止まる', async () => {
	const run = work();
	expect(await runTask('sync:laws', REMOTE, deps({ config: CONFIG('00000000-0000-0000-0000-000000000000') }), run)).toBe(1);
	expect(opened).toEqual([]);
	sqlite = openMemoryDb().sqlite;
	for (const env of ['staging', 'production']) expect(await runTask('sync:readable', ['--env', env, '--remote'], deps({ batch: '1' }), run)).toBe(1);
	expect(run).not.toHaveBeenCalled();
	expect(shown()).toContain('launch:seed');
});

test('書いた行数と秒数を出す。1日の上限（無料は10万行）に近づいたら、1回だけ知らせる', async () => {
	let t = 0;
	const writer = async (db: BatchDb) => {
		for (let i = 0; i < 4; i++) {
			await db.batch([db.run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 30000) INSERT INTO topics (name, created_at) SELECT 'n' || ${i} || '-' || i, 0 FROM n` as never)] as never);
		}
		return true;
	};
	expect(await runTask('sync:laws', ['--env', 'staging', '--remote'], deps({ now: () => (t += 1500) }), writer)).toBe(0);
	expect(shown()).toMatch(/書いた行 120,000行、\d+秒/);
	expect(lines.filter((l) => l.includes('10万行'))).toHaveLength(1);
	// 手元では知らせない
	lines = [];
	sqlite.exec('DELETE FROM topics WHERE id > 1');
	await runTask('sync:laws', [], deps(), writer);
	expect(shown()).not.toContain('10万行');
});

/** 読める法律の取り込みを、本物の D1 と同じ形の上で流す */
const egov = (fail: (url: string) => boolean = () => false): { fetchJson: FetchJson; bodies: string[] } => {
	const bodies: string[] = [];
	return {
		bodies,
		fetchJson: async (url) => {
			const u = new URL(url);
			const type = u.searchParams.get('law_type');
			if (u.pathname.endsWith('/laws')) return fixture(`laws_list_${type!.toLowerCase()}`);
			if (fail(url)) throw new Error('読めない');
			bodies.push(url);
			return fixture(`law_data_${decodeURIComponent(/\/law_data\/([^/]+)$/.exec(u.pathname)![1])}`);
		}
	};
};
const readable = (e: { fetchJson: FetchJson }) => (db: BatchDb, ctx: { report: Parameters<typeof syncReadable>[3] }) => syncReadable(db, e.fetchJson, async () => undefined, ctx.report).then((r) => !r.failed.length);
const counts = () => sqlite.prepare('SELECT id, article_count AS n FROM readable_laws ORDER BY id').all().map((r) => ({ ...r }));

test('途中で区切っても、もう一度流すと続きから進み、一度に流したときと同じになる', async () => {
	const whole = openMemoryDb().sqlite;
	for (const s of seedStatements(TARGET_LAWS, fixture)) whole.exec(s);
	await syncReadable(drizzle(d1Of(whole)) as unknown as BatchDb, egov().fetchJson, async () => undefined);

	const first = egov();
	expect(await runTask('sync:readable', [...STAGING, '--limit', '1'], deps(), readable(first))).toBe(0);
	expect(first.bodies).toHaveLength(1);
	// 読める法律2本と、附則と別表だけを読む、遊べる法律2本
	expect(shown()).toMatch(/1 \/ 4本/);
	expect(shown()).toContain('もう一度流す');
	const second = egov();
	expect(await runTask('sync:readable', STAGING, deps(), readable(second))).toBe(0);
	// 済んだ法律は読み直さない
	expect(second.bodies).toHaveLength(3);
	expect(second.bodies).not.toContain(first.bodies[0]);
	expect(counts()).toEqual(whole.prepare('SELECT id, article_count AS n FROM readable_laws ORDER BY id').all().map((r) => ({ ...r })));
	const n = (db: DatabaseSync) => db.prepare("SELECT (SELECT count(*) FROM readable_articles) AS a, (SELECT count(*) FROM readable_search WHERE readable_search MATCH '\"次の各号\"') AS s").get();
	expect({ ...n(sqlite) }).toEqual({ ...n(whole) });
});

/** 法律の一覧に、同じ形の法律を足す。bad の法律と、down のあいだは、本文を読めない */
function manyLaws(ids: string[], bad: (id: string) => boolean, down: () => boolean = () => false) {
	const base = egov();
	const tried: string[] = [];
	const fetchJson: FetchJson = async (url) => {
		if (!url.includes('/law_data/')) {
			const l = (await base.fetchJson(url)) as { total_count: number; count: number; laws: { law_info: { law_id: string } }[] };
			if (!url.includes('law_type=Act')) return l;
			const kenpo = JSON.stringify(((await base.fetchJson(url.replace('law_type=Act', 'law_type=Constitution'))) as typeof l).laws[0]);
			const extra = ids.map((id) => {
				const law = JSON.parse(kenpo.replaceAll('321CONSTITUTION', id));
				law.law_info = { ...law.law_info, law_type: 'Act', law_num: id };
				law.revision_info = { ...law.revision_info, law_type: 'Act' };
				return law;
			});
			return { ...l, total_count: l.total_count + extra.length, count: l.count + extra.length, laws: [...extra, ...l.laws] };
		}
		const id = decodeURIComponent(/\/law_data\/([^/_]+)/.exec(url)![1]);
		tried.push(id);
		if (down()) throw new EgovStatusError(503, url);
		if (bad(id)) throw new Error('本文の形が違います');
		if (!ids.includes(id)) return base.fetchJson(url);
		return JSON.parse(JSON.stringify(await base.fetchJson(url.replace(id, '321CONSTITUTION'))).replaceAll('321CONSTITUTION', id));
	};
	return { fetchJson, tried };
}
const idsOf = (n: number, head = 9) => Array.from({ length: n }, (_, i) => `${head}${String(i).padStart(2, '0')}AC0000000001`);
const STAGING = ['--env', 'staging', '--remote'];
const silent = async (db: BatchDb, e: { fetchJson: FetchJson }, ctx: { report: Parameters<typeof syncReadable>[3] }) => {
	const r = await syncReadable(db, e.fetchJson, async () => undefined, ctx.report);
	return { ok: !r.failed.length, r };
};

test('この回で1本も成功しないまま5本失敗したら、残りを待たずに止まる', async () => {
	const e = manyLaws(idsOf(30), () => false, () => true);
	expect(await runTask('sync:readable', STAGING, deps(), async (db, ctx) => (await silent(db, e, ctx)).ok)).toBe(1);
	// 503 は、1本につき1回だけやり直す
	expect(new Set(e.tried).size).toBe(5);
	expect(shown()).toContain('1本も成功しないまま');
});

test('一部が読めないまま途中で止まっても、流し直すと、まだ試していない法律が読まれる', async () => {
	const ids = idsOf(40);
	// 一覧の先頭の8本は、ずっと読めない
	const bad = new Set(ids.slice(0, 8));
	const go = (e: ReturnType<typeof manyLaws>, more: string[] = []) => runTask('sync:readable', [...STAGING, ...more], deps(), async (db, ctx) => (await silent(db, e, ctx)).ok);
	// はじめの回：先頭が読めなくても、つながってはいるので進む。10本で区切る
	const first = manyLaws(ids, (id) => bad.has(id));
	await go(first, ['--limit', '10']);
	expect(first.tried).toHaveLength(10);
	// 流し直す：行は全部あって条がないので、失敗した法律と、まだ試していない法律が混ざる
	const again = manyLaws(ids, (id) => bad.has(id));
	expect(await go(again)).toBe(1);
	// 残りの読める法律40本と、附則と別表だけを読む、遊べる法律2本
	expect(again.tried).toHaveLength(42);
	expect(counts().filter((c) => c.n === null && !(TARGET_LAWS as string[]).includes(String(c.id))).map((c) => c.id)).toEqual([...bad].sort());
});

test('つながらない失敗だけを見分ける', () => {
	const timeout = Object.assign(new Error('x'), { name: 'TimeoutError' });
	const d1 = (message: string) => Object.assign(new Error('Failed query: insert …'), { query: 'x', cause: new Error(message) });
	for (const e of [new EgovStatusError(503, 'u'), new EgovStatusError(429, 'u'), timeout, new TypeError('fetch failed'), d1('D1_ERROR: D1 DB is overloaded. Requests queued for too long.'), d1('D1_ERROR: Network connection lost.'), Object.assign(new Error('x'), { cause: Object.assign(new Error('y'), { code: 'ECONNRESET' }) })]) expect(isDisconnected(e), String(e)).toBe(true);
	const loop = new Error('x');
	loop.cause = loop;
	for (const e of [new EgovStatusError(404, 'u'), new Error('本文の形が違います'), new SyntaxError('x'), new TypeError('x is not a function'), d1('D1_ERROR: UNIQUE constraint failed: a.b: SQLITE_CONSTRAINT'), loop, null, 'x']) expect(isDisconnected(e), String(e)).toBe(false);
});

test('ずっと読めない法律があっても、その先へ進む。次の回は後回しにして、新しい法律を先に読む', async () => {
	const ids = idsOf(30);
	// 一覧の先頭の6本だけ、ずっと読めない
	const bad = new Set(ids.slice(0, 6));
	const seen: string[][] = [];
	const go = (e: ReturnType<typeof manyLaws>) =>
		runTask('sync:readable', STAGING, deps(), async (db, ctx) => {
			const { ok, r } = await silent(db, e, ctx);
			seen.push(r.failed);
			return ok;
		});
	const good = manyLaws(ids.slice(6), () => false);
	expect(await go(good)).toBe(0);
	// 読めない6本と、新しい3本が一覧に入る。6本は行があって条がないので、後回しになる
	const later = manyLaws([...ids, ...idsOf(3, 8)], (id) => bad.has(id));
	sqlite.exec(`INSERT INTO readable_laws (id, title, law_num, law_type, promulgation_date, revision_id, updated) VALUES ${[...bad].map((id) => `('${id}', 'x', '${id}', 'Act', 'x', 'x', 'x')`).join(', ')}`);
	expect(await go(later)).toBe(1);
	expect(later.tried.slice(0, 3)).toEqual(idsOf(3, 8));
	expect(later.tried).toHaveLength(9);
	expect(seen[1].sort()).toEqual([...bad].sort());
	// 失敗だけが残った回：全部を試してから、終了コード1
	const only = manyLaws([...ids, ...idsOf(3, 8)], (id) => bad.has(id));
	lines = [];
	expect(await go(only)).toBe(1);
	expect(only.tried).toHaveLength(6);
	expect(shown()).not.toContain('続きから進みます');
});

test('対象3法が欠けた D1 では、取り込まずに止まる（欠けた法律を、読める法律として入れない）', async () => {
	for (const some of [[], TARGET_LAWS.slice(0, 1), TARGET_LAWS.slice(0, 2)]) {
		sqlite = openMemoryDb().sqlite;
		for (const s of seedStatements(some, fixture)) sqlite.exec(s);
		const run = work();
		expect(await runTask('sync:readable', STAGING, deps(), run), String(some.length)).toBe(1);
		expect(run).not.toHaveBeenCalled();
	}
	expect(shown()).toContain('launch:seed');
});

test('seed.sql か zenbu.sql が途中で切れた D1 では、取り込まずに止まる（どの文の前で切れても）', async () => {
	const local = openMemoryDb().sqlite;
	for (const s of [...seedStatements(TARGET_LAWS, fixture), ...(await readableSeedStatements(TARGET_LAWS, fixture))]) local.exec(s);
	for (const sql of [launchSeedSql(fixture), (await launchAllSql(local)).sql]) {
		const statements = sql.split(/;\n/).filter((s) => s.trim());
		// 1文目は、空の DB かの確かめ
		for (const cut of [2, 3, Math.floor(statements.length / 2), statements.length - 1]) {
			sqlite = openMemoryDb().sqlite;
			for (const s of statements.slice(0, cut)) sqlite.exec(s);
			const run = work();
			expect(await runTask('sync:laws', STAGING, deps(), run), `${cut} / ${statements.length}`).toBe(1);
			expect(run).not.toHaveBeenCalled();
		}
		expect(shown()).toContain('途中で止まって');
		sqlite = openMemoryDb().sqlite;
		for (const s of statements) sqlite.exec(s);
		expect(await runTask('sync:laws', STAGING, deps(), work())).toBe(0);
	}
}, 60_000);

test('ステージングと本番の D1 の ID が同じなら、どちらの向きでもつながない', async () => {
	const config = CONFIG();
	config.env.staging.d1_databases[0].database_id = ID;
	for (const args of [STAGING, REMOTE]) expect(await runTask('sync:laws', args, deps({ config }), work())).toBe(1);
	expect(opened).toEqual([]);
	expect(shown()).toContain('同じ');
});

test('コミットしていない変更があるか、コミットが分からなければ、本番には流せない（言葉がコードの変化を見つけられないため）', async () => {
	await runTask('sync:laws', REMOTE, deps(), work());
	const word = wordOf()!;
	opened = [];
	for (const commit of [{ id: 'abc1234', clean: false }, null]) {
		const run = work();
		expect(await runTask('sync:laws', REMOTE, deps({ commit }), run)).toBe(1);
		expect(await runTask('sync:laws', [...REMOTE, '--confirm', word], deps({ commit }), run)).toBe(1);
		expect(run).not.toHaveBeenCalled();
		// ステージングと、自宅サーバーの毎日の同期は止めない
		expect(await runTask('sync:laws', STAGING, deps({ commit }), work())).toBe(0);
		expect(await runTask('sync:laws', REMOTE, deps({ commit, batch: '1' }), work())).toBe(0);
	}
});

test('本数の区切りも、確認の言葉に入る', async () => {
	await runTask('sync:readable', [...REMOTE, '--limit', '5'], deps(), work());
	const word = wordOf()!;
	const run = work();
	expect(await runTask('sync:readable', [...REMOTE, '--confirm', word], deps(), run)).toBe(3);
	expect(await runTask('sync:readable', [...REMOTE, '--limit', '6', '--confirm', word], deps(), run)).toBe(3);
	expect(run).not.toHaveBeenCalled();
	expect(await runTask('sync:readable', [...REMOTE, '--limit', '5', '--confirm', word], deps(), run)).toBe(0);
});

test('例外で終わっても、書いた行数と秒数、続きから流せることを出す', async () => {
	const boom = async (db: BatchDb) => {
		await db.run("INSERT INTO topics (name, created_at) VALUES ('x', 0)" as never);
		throw new Error('切れた');
	};
	expect(await runTask('sync:laws', STAGING, deps(), boom)).toBe(1);
	expect(shown()).toContain('切れた');
	expect(shown()).toMatch(/書いた行 1行、\d+秒/);
	expect(shown()).toContain('もう一度流す');
});

test('Ctrl+C で止めても、一時の設定を消し、書いた行数を出す', async () => {
	let interrupt = () => {};
	let removed = 0;
	const onInterrupt = (fn: () => void) => ((interrupt = fn), () => void removed++);
	await runTask('sync:laws', STAGING, deps({ onInterrupt }), async () => {
		expect(existsSync(opened[0].path!)).toBe(true);
		interrupt();
		expect(existsSync(opened[0].path!)).toBe(false);
		return true;
	});
	expect(shown()).toMatch(/書いた行 0行/);
	// ふつうに終われば、見張りを外す
	expect(removed).toBe(1);
});

test('残りの見込みは、一覧を読む時間を除いた1本あたりの秒数から出す', async () => {
	let t = 0;
	await runTask('sync:readable', STAGING, deps({ now: () => t }), async (_, { report }) => {
		// 一覧と、法律の行を書くのに60秒。そのあとは1本2秒
		t = 60_000;
		for (let done = 1; done <= 5; done++) {
			t += 2000;
			report({ ok: true, disconnected: false, done, total: 605 });
		}
		return true;
	});
	expect(lines.filter((l) => l.includes('見込み'))).toEqual(['残りの見込み：約20分（1本 2.0秒）']);
});

test('取り込みが済んだ DB で、条の数を空にした法律だけを読み直す（docs/launch.md の B3 の試し）', async () => {
	await runTask('sync:readable', STAGING, deps(), readable(egov()));
	const [sql] = /UPDATE readable_laws SET article_count = NULL[^"]+/.exec(readFileSync(new URL('../../../docs/launch.md', import.meta.url), 'utf8'))!;
	sqlite.exec(sql.replace('LIMIT 5', 'LIMIT 1'));
	const again = egov();
	expect(await runTask('sync:readable', STAGING, deps(), readable(again))).toBe(0);
	expect(again.bodies).toHaveLength(1);
});

test('行数を数える D1 は、batch に元の文を渡す', async () => {
	const metered = meterD1(d1Of(sqlite), () => {});
	const s = metered.db.prepare('INSERT INTO topics (name, created_at) VALUES (?, 0)');
	await metered.db.batch([s.bind('a'), s.bind('b')]);
	await s.bind('c').run();
	expect(metered.written()).toBe(3);
});
