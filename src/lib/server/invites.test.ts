// Issue #199・#274：招待コード（設計書 docs/spec/199.md、docs/spec/274.md）。登録の流れは server/auth.test.ts、画面は e2e/shotai.spec.ts
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { createInvites, inviteList, inviteRequired, inviteRequirementLog, recordInviteUser, releaseInvite, revokeInvite, setInviteRequired, useInvite } from './invites';
import { openMemoryDb } from '../db/memory';

const CODE = 'ABCDEFGHJKLM';
function open() {
	const m = openMemoryDb();
	for (const id of ['op', 'op2', 'u1', 'u2']) m.sqlite.exec(`INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('${id}', '名前${id}', '${id}@test.invalid', 0, 0)`);
	const invite = (code: string, max = 1) => m.sqlite.exec(`INSERT INTO invites (code, created_by, created_at, max_uses) VALUES ('${code}', 'op', 0, ${max})`);
	const all = (sql: string) => JSON.parse(JSON.stringify(m.sqlite.prepare(sql).all()));
	return { ...m, invite, all };
}

// メモリの DB は文を1つずつ流すので、本当に同時には走らない。上限を超えないことを保証しているのは、
// useInvite の「残っている行だけを1つ増やす」1文の UPDATE（RETURNING の行数で判定）と、表の CHECK
test('基準2：上限の人数だけ通り、1人も超えない。止めたコード、ないコードは通らない', async () => {
	const { sqlite, db, invite, all } = open();
	invite(CODE, 3);
	const results = await Promise.all(Array.from({ length: 8 }, () => useInvite(db, CODE)));
	expect(results.filter(Boolean)).toHaveLength(3);
	expect(all('SELECT used_count FROM invites')).toEqual([{ used_count: 3 }]);
	expect(() => sqlite.exec('UPDATE invites SET used_count = 4')).toThrow(/CHECK/);

	invite('MNPQRSTUVWXY', 5);
	expect(await useInvite(db, 'MNPQRSTUVWXY')).toBe(true);
	// 使った人がいても、残りを止められる
	expect(await revokeInvite(db, 'MNPQRSTUVWXY', 9)).toBe(true);
	expect(await revokeInvite(db, 'MNPQRSTUVWXY', 10)).toBe(false);
	expect(await useInvite(db, 'MNPQRSTUVWXY')).toBe(false);
	expect(await useInvite(db, 'ZZZZZZZZZZZZ')).toBe(false);
	// 上限に達したコードは、止める意味がないので断る
	expect(await revokeInvite(db, CODE, 9)).toBe(false);
});

test('基準3：登録に失敗した分を戻すと、また使える。0より下にはならない', async () => {
	const { db, invite, all } = open();
	invite(CODE);
	expect(await useInvite(db, CODE)).toBe(true);
	await releaseInvite(db, CODE);
	await releaseInvite(db, CODE);
	expect(all('SELECT used_count FROM invites')).toEqual([{ used_count: 0 }]);
	expect(await useInvite(db, CODE)).toBe(true);
});

test('基準1・8：人数を決めて20個まで作れる。一覧に使った人数と上限と止めたかが出て、だれが使ったかは出ない', async () => {
	const { db, all } = open();
	const codes = await createInvites(db, 'op', 20, 1000, 5);
	expect(new Set(codes).size).toBe(20);
	expect(await useInvite(db, codes[0])).toBe(true);
	await recordInviteUser(db, codes[0], 'u1', 7);
	await revokeInvite(db, codes[1], 8);
	const list = await inviteList(db);
	expect(list).toHaveLength(20);
	expect(list.find((v) => v.code === codes[0])).toEqual({ code: codes[0], createdAt: 5, maxUses: 1000, usedCount: 1, revokedAt: null, onHome: false });
	expect(list.find((v) => v.code === codes[1])).toMatchObject({ usedCount: 0, revokedAt: 8 });
	expect(all('SELECT * FROM invite_uses')).toEqual([{ user_id: 'u1', code: codes[0], used_at: 7 }]);
	expect(JSON.stringify(list)).not.toContain('u1');
});

