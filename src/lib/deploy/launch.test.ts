// Issue #203：本番を上げるときに使う道具（設計書 docs/spec/203.md の 4・7・13）。ファイルを書くだけで、どこにもつながない
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import { readableSeedStatements } from '../db/seed-readable';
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
	const r = spawnSync(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, `scripts/launch-${tool}.ts`), '--', ...args], { encoding: 'utf8', cwd: root });
	return { status: r.status, shown: r.stdout + r.stderr };
}
const read = (name: string) => readFileSync(join(dir, name), 'utf8');
/** 権限。Windows にはこの形の権限がないので、比べない */
const mode = (path: string) => (process.platform === 'win32' ? null : statSync(path).mode & 0o777);
const ifPosix = (value: number) => (process.platform === 'win32' ? null : value);
const all = (db: DatabaseSync, sql: string) => JSON.parse(JSON.stringify(db.prepare(sql).all()));
const TABLES = ['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'search_bigram', 'committee_laws', 'bills', 'committees', 'readable_laws', 'user', 'invites'];
/** 流した時刻が入る列（マイグレーションの既定値）は比べない */
const dump = (db: DatabaseSync) => Object.fromEntries(TABLES.map((t) => [t, all(db, `SELECT * FROM ${t}`).map(({ created_at: _, ...row }: Record<string, unknown>) => row)]));

describe('書き出す先', () => {
	test('リポジトリの中と、ほかの作業ツリーの中には書かない。「..」で始まる名前のフォルダと、中を指すリンクでも断る', () => {
		for (const inside of ['/repo', '/repo/x', '/repo/..x', '/repo/..x/y', '/repo/...', '/repo/x/../y']) expect(isOutside('/repo', inside), inside).toBe(false);
		for (const outside of ['/', '/other', '/repo-2', '/repo/../other', '/..repo']) expect(isOutside('/repo', outside), outside).toBe(true);

		symlinkSync(root, join(dir, 'link'), 'junction');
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
			expect(mode(join(dir, file)), file).toBe(ifPosix(0o600));
			expect(mode(join(dir, file, '..')), file).toBe(ifPosix(0o700));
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

describe('launch:seed --from（手元で取り込んだ D1 から、読める法律まで入れる）', () => {
	const fixture = (name: string) => JSON.parse(readFileSync(join(root, 'tests/fixtures/egov', `${name}.json`), 'utf8'));
	/** 手元の D1 の代わり。wrangler と同じ場所に、SQLite のファイルを置く */
	async function local(extra = '') {
		const { sqlite } = openMemoryDb();
		for (const s of [...seedStatements(TARGET_LAWS, fixture), ...(await readableSeedStatements(TARGET_LAWS, fixture))]) sqlite.exec(s);
		if (extra) sqlite.exec(extra);
		const folder = join(dir, 'd1/v3/d1/miniflare-D1DatabaseObject');
		mkdirSync(folder, { recursive: true });
		rmSync(join(folder, 'abc.sqlite'), { force: true });
		sqlite.exec(`VACUUM INTO '${join(folder, 'abc.sqlite')}'`);
		new DatabaseSync(join(folder, 'metadata.sqlite')).close();
		return sqlite;
	}
	const LAW_TABLES = [...TABLES, 'readable_law_names', 'readable_articles', 'readable_extras'];
	const lawDump = (db: DatabaseSync) => Object.fromEntries(LAW_TABLES.map((t) => [t, all(db, `SELECT * FROM ${t}`).map(({ created_at: _, ...row }: Record<string, unknown>) => row)]));
	const hits = (db: DatabaseSync) => [['search_trigram', '消費者'], ['readable_search', '次の各号']].map(([t, word]) => all(db, `SELECT rowid AS r FROM ${t} WHERE ${t} MATCH '"${word}"' ORDER BY rowid`));

	test('空の DB に流すと、手元の D1 と同じ法律と検索が入る。seed.sql のあとに流すと、止まって何も変わらない', async () => {
		// 手順どおり sync:laws も流すと、IF世界の分かれた所（if_branches）の行ができる。写さず、本番で初めて使うときに決める
		const want = await local("INSERT INTO if_branches (law_id, revision_id, created_at) SELECT law_id, id, 0 FROM law_revisions WHERE seq = 0");
		const made = run('seed', '--from', join(dir, 'd1'), '--out', dir);
		expect(made.status, made.shown).toBe(0);
		expect(made.shown).toMatch(/遊べる法律 3本、読める法律 \d+本/);
		expect(mode(join(dir, 'zenbu.sql'))).toBe(ifPosix(0o600));
		const sql = read('zenbu.sql');
		const got = openMemoryDb().sqlite;
		got.exec(sql);
		expect(lawDump(got)).toEqual(lawDump(want));
		expect(all(got, 'SELECT * FROM if_branches')).toEqual([]);
		expect(all(got, 'SELECT count(*) AS n FROM readable_extras')[0].n).toBeGreaterThan(50);
		expect(hits(got)).toEqual(hits(want));
		expect(hits(got).every((h) => h.length > 0)).toBe(true);
		// 1文は D1 の上限（100KB）より小さい
		for (const s of sql.split(/;\n/)) expect(Buffer.byteLength(s)).toBeLessThan(100_000);

		const seeded = openMemoryDb().sqlite;
		for (const s of seedStatements(TARGET_LAWS, fixture)) seeded.exec(s);
		for (const db of [seeded, got]) {
			const before = lawDump(db);
			expect(() => db.exec(sql)).toThrow(/constraint failed/);
			expect(lawDump(db)).toEqual(before);
		}
	}, 120_000);

	test('利用者や法案の入った D1、取り込みの途中の D1、D1 のないフォルダからは作らない', async () => {
		const refuse = (word: string) => {
			const r = run('seed', '--from', join(dir, 'd1'), '--out', join(dir, 'out'));
			expect(r.status, word).toBe(2);
			expect(r.shown).toContain(word);
			expect(existsSync(join(dir, 'out'))).toBe(false);
		};
		refuse('D1 が見つかりません');
		await local("INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u', 'himitsu', 'u', 0, 0)");
		refuse('user');
		// 条を読んでいない法律が20を超える（少しなら、毎週の同期が拾う）
		await local("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 21) INSERT INTO readable_laws (id, title, law_num, law_type, promulgation_date, revision_id, updated) SELECT 'x' || i, 'x', 'x' || i, 'Act', 'x', 'x', 'x' FROM n");
		refuse('途中');
		await local('DELETE FROM readable_extras; DELETE FROM readable_articles; DELETE FROM readable_law_names; DELETE FROM readable_laws');
		refuse('読める法律');
	}, 120_000);
});

describe('launch:secrets', () => {
	const filled = () => ({ ...JSON.parse(secretsTemplate()), GOOGLE_CLIENT_ID: 'himitsu-1', GOOGLE_CLIENT_SECRET: 'himitsu-2', LINE_CLIENT_ID: 'himitsu-3', LINE_CLIENT_SECRET: 'himitsu-4', TURNSTILE_SECRET_KEY: 'himitsu-5', CONTACT_TO: 'himitsu-6@example.test' });

	test('ひな形は、作れる5つを埋めて、残りの6つを空にする。毎回違う値になる', () => {
		const [a, b] = [JSON.parse(secretsTemplate()), JSON.parse(secretsTemplate())];
		expect(Object.keys(a)).toEqual([...SECRET_NAMES]);
		expect(Object.keys(a).filter((k) => a[k] === '')).toEqual(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'LINE_CLIENT_ID', 'LINE_CLIENT_SECRET', 'TURNSTILE_SECRET_KEY', 'CONTACT_TO']);
		expect(a.BETTER_AUTH_URL).toBe('https://os-rippo.jp');
		const made = ['BETTER_AUTH_SECRET', 'ACCOUNT_ID_SECRET', 'IP_HASH_SECRET', 'MIRROR_TOKEN'];
		for (const k of made) {
			expect(Buffer.from(a[k], 'base64url').length, k).toBeGreaterThanOrEqual(32);
			expect(a[k], k).not.toBe(b[k]);
		}
		expect(new Set(made.map((k) => a[k])).size).toBe(4);
	});

	test('名前の一覧は、本番の設定で必ず要るものと同じ', () => {
		const { config } = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
		expect([...SECRET_NAMES].sort()).toEqual([...config.env.production.secrets.required].sort());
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
		// 短いと、デプロイのあとで全員のログインが失敗する（domain/auth.ts）
		writeFileSync(path, JSON.stringify({ ...filled(), ACCOUNT_ID_SECRET: 'mijikai' }));
		const short = run('secrets', '--check', path);
		expect([short.status, short.shown.includes('ACCOUNT_ID_SECRET'), short.shown.includes('mijikai')]).toEqual([1, true, false]);
		writeFileSync(path, '{"GOOGLE_CLIENT_SECRET": himitsu-2}');
		const broken = run('secrets', '--check', path);
		expect(broken.status).toBe(1);
		writeFileSync(path, JSON.stringify(filled()));
		chmodSync(path, 0o644);
		const open = run('secrets', '--check', path);
		if (process.platform !== 'win32') expect(open.status).toBe(1);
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
		expect(codeSql({ code: CODE, now: 1000 }).after.map((c) => all(sqlite, c.sql))).toEqual([[{ n: 1 }]]);
		// 使われていないコードがあれば、もう1つは作らない。新しいファイルのコードが使えないことは、確かめで分かる
		flow(sqlite, codeSql({ code: 'MNPQRSTUVWXY', now: 2000 }));
		expect(codeSql({ code: 'MNPQRSTUVWXY', now: 2000 }).after.map((c) => all(sqlite, c.sql))).toEqual([[{ n: 0 }]]);
		expect(all(sqlite, 'SELECT code, created_by, created_at, max_uses, used_count FROM invites')).toEqual([{ code: CODE, created_by: OFFICE_ID, created_at: 1000, max_uses: 1, used_count: 0 }]);

		person(sqlite, 'me', NAME);
		person(sqlite, 'other', '参加者999999');
		// まだコードを使っていない
		flow(sqlite, roleSql({ name: NAME }));
		expect(operators(sqlite)).toEqual([]);
		expect(await useInvite(db, CODE)).toBe(true);
		flow(sqlite, roleSql({ name: NAME }));
		expect(operators(sqlite), '使った人が、まだ書かれていない').toEqual([]);
		await recordInviteUser(db, CODE, 'me', 3000);
		const role = roleSql({ name: NAME });
		// ほかの人の名前、いない人の名前では、何も変わらない
		for (const name of ['参加者999999', '参加者000001']) flow(sqlite, roleSql({ name }));
		expect(operators(sqlite)).toEqual([]);
		// 確かめの SELECT は、人数と時刻だけを返す（コード、名前、内部の番号を画面に出さない）
		expect(role.before.map((c) => all(sqlite, c.sql))).toEqual([[{ n: 1, registered: '1970-01-01 09:00:00' }]]);
		expect(roleSql({ name: '参加者999999' }).before.map((c) => all(sqlite, c.sql)[0].n)).toEqual([0]);
		flow(sqlite, role);
		flow(sqlite, role);
		expect(operators(sqlite)).toEqual(['me']);
		expect(role.after.map((c) => all(sqlite, c.sql))).toEqual([[{ operators: 1, honnin: 1 }]]);

		// 運営がいれば、コードも運営も増やさない
		flow(sqlite, codeSql({ code: 'MNPQRSTUVWXY', now: 4000 }));
		expect(all(sqlite, 'SELECT count(*) AS n FROM invites')).toEqual([{ n: 1 }]);
		sqlite.exec(`INSERT INTO invites (code, created_by, created_at, used_count) VALUES ('NPQRSTUVWXYZ', '${OFFICE_ID}', 1, 1); INSERT INTO invite_uses (user_id, code, used_at) VALUES ('other', 'NPQRSTUVWXYZ', 1)`);
		flow(sqlite, roleSql({ name: '参加者999999' }));
		expect(operators(sqlite)).toEqual(['me']);
	});

	test('自分で決めた名前の人も、その名前で運営にできる（Issue #290）', async () => {
		const { sqlite, db } = openMemoryDb();
		flow(sqlite, codeSql({ code: CODE, now: 1000 }));
		person(sqlite, 'me', 'さくら');
		expect(await useInvite(db, CODE)).toBe(true);
		await recordInviteUser(db, CODE, 'me', 3000);
		flow(sqlite, roleSql({ name: 'さくら' }));
		expect(operators(sqlite)).toEqual(['me']);
		for (const name of ['さくら ', 'Ｔａｒｏ', '運営', "さ'--"]) expect(() => roleSql({ name }), name).toThrow();
	});

	test('ほかの人が作ったコードで登録した人は、運営にしない', () => {
		const { sqlite } = openMemoryDb();
		flow(sqlite, codeSql({ code: CODE, now: 1000 }));
		person(sqlite, 'me', NAME);
		person(sqlite, 'op', '参加者999999');
		sqlite.exec("INSERT INTO invites (code, created_by, created_at, used_count) VALUES ('NPQRSTUVWXYZ', 'op', 1, 1); INSERT INTO invite_uses (user_id, code, used_at) VALUES ('me', 'NPQRSTUVWXYZ', 1)");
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
		// 確かめのファイルは --command で流すので、コードを入れない
		expect(read('operator-code-ato.sql')).not.toContain(code);
		const { sqlite } = openMemoryDb();
		sqlite.exec(read('operator-code-nagasu.sql'));
		expect(all(sqlite, 'SELECT code FROM invites')).toEqual([{ code }]);

		expect(run('operator', '--step', 'role', '--name', NAME, '--out', dir).status).toBe(0);
		for (const f of ['operator-role-mae.sql', 'operator-role-nagasu.sql', 'operator-role-ato.sql', 'operator-code-ato.sql']) sqlite.exec(read(f));
		for (const args of [['--step', 'role'], ['--step', 'x'], ['--step', 'code', '--name', NAME], []]) expect(run('operator', ...args, '--out', join(dir, 'y')).status, args.join(' ')).toBe(2);
		expect(existsSync(join(dir, 'y'))).toBe(false);
	}, 120_000);
});
