// 1条が D1 の1文の上限（100KB）を超える法律（地方税法第53条など。Issue #251 の追加、設計書 docs/spec/251.md「1条が大きい法律」）
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import { convertDump } from '../backup/convert';
import { isBackedUp, SqlSplitter } from '../backup/plan';
import { byteLength, insertStatements, MAX_STATEMENT_BYTES } from '../backup/sql';
import { launchAllSql } from '../deploy/seed';
import type { EgovNode } from '../domain/law';
import { readableLawPage } from '../server/law';
import { syncReadable } from '../server/readable-sync';
import { openMemoryDb } from './memory';
import { seedStatements, TARGET_LAWS } from './seed';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const KENPO = '321CONSTITUTION';
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));

/** 憲法の第1条を、約240KBの条にする（項が80個。「'」も入れる） */
const paragraph = (i: number): EgovNode => ({
	tag: 'Paragraph',
	attr: { Num: String(i + 1) },
	children: [{ tag: 'ParagraphSentence', children: [`第${i}の項、it's a 大きな条。${'道府県民税の法人税割額の計算'.repeat(70)}`] }]
});
function bigLaw() {
	const data = fixture('law_data_321CONSTITUTION_19470503_000000000000000') as { law_full_text: EgovNode };
	const walk = (n: EgovNode | string) => {
		if (typeof n === 'string') return;
		if (n.tag === 'Article' && n.attr?.Num === '1') n.children = Array.from({ length: 80 }, (_, i) => paragraph(i));
		else n.children?.forEach(walk);
	};
	walk(data.law_full_text);
	return data;
}

async function imported() {
	const { sqlite, db } = openMemoryDb();
	for (const statement of seedStatements(TARGET_LAWS, fixture)) sqlite.exec(statement);
	const result = await syncReadable(
		db,
		async (url) => {
			const u = new URL(url);
			if (u.pathname.endsWith('/laws')) return fixture(u.searchParams.get('law_type') === 'Act' ? 'laws_list_act' : 'laws_list_constitution');
			return u.pathname.includes(KENPO) ? bigLaw() : fixture(`law_data_${decodeURIComponent(u.pathname.split('/').pop() ?? '')}`);
		},
		async () => undefined
	);
	expect(result.failed).toEqual([]);
	return { sqlite, db };
}

const split = (sql: string) => {
	const splitter = new SqlSplitter();
	return [...splitter.push(sql), ...splitter.end()];
};
const rowsOf = (db: DatabaseSync) => db.prepare('SELECT * FROM readable_articles ORDER BY id').all();
const hit = (db: DatabaseSync, words: string) =>
	(db.prepare(`SELECT a.num FROM readable_search s JOIN readable_articles a ON a.id = s.rowid WHERE readable_search MATCH ? AND a.law_id = '${KENPO}'`).all(`"${words}"`) as { num: string }[]).map((r) => r.num);
const leftover = (db: DatabaseSync) => db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE '%large_value%'").all();

test('1条が100KBを超える法律も取り込め、ページと検索に出る', async () => {
	const { sqlite, db } = await imported();
	const [{ size }] = sqlite.prepare(`SELECT length(CAST(paragraphs AS BLOB)) AS size FROM readable_articles WHERE law_id = '${KENPO}' AND num = '1'`).all() as { size: number }[];
	expect(size).toBeGreaterThan(200_000);
	const page = await readableLawPage(db, KENPO);
	expect(page?.articles[0].paragraphs).toHaveLength(80);
	expect(hit(sqlite, '第79の項')).toEqual(['1']);
}, 60_000);

