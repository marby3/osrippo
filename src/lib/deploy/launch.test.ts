// Issue #203：本番を上げるときに使う道具（設計書 docs/spec/203.md の 4・7・13）。ファイルを書くだけで、どこにもつながない
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import { isInviteCode } from '../domain/invites';
import { recordInviteUser, useInvite } from '../server/invites';
import { codeSql, OFFICE_ID, roleSql } from './operator';
import { isOutside } from './out';
import { checkSecrets, SECRET_NAMES, secretsTemplate } from './secrets';

const root = join(import.meta.dirname, '../../..');
let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'launch-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** 道具を本物の引数で動かす */
function run(tool: 'seed' | 'secrets' | 'operator', ...args: string[]) {
	const r = spawnSync(join(root, 'node_modules/.bin/tsx'), [join(root, `scripts/launch-${tool}.ts`), '--', ...args], { encoding: 'utf8', cwd: root });
	return { status: r.status, shown: r.stdout + r.stderr };
}
const read = (name: string) => readFileSync(join(dir, name), 'utf8');
const mode = (path: string) => statSync(path).mode & 0o777;
const all = (db: DatabaseSync, sql: string) => JSON.parse(JSON.stringify(db.prepare(sql).all()));
const TABLES = ['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'search_bigram', 'committee_laws', 'bills', 'committees', 'readable_laws', 'user', 'invites'];
/** 流した時刻が入る列（マイグレーションの既定値）は比べない */
const dump = (db: DatabaseSync) => Object.fromEntries(TABLES.map((t) => [t, all(db, `SELECT * FROM ${t}`).map(({ created_at: _, ...row }: Record<string, unknown>) => row)]));

describe('書き出す先', () => {
	test('リポジトリの中と、ほかの作業ツリーの中には書かない。「..」で始まる名前のフォルダと、中を指すリンクでも断る', () => {
		for (const inside of ['/repo', '/repo/x', '/repo/..x/y', '/repo/x/../y']) expect(isOutside('/repo', inside), inside).toBe(false);
		for (const outside of ['/other', '/repo-2', '/repo/../other']) expect(isOutside('/repo', outside), outside).toBe(true);

		symlinkSync(root, join(dir, 'link'));
		// ほかの作業ツリー（.git がファイル）と、ふつうのリポジトリ
		mkdirSync(join(dir, 'tree'));
		writeFileSync(join(dir, 'tree/.git'), 'gitdir: x');
		for (const out of [root, join(root, '..launch-x'), join(dir, 'link/launch-x'), join(dir, 'tree/deep/er')]) {
			for (const args of [['seed', '--out', out], ['secrets', '--out', join(out, 'p.json')], ['operator', '--step', 'code', '--out', out]] as const) {
				const [tool, ...rest] = args;
				const r = run(tool, ...rest);
				expect(r.status, `${tool} ${out}`).toBe(2);
				expect(r.shown).toContain('リポジトリの外');
			}
		}
		expect(existsSync(join(root, '..launch-x'))).toBe(false);
		expect(existsSync(join(dir, 'tree/deep'))).toBe(false);
	}, 120_000);

	test('本人だけが読めるファイルにし、すでにあれば上書きしない', () => {
		const tools = [
			{ make: () => run('seed', '--out', join(dir, 'new')), file: 'new/seed.sql' },
			{ make: () => run('secrets', '--out', join(dir, 'new2/production.json')), file: 'new2/production.json' },
			{ make: () => run('operator', '--step', 'code', '--out', join(dir, 'new3')), file: 'new3/operator-code-nagasu.sql' }
		];
		for (const { make, file } of tools) {
			expect(make().status, file).toBe(0);
			expect(mode(join(dir, file)), file).toBe(0o600);
			expect(mode(join(dir, file, '..')), file).toBe(0o700);
			const before = read(file);
			const again = make();
			expect(again.status, file).toBe(2);
			expect(again.shown, file).toContain('すでにあります');
			expect(read(file), file).toBe(before);
		}
	}, 120_000);
});

describe('launch:seed', () => {
	test('空の DB に流すと、db:reset と同じ対象3法が入る。空でない DB では、1文目で止まって何も変わらない', () => {
		expect(run('seed', '--out', dir).status).toBe(0);
		const sql = read('seed.sql');
		const fixture = (name: string) => JSON.parse(readFileSync(join(root, 'tests/fixtures/egov', `${name}.json`), 'utf8'));
		const want = openMemoryDb().sqlite;
		for (const s of seedStatements(TARGET_LAWS, fixture)) want.exec(s);
		const got = openMemoryDb().sqlite;
		got.exec(sql);
		expect(dump(got)).toEqual(dump(want));
		expect(all(got, 'SELECT id FROM laws ORDER BY id').map((r: { id: string }) => r.id)).toEqual(TARGET_LAWS);

		// もう一度流す。途中まで入った DB と、法案だけがある DB でも止まる
		const partly = ["INSERT INTO laws (id, title, title_kana, law_num) VALUES ('x', 'x', 'x', 'x')", "INSERT INTO search_trigram (kind, ref_id, text) VALUES ('provision', 1, 'x')", "INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u', 'u', 'u', 0, 0); INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, created_at, updated_at) VALUES ('u', 1, 'amend', 'draft', 1, 2, 't', 'a', 's', 0, 0)"].map((s) => {
			const { sqlite } = openMemoryDb();
			sqlite.exec(s);
			return sqlite;
		});
		for (const db of [got, ...partly]) {
			const before = dump(db);
			expect(() => db.exec(sql)).toThrow(/constraint failed/);
			expect(dump(db)).toEqual(before);
		}
	}, 120_000);
});

describe('launch:secrets', () => {
	const filled = () => ({ ...JSON.parse(secretsTemplate()), GOOGLE_CLIENT_ID: 'himitsu-1', GOOGLE_CLIENT_SECRET: 'himitsu-2', LINE_CLIENT_ID: 'himitsu-3', LINE_CLIENT_SECRET: 'himitsu-4', TURNSTILE_SECRET_KEY: 'himitsu-5', CONTACT_TO: 'himitsu-6@example.test' });

	test('ひな形は、作れる4つを埋めて、残りの6つを空にする。毎回違う値になる', () => {
		const [a, b] = [JSON.parse(secretsTemplate()), JSON.parse(secretsTemplate())];
		expect(Object.keys(a)).toEqual([...SECRET_NAMES]);
		expect(Object.keys(a).filter((k) => a[k] === '')).toEqual(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'LINE_CLIENT_ID', 'LINE_CLIENT_SECRET', 'TURNSTILE_SECRET_KEY', 'CONTACT_TO']);
		expect(a.BETTER_AUTH_URL).toBe('https://os-rippo.jp');
		const made = ['BETTER_AUTH_SECRET', 'IP_HASH_SECRET', 'MIRROR_TOKEN'];
		for (const k of made) {
			expect(Buffer.from(a[k], 'base64url').length, k).toBeGreaterThanOrEqual(32);
			expect(a[k], k).not.toBe(b[k]);
		}
		expect(new Set(made.map((k) => a[k])).size).toBe(3);
	});

	test('名前の一覧は、ステージングで必ず要るものと MIRROR_TOKEN', () => {
		const { config } = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
		expect([...SECRET_NAMES].sort()).toEqual([...config.env.staging.secrets.required, 'MIRROR_TOKEN'].sort());
	});

	test('確かめは、空、足りない、形の違うものを、名前だけで知らせる', () => {
		expect(checkSecrets(JSON.stringify(filled()))).toEqual([]);
		const { CONTACT_TO: _, ...missing } = filled();
		const bad = { ...missing, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: 'himitsu-2\n', LINE_CLIENT_ID: 5, BETTER_AUTH_URL: 'https://himitsu.example', 'himitsu-key': 'x' };
		const found = checkSecrets(JSON.stringify(bad));
		for (const name of ['CONTACT_TO', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'LINE_CLIENT_ID', 'BETTER_AUTH_URL']) expect(found.join('\n'), name).toContain(name);
		expect(found).toHaveLength(6);
		expect(found.join('\n')).not.toContain('himitsu');
		for (const broken of ['{"GOOGLE_CLIENT_SECRET": himitsu-2}', '[]', 'null', '"himitsu"', '']) {
			expect(checkSecrets(broken), broken).toHaveLength(1);
			expect(checkSecrets(broken).join(), broken).not.toContain('himitsu');
		}
	});

	test('値は、作るときも確かめるときも画面に出ない。ほかの人が読めるファイルは断る', () => {
		const path = join(dir, 'production.json');
		const made = run('secrets', '--out', path);
		for (const v of Object.values(JSON.parse(read('production.json'))) as string[]) if (v && !v.startsWith('https:')) expect(made.shown).not.toContain(v);
		const empty = run('secrets', '--check', path);
		expect([empty.status, empty.shown.includes('GOOGLE_CLIENT_SECRET')]).toEqual([1, true]);
		writeFileSync(path, JSON.stringify(filled()));
		const ok = run('secrets', '--check', path);
		expect([ok.status, ok.shown.includes('空の名前：なし')]).toEqual([0, true]);
		writeFileSync(path, '{"GOOGLE_CLIENT_SECRET": himitsu-2}');
		const broken = run('secrets', '--check', path);
		expect(broken.status).toBe(1);
		writeFileSync(path, JSON.stringify(filled()));
		chmodSync(path, 0o644);
		const open = run('secrets', '--check', path);
		expect(open.status).toBe(1);
		for (const r of [ok, broken, open]) expect(r.shown).not.toContain('himitsu');
		for (const args of [[], ['--out', path, '--check', path], ['--check', join(dir, 'nai.json')], ['--himitsu-x', 'y']]) expect(run('secrets', ...args).status, args.join(' ')).toBe(2);
	}, 120_000);
});