test('基準5：はじめは「要る」。切り替えは記録に残り、同じ状態への切り替えは記録しない。だれが切り替えたかは返さない', async () => {
	const { db } = open();
	expect(await inviteRequired(db)).toBe(true);
	expect(await setInviteRequired(db, true, 'op', 1)).toBe(false);
	// 2人が同時に押しても、記録は1つ
	expect((await Promise.all([setInviteRequired(db, false, 'op', 2), setInviteRequired(db, false, 'op2', 2)])).filter(Boolean)).toHaveLength(1);
	expect(await inviteRequired(db)).toBe(false);
	expect(await setInviteRequired(db, true, 'op2', 3)).toBe(true);
	expect(await inviteRequired(db)).toBe(true);
	const log = await inviteRequirementLog(db);
	expect(log.map(({ required, createdAt }) => ({ required, createdAt }))).toEqual([{ required: true, createdAt: 3 }, { required: false, createdAt: 2 }]);
	expect(JSON.stringify(log)).not.toContain('op');
});

test('設定を読めないときは「要る」に倒し、種類だけを記録する', async () => {
	const { sqlite, db } = open();
	await setInviteRequired(db, false, 'op', 1);
	sqlite.exec('DROP TABLE invite_requirement_logs');
	const shown = vi.spyOn(console, 'error').mockImplementation(() => {});
	expect(await inviteRequired(db)).toBe(true);
	expect(shown).toHaveBeenCalled();
	shown.mockRestore();
});

test('基準7：表を変えても、使われたコード、登録した人、止めたコードが残る（外部キーも切れない）', () => {
	const dir = new URL('../../../drizzle/', import.meta.url);
	const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
	const sqlite = new DatabaseSync(':memory:');
	// D1 はいつも外部キーを見る
	sqlite.exec('PRAGMA foreign_keys = ON');
	const apply = (list: string[]) => list.forEach((f) => sqlite.exec(readFileSync(new URL(f, dir), 'utf8')));
	const at = files.indexOf('0045_invite_uses.sql');
	expect(at).toBeGreaterThan(0);
	apply(files.slice(0, at));
	for (const id of ['op', 'u1', 'u2']) sqlite.exec(`INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('${id}', '${id}', '${id}@x', 0, 0)`);
	sqlite.exec(`INSERT INTO invites (code, created_by, created_at, used_by, used_at, revoked_at) VALUES
		('AAAAAAAAAAAA', 'op', 1, 'u1', 11, NULL), ('BBBBBBBBBBBB', 'op', 2, 'u2', 12, NULL),
		('CCCCCCCCCCCC', 'op', 3, NULL, 13, NULL), ('DDDDDDDDDDDD', 'op', 4, NULL, NULL, 14), ('EEEEEEEEEEEE', 'op', 5, NULL, NULL, NULL)`);
	// D1 は、1つのファイルをまとめて1つのトランザクションで流す
	sqlite.exec('BEGIN');
	apply(files.slice(at));
	sqlite.exec('COMMIT');
	const all = (sql: string) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all()));
	expect(all('SELECT code, created_by AS b, created_at AS c, max_uses AS m, used_count AS n, revoked_at AS r FROM invites ORDER BY code')).toEqual([
		{ code: 'AAAAAAAAAAAA', b: 'op', c: 1, m: 1, n: 1, r: null },
		{ code: 'BBBBBBBBBBBB', b: 'op', c: 2, m: 1, n: 1, r: null },
		// 使われたのに人が書かれていない（登録の途中の失敗）。使ったものとして残す
		{ code: 'CCCCCCCCCCCC', b: 'op', c: 3, m: 1, n: 1, r: null },
		{ code: 'DDDDDDDDDDDD', b: 'op', c: 4, m: 1, n: 0, r: 14 },
		{ code: 'EEEEEEEEEEEE', b: 'op', c: 5, m: 1, n: 0, r: null }
	]);
	expect(all('SELECT * FROM invite_uses ORDER BY code')).toEqual([{ user_id: 'u1', code: 'AAAAAAAAAAAA', used_at: 11 }, { user_id: 'u2', code: 'BBBBBBBBBBBB', used_at: 12 }]);
	expect(all('PRAGMA foreign_key_check')).toEqual([]);
	expect(() => sqlite.exec("INSERT INTO invite_uses (user_id, code, used_at) VALUES ('op', 'NAINAINAINAI', 1)")).toThrow(/FOREIGN KEY/);
	expect(() => sqlite.exec('UPDATE invites SET used_count = 2')).toThrow(/CHECK/);
	expect(all("SELECT name FROM sqlite_master WHERE name LIKE '\\_\\_%' ESCAPE '\\'")).toEqual([]);
});
