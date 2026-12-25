// 本番の D1 に最初に入れる法律の SQL（設計書 docs/spec/203.md の7）。どちらか一方だけを流す：
// - seed.sql：対象3法だけ。読める法律は、あとで sync:readable が入れる
// - zenbu.sql：手元の D1 に取り込んでおいたものを全部（対象3法、読める法律、検索の索引）。本番の D1 につなぐ取り込みが使えないとき
import type { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { insertStatements } from '../backup/sql';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import type { Db } from '../server/law';
import { writeIndexSql } from '../server/search-index';
import { ToolError } from './out';

/** 1行でもあれば、空の DB ではない */
const EMPTY_TABLES = ['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'search_bigram', 'committee_laws', 'readable_laws', 'readable_articles', 'bills'];

/**
 * 空でない DB では、1文目が失敗して止まる：id などに NULL を入れようとして、NOT NULL の決まりに当たる（空なら0行の INSERT で、何も起きない）。
 * SQL には「条件に合わなければ止める」文がないため。流し直しや、途中まで入った DB で、検索の行が二重になるのを防ぐ
 */
const stopUnlessEmpty = `INSERT INTO laws (id, title, title_kana, law_num) SELECT NULL, NULL, NULL, NULL WHERE ${EMPTY_TABLES.map((t) => `EXISTS (SELECT 1 FROM ${t})`).join(' OR ')};`;

const HEADER = [
	'-- 空の D1 にだけ流す。流す前に、運営者の確認を取る',
	'-- 「NOT NULL constraint failed: laws.…」で止まったら、空の D1 ではない。何も変わっていないので、消したり流し直したりせずに、中を見る'
];

/** load(name) は tests/fixtures/egov/<name>.json の中身を返す */
export function launchSeedSql(load: (name: string) => unknown): string {
	return ['-- 対象3法を入れる SQL（Issue #203）', ...HEADER, stopUnlessEmpty, ...seedStatements(TARGET_LAWS, load)].join('\n').concat('\n');
}

/** 最後に入れる表。3行そろっていれば、SQL が最後まで流れた印になる（src/lib/deploy/target.ts が見る） */
const LAST_TABLE = 'committee_laws';
/** 法律の表。外部キーを満たす順 */
const LAW_TABLES = ['laws', 'law_revisions', 'provisions', 'provision_versions', 'readable_laws', 'readable_law_names', 'readable_articles', 'readable_extras', LAST_TABLE];
/** マイグレーションが行を入れる表。写さない */
const MIGRATED = ['committees', 'topics'];
/** sync:laws が作る行の表。写さない：IF世界の分かれた所は、本番で初めて使うときに、そのときのいまの版で決まる（ifBranchOf） */
const BRANCHES = 'if_branches';
/** 条を読めていなくてもよい法律の数。これより多ければ、取り込みの途中と見る（少しなら、毎週の同期が拾う） */
const MAX_UNREAD = 20;

/** 手元の D1（SQLite のファイル）の法律を、全部入れる SQL にする。利用者や法案の行があるものからは作らない */
export async function launchAllSql(local: DatabaseSync): Promise<{ sql: string; laws: number; readable: number; unread: string[] }> {
	const count = (from: string) => Number((local.prepare(`SELECT count(*) AS n FROM ${from}`).get() as { n: number }).n);
	const tables = (local.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table'").all() as { name: string; sql: string | null }[]).filter((t) => !/^(sqlite_|d1_|_cf_)/.test(t.name));
	const virtual = tables.filter((t) => /^CREATE VIRTUAL TABLE/i.test(t.sql ?? '')).map((t) => t.name);
	const ofIndex = (name: string) => virtual.some((v) => name === v || name.startsWith(`${v}_`));
	const others = tables.map((t) => t.name).filter((n) => !LAW_TABLES.includes(n) && !MIGRATED.includes(n) && n !== BRANCHES && !ofIndex(n) && count(`"${n}"`) > 0);
	if (others.length) throw new ToolError(`法律のほかの行が入っています（${others.join('、')}）。取り込みだけをした D1 を使ってください`);
	const [laws, readable] = [count('laws'), count('readable_laws')];
	if (laws !== TARGET_LAWS.length) throw new ToolError(`対象3法が入っていません（${laws}本）。先に seed.sql を流してください`);
	// 遊べる3法は、読める法律の表では条を読まない（附則と別表は読む。Issue #229）
	const unread = (local.prepare('SELECT id FROM readable_laws WHERE (article_count IS NULL AND id NOT IN (SELECT id FROM laws)) OR extras_updated IS NULL ORDER BY id').all() as { id: string }[]).map((r) => r.id);
	if (readable === 0 || count('readable_articles') === 0) throw new ToolError('読める法律が入っていません。sync:readable を流してください');
	if (unread.length > MAX_UNREAD) throw new ToolError(`取り込みの途中です（条か、附則と別表を読んでいない法律が${unread.length}本）。sync:readable をもう一度流してください`);

	const parts = [`-- 手元で取り込んだ法律を全部入れる SQL（Issue #203）。seed.sql は流さない（これに入っている）\n${HEADER.join('\n')}\n${stopUnlessEmpty}\n`];
	const copy = (table: string) => {
		const columns = (local.prepare('SELECT name FROM pragma_table_info(?)').all(table) as { name: string }[]).map((c) => c.name);
		const select = local.prepare(`SELECT ${columns.map((c) => `"${c}"`).join(', ')} FROM ${table} ORDER BY rowid`);
		select.setReadBigInts(true);
		select.setReturnArrays(true);
		parts.push(...insertStatements('INSERT INTO', table, columns, select.iterate() as unknown as Iterable<unknown[]>));
	};
	LAW_TABLES.filter((t) => t !== LAST_TABLE).forEach(copy);
	const db = drizzle(async (sql, params) => {
		const s = local.prepare(sql);
		s.setReturnArrays(true);
		return { rows: s.all(...(params as [])) as unknown as unknown[][] };
	}) as unknown as Db;
	await writeIndexSql(db, (s) => void parts.push(s));
	copy(LAST_TABLE);
	return { sql: parts.join(''), laws, readable, unread };
}