describe('launch:operator', () => {
	const NAME = '参加者123456';
	const CODE = 'ABCDEFGHJKLM';
	const person = (db: DatabaseSync, id: string, name: string) => db.exec(`INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('${id}', '${name}', '${id}@x', 1, 1)`);
	const operators = (db: DatabaseSync) => all(db, "SELECT id FROM user WHERE role IS NOT NULL").map((r: { id: string }) => r.id);
	const flow = (sqlite: DatabaseSync, made: { statements: string[] }) => made.statements.forEach((s) => sqlite.exec(s));

	test('事務局の行と招待コードを1つ作り、そのコードで登録した人だけを運営にする', async () => {
		const { sqlite, db } = openMemoryDb();
		flow(sqlite, codeSql({ code: CODE, now: 1000 }));
		expect(all(sqlite, 'SELECT id, name, email, role FROM user')).toEqual([{ id: OFFICE_ID, name: '事務局', email: 'jimukyoku@users.invalid', role: null }]);
		// 事務局ではログインできない（提供元とのつながりも、セッションもない）
		for (const t of ['account', 'session']) expect(all(sqlite, `SELECT count(*) AS n FROM ${t}`)).toEqual([{ n: 0 }]);
		// 使われていないコードがあれば、もう1つは作らない
		flow(sqlite, codeSql({ code: 'MNPQRSTUVWXY', now: 2000 }));
		expect(all(sqlite, 'SELECT code, created_by, created_at, used_at FROM invites')).toEqual([{ code: CODE, created_by: OFFICE_ID, created_at: 1000, used_at: null }]);

		person(sqlite, 'me', NAME);
		person(sqlite, 'other', '参加者999999');
		// まだコードを使っていない
		flow(sqlite, roleSql({ name: NAME }));
		expect(operators(sqlite)).toEqual([]);
		expect(await useInvite(db, CODE, 3000)).toBe(true);
		flow(sqlite, roleSql({ name: NAME }));
		expect(operators(sqlite), '使った人が、まだ書かれていない').toEqual([]);
		await recordInviteUser(db, CODE, 'me');
		const role = roleSql({ name: NAME });
		// ほかの人の名前、いない人の名前では、何も変わらない
		for (const name of ['参加者999999', '参加者000001']) flow(sqlite, roleSql({ name }));
		expect(operators(sqlite)).toEqual([]);
		expect(role.before.map((c) => all(sqlite, c.sql).length)).toEqual([1]);
		flow(sqlite, role);
		flow(sqlite, role);
		expect(operators(sqlite)).toEqual(['me']);
		expect(role.after.map((c) => all(sqlite, c.sql))).toEqual([[{ id: 'me', name: NAME, role: 'operator' }]]);

		// 運営がいれば、コードも運営も増やさない
		flow(sqlite, codeSql({ code: 'MNPQRSTUVWXY', now: 4000 }));
		expect(all(sqlite, 'SELECT count(*) AS n FROM invites')).toEqual([{ n: 1 }]);
		sqlite.exec(`INSERT INTO invites (code, created_by, created_at, used_by, used_at) VALUES ('NPQRSTUVWXYZ', '${OFFICE_ID}', 1, 'other', 1)`);
		flow(sqlite, roleSql({ name: '参加者999999' }));
		expect(operators(sqlite)).toEqual(['me']);
	});

	test('ほかの人が作ったコードで登録した人は、運営にしない', () => {
		const { sqlite } = openMemoryDb();
		flow(sqlite, codeSql({ code: CODE, now: 1000 }));
		person(sqlite, 'me', NAME);
		person(sqlite, 'op', '参加者999999');
		sqlite.exec("INSERT INTO invites (code, created_by, created_at, used_by, used_at) VALUES ('NPQRSTUVWXYZ', 'op', 1, 'me', 1)");
		flow(sqlite, roleSql({ name: NAME }));
		expect(operators(sqlite)).toEqual([]);
	});

	test('形の違う値を断り、道具はコードを画面に出さず、ファイルに書く', () => {
		for (const name of ['', '事務局', '参加者12345', "参加者123456' OR 1=1", '参加者123456\n', '参加者１２３４５６']) expect(() => roleSql({ name }), name).toThrow();
		for (const code of ['', 'abc', "ABCDEFGHJKL'"]) expect(() => codeSql({ code, now: 1 }), code).toThrow();
		const made = run('operator', '--step', 'code', '--out', dir);
		expect(made.status).toBe(0);
		const code = /招待コード：(\S+)/.exec(read('operator-code-nagasu.sql'))![1];
		expect(isInviteCode(code)).toBe(true);
		expect(made.shown).not.toContain(code);
		const { sqlite } = openMemoryDb();
		sqlite.exec(read('operator-code-nagasu.sql'));
		expect(all(sqlite, 'SELECT code FROM invites')).toEqual([{ code }]);

		expect(run('operator', '--step', 'role', '--name', NAME, '--out', dir).status).toBe(0);
		for (const f of ['operator-role-mae.sql', 'operator-role-nagasu.sql', 'operator-role-ato.sql', 'operator-code-ato.sql']) sqlite.exec(read(f));
		for (const args of [['--step', 'role'], ['--step', 'x'], ['--step', 'code', '--name', NAME], []]) expect(run('operator', ...args, '--out', join(dir, 'y')).status, args.join(' ')).toBe(2);
		expect(existsSync(join(dir, 'y'))).toBe(false);
	}, 120_000);
});
