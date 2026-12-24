// Issue #290：0046 を当てても、既にある行が残る（設計書 docs/spec/290.md の「マイグレーション」）
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

const files = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
const REPORTS = ['bill_reports', 'commentary_reports', 'toben_reports'];

test('0046：登録者、番号の名前、退会した人、事務局と、通報の行が、値ごと残る。足した列は NULL', () => {
	const db = new DatabaseSync(':memory:');
	// D1 と同じく、外部キーを効かせたまま、1つのファイルを1つのトランザクションで流す
	db.exec('PRAGMA foreign_keys = ON');
	const apply = (f: string) => db.exec(`BEGIN;${readFileSync(`drizzle/${f}`, 'utf8')};COMMIT;`);
	const at = files.findIndex((f) => f.startsWith('0046_'));
	files.slice(0, at).forEach(apply);
	const all = (sql: string) => JSON.parse(JSON.stringify(db.prepare(sql).all()));
	for (const [id, name, role] of [['a', '参加者123456', null], ['b', '退会したユーザー482913', null], ['jimukyoku-000000', '事務局', null], ['op', '参加者654321', 'operator'], ['c', 'taikai-row2', null]]) {
		db.prepare('INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, 5, 6)').run(id, name, `${id}@users.invalid`, role);
	}
	db.exec(`
		INSERT INTO session (id, expires_at, token, user_id, created_at, updated_at) VALUES ('s', 1, 't', 'a', 1, 1);
		INSERT INTO bills (id, user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, created_at, updated_at) VALUES (1, 'a', 1, 'amend', 'draft', 1, 2, 't', 'a', 's', 1, 1);
		INSERT INTO expert_commentaries (id, bill_id, user_id, body, created_at) VALUES (1, 1, 'a', '解説', 1);
		INSERT INTO bill_reports (id, bill_id, user_id, reason, note, counted, rev, created_at) VALUES (7, 1, 'op', 'other', '説明', 1, 1, 3), (9, 1, 'b', 'spam', NULL, 0, 1, 4);
		INSERT INTO commentary_reports (id, commentary_id, user_id, reason, note, counted, created_at) VALUES (5, 1, 'op', 'none', NULL, 1, 3);
		INSERT INTO toben_reports (id, target_kind, target_id, user_id, reason, note, counted, created_at) VALUES (6, 'answer', 2, 'op', 'attack', NULL, 1, 3);
	`);
	const tables = [...REPORTS, 'user', 'session', 'bills', 'expert_commentaries'];
	const before = tables.map((t) => all(`SELECT * FROM ${t} ORDER BY id`));
	const indexes = () => all(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN (${REPORTS.map((t) => `'${t}'`)}) ORDER BY name`);
	const old = indexes();

	apply(files[at]);
	const after = tables.map((t) => all(`SELECT * FROM ${t} ORDER BY id`));
	expect(after[3].every((u: Record<string, unknown>) => u.name_key === null && u.name_changed_at === null)).toBe(true);
	after[3] = after[3].map(({ name_key: _k, name_changed_at: _c, ...u }: Record<string, unknown>) => u);
	expect(after).toEqual(before);
	expect(indexes()).toEqual(old);
	expect(all('PRAGMA foreign_key_check')).toEqual([]);
	expect(all("SELECT name FROM sqlite_master WHERE instr(sql, '__new_') > 0")).toEqual([]);

	// 新しい理由が入り、ない理由は入らない。番号は続きから
	for (const t of REPORTS) expect(() => db.exec(`UPDATE ${t} SET reason = 'name'`), t).not.toThrow();
	for (const t of REPORTS) expect(() => db.exec(`UPDATE ${t} SET reason = 'bad'`), t).toThrow(/CHECK/);
	db.exec("INSERT INTO toben_reports (target_kind, target_id, user_id, reason, counted, created_at) VALUES ('question', 3, 'op', 'name', 0, 1)");
	expect(all('SELECT max(id) AS id FROM toben_reports')).toEqual([{ id: 7 }]);
	// 自分で決めた名前の形だけが一意。NULL はいくつあってもよい
	db.exec("UPDATE user SET name_key = 'taro' WHERE id = 'a'");
	expect(() => db.exec("UPDATE user SET name_key = 'taro' WHERE id = 'op'")).toThrow(/UNIQUE/);
});