test('大きい条があっても、まとめて入れる SQL とバックアップは、どの文も上限より小さく、戻すと同じになる', async () => {
	const { sqlite } = await imported();
	const { sql } = await launchAllSql(sqlite);
	const statements = split(sql);
	expect(Math.max(...statements.map(byteLength))).toBeLessThan(MAX_STATEMENT_BYTES);
	const copy = openMemoryDb().sqlite;
	for (const s of statements) copy.exec(s);
	expect(rowsOf(copy)).toEqual(rowsOf(sqlite));
	expect(hit(copy, '第79の項')).toEqual(['1']);
	expect(leftover(copy)).toEqual([]);

	// 毎晩のバックアップ：書き出し（1行が1文）から作った SQL も同じ
	const quote = (v: unknown) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
	const dump = ['readable_laws', 'readable_articles'].flatMap((t) => [
		`${(sqlite.prepare('SELECT sql FROM sqlite_schema WHERE name = ?').get(t) as { sql: string }).sql};`,
		...(sqlite.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]).map((r) => `INSERT INTO ${t} VALUES(${Object.values(r).map(quote).join(',')});`)
	]);
	const backup: string[] = [];
	convertDump([dump.join('\n')], (s) => void backup.push(s), { createdAt: '2026-12-23' });
	const restored = openMemoryDb().sqlite;
	for (const s of split(backup.join(''))) {
		expect(byteLength(s)).toBeLessThan(MAX_STATEMENT_BYTES);
		restored.exec(s);
	}
	expect(rowsOf(restored)).toEqual(rowsOf(sqlite));
	expect(leftover(restored)).toEqual([]);
}, 60_000);

test('大きい値の分け方：絵文字、NUL、「\'」の途中で壊れず、行の順も変わらない', () => {
	const db = new DatabaseSync(':memory:');
	db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT, b TEXT)');
	const rows = [
		[1, '小さい', null],
		[2, `${"𠮷'😀".repeat(30_000)}\0${"😀".repeat(9_999)}`, 'あ'.repeat(90_000)],
		[3, '後', "'".repeat(60_000)]
	];
	const statements = [...insertStatements('INSERT INTO', 't', ['id', 'a', 'b'], rows)];
	for (const s of statements) {
		expect(byteLength(s)).toBeLessThan(MAX_STATEMENT_BYTES);
		db.exec(s);
	}
	// node:sqlite は NUL から後ろを返さないので、バイトの並びで比べる
	const hex = (v: unknown) => (v === null ? null : Buffer.from(String(v)).toString('hex').toUpperCase());
	const read = db.prepare('SELECT hex(id), iif(a IS NULL, NULL, hex(CAST(a AS BLOB))), iif(b IS NULL, NULL, hex(CAST(b AS BLOB))) FROM t ORDER BY rowid').all();
	expect(read.map((r) => Object.values(r))).toEqual(rows.map((r) => r.map(hex)));
	expect(leftover(db)).toEqual([]);
});

test('大きい値の分け方：1MBに近い英数字だけの値も、つなぐ数が増えず、途中で止まった一時の表はバックアップに入らない', () => {
	const db = new DatabaseSync(':memory:');
	db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT)');
	const rows = [[1, 'abcdefghij'.repeat(99_000)]];
	const statements = [...insertStatements('INSERT INTO', 't', ['id', 'a'], rows)];
	// D1 は式の深さにも上限がある。どの文も、つなぐのは1回まで
	expect(Math.max(...statements.map((s) => s.split(' || ').length - 1))).toBeLessThanOrEqual(1);
	for (const s of statements) db.exec(s);
	expect(db.prepare('SELECT * FROM t').all().map((r) => Object.values(r))).toEqual(rows);
	expect(isBackedUp('osrippo_large_value', [])).toBe(false);
});

test('大きい値の分け方：1つずつは小さい値が多くて上限を超える行も、どの文も上限より小さい。分けられない行は止まる', () => {
	const columns = Array.from({ length: 6 }, (_, i) => `c${i}`);
	const db = new DatabaseSync(':memory:');
	db.exec(`CREATE TABLE t (${columns.join(' TEXT, ')} TEXT)`);
	const rows = [columns.map((_, i) => String(i).padEnd(9_000, 'あ'))];
	const statements = [...insertStatements('INSERT INTO', 't', columns, rows)];
	expect(Math.max(...statements.map(byteLength))).toBeLessThan(MAX_STATEMENT_BYTES);
	for (const s of statements) db.exec(s);
	expect(db.prepare('SELECT * FROM t').all().map((r) => Object.values(r))).toEqual(rows);
	expect(() => [...insertStatements('INSERT INTO', 't', ['a'], [[new Uint8Array(60_000)]])]).toThrow('t の1行が 100000 バイトを超えています');
});
