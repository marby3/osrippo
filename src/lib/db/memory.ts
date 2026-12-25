// テスト用：マイグレーションを当てた node:sqlite のメモリ上の DB と、その上の Drizzle（本体の Db と同じ型）
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import type { BatchDb } from '../server/law';

export type MemoryDb = BatchDb;

const D1_MAX_PARAMS = 100;

export function openMemoryDb() {
	const root = new URL('../../../', import.meta.url);
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec('PRAGMA foreign_keys = ON');
	const migrations = new URL('drizzle/', root);
	for (const f of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
		sqlite.exec(readFileSync(new URL(f, migrations), 'utf8'));
	}
	const run = (sql: string, params: unknown[], method: string) => {
		// D1 と同じく、1つの文に入れられる値は100まで
		if (params.length > D1_MAX_PARAMS) throw new Error(`D1 の値の数の上限（${D1_MAX_PARAMS}）を超えています: ${params.length}`);
		const stmt = sqlite.prepare(sql);
		stmt.setReturnArrays(true);
		if (method === 'run') return stmt.run(...(params as [])), { rows: [] };
		if (method === 'get') return { rows: stmt.get(...(params as [])) as unknown as unknown[] };
		return { rows: stmt.all(...(params as [])) as unknown as unknown[][] };
	};
	const db: BatchDb = drizzle(
		async (sql, params, method) => run(sql, params, method),
		// D1 の batch と同じく、1つのトランザクションで流す
		async (queries) => {
			sqlite.exec('BEGIN');
			try {
				const results = queries.map((q) => run(q.sql, q.params, q.method));
				sqlite.exec('COMMIT');
				return results;
			} catch (e) {
				sqlite.exec('ROLLBACK');
				throw e;
			}
		}
	) as unknown as BatchDb;
	return { sqlite, db };
}

/** 手元の SQLite を D1 の形で見せる（drizzle-orm/d1 が使う分だけ） */
export function d1Of(sqlite: DatabaseSync) {
	const statement = (sql: string, params: unknown[]) => {
		const rows = (arrays: boolean) => {
			const s = sqlite.prepare(sql);
			s.setReturnArrays(arrays);
			return s.all(...(params as []));
		};
		return { bind: (...p: unknown[]) => statement(sql, p), all: async () => ({ results: rows(false) }), raw: async () => rows(true), run: async () => ({ results: rows(false), success: true, meta: {} }) };
	};
	return { prepare: (sql: string) => statement(sql, []), batch: async (list: { all: () => Promise<unknown> }[]) => Promise.all(list.map((s) => s.all())) };
}
