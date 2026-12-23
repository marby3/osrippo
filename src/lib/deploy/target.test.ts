// Issue #203：取り込みを、ステージングと本番の D1 につなぐ（設計書 docs/spec/203.md の6・7）。本物にはつながず、手元の SQLite で代える
import { existsSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { seedStatements } from '../db/seed';
import type { FetchJson } from '../egov/client';
import type { BatchDb } from '../server/law';
import { syncReadable } from '../server/readable-sync';
import { drizzle } from 'drizzle-orm/d1';
import { meterD1, runTask, type TaskDeps } from './target';

const SHOHISHA = '412AC0000000061';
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
	for (const s of seedStatements([SHOHISHA], fixture)) sqlite.exec(s);
	opened = [];
	lines = [];
	disposed = 0;
});

const CONFIG = (id = ID) => ({ compatibility_date: '2026-10-30', env: { staging: { d1_databases: [{ binding: 'DB', database_name: 'st', database_id: 'ca1c0d81-d4ea-4b62-a31e-58048ac622c6' }] }, production: { d1_databases: [{ binding: 'DB', database_name: 'pr', database_id: id }] } } });
const deps = (over: Partial<TaskDeps> = {}): TaskDeps => ({
	config: CONFIG(),
	commit: 'abc1234',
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
	for (const word of ['本番', 'sync:laws', ID, 'abc1234', '遊べる法律 1本']) expect(shown()).toContain(word);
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
	expect(await again({ commit: 'abc1235' })).toBe(3);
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
	for (const s of seedStatements([SHOHISHA], fixture)) whole.exec(s);
	await syncReadable(drizzle(d1Of(whole)) as unknown as BatchDb, egov().fetchJson, async () => undefined);

	const STAGING = ['--env', 'staging', '--remote'];
	const first = egov();
	expect(await runTask('sync:readable', [...STAGING, '--limit', '1'], deps(), readable(first))).toBe(0);
	expect(first.bodies).toHaveLength(1);
	expect(shown()).toMatch(/1 \/ 3本/);
	expect(shown()).toContain('もう一度流す');
	const second = egov();
	expect(await runTask('sync:readable', STAGING, deps(), readable(second))).toBe(0);
	// 済んだ法律は読み直さない
	expect(second.bodies).toHaveLength(2);
	expect(second.bodies).not.toContain(first.bodies[0]);
	expect(counts()).toEqual(whole.prepare('SELECT id, article_count AS n FROM readable_laws ORDER BY id').all().map((r) => ({ ...r })));
	const n = (db: DatabaseSync) => db.prepare("SELECT (SELECT count(*) FROM readable_articles) AS a, (SELECT count(*) FROM readable_search WHERE readable_search MATCH '\"次の各号\"') AS s").get();
	expect({ ...n(sqlite) }).toEqual({ ...n(whole) });
});

test('続けて失敗したら、残りを待たずに止まる（つながらないまま、2,000本を試さない）', async () => {
	const e = egov(() => true);
	const list = e.fetchJson;
	const tried: string[] = [];
	const many: FetchJson = async (url) => {
		if (!url.includes('/law_data/')) {
			const l = (await list(url)) as { total_count: number; count: number; laws: Record<string, Record<string, unknown>>[] };
			if (!url.includes('law_type=Act')) return l;
			const base = l.laws[0];
			const extra = Array.from({ length: 20 }, (_, i) => JSON.parse(JSON.stringify(base).replaceAll(String(base.law_info.law_id), `9${String(i).padStart(2, '0')}AC0000000001`)));
			return { ...l, total_count: l.total_count + 20, count: l.count + 20, laws: [...l.laws, ...extra] };
		}
		tried.push(url);
		return list(url);
	};
	expect(await runTask('sync:readable', ['--env', 'staging', '--remote'], deps(), readable({ fetchJson: many }))).toBe(1);
	expect(tried.length).toBeLessThanOrEqual(5);
	expect(shown()).toContain('続けて失敗');
});

test('行数を数える D1 は、batch に元の文を渡す', async () => {
	const metered = meterD1(d1Of(sqlite), () => {});
	const s = metered.db.prepare('INSERT INTO topics (name, created_at) VALUES (?, 0)');
	await metered.db.batch([s.bind('a'), s.bind('b')]);
	await s.bind('c').run();
	expect(metered.written()).toBe(3);
});
