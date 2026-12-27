// Issue #203 基準1：本番の設定（設計書 docs/spec/203.md の4）
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { productionProblems, readConfig } from './production';

const root = join(import.meta.dirname, '../../..');
type Env = Record<string, unknown> & { vars: Record<string, string>; secrets: { required: string[] }; d1_databases: Record<string, string>[] };
type Config = { env: { staging: Env; production: Env }; [key: string]: unknown };
const real = () => readConfig(readFileSync(join(root, 'wrangler.jsonc'), 'utf8')) as Config;
const BEFORE = Date.parse('2026-12-27T12:00:00+09:00');
const OPEN = Date.parse('2027-01-01T00:00:00+09:00');
/** 本番の値が入ったあとの設定 */
function ready(): Config {
	const c = real();
	c.env.production.d1_databases[0].database_id = '12345678-1234-4234-8234-123456789abc';
	c.env.production.vars.TURNSTILE_SITE_KEY = '0x4AAAAAAABBBBBBBBCCCCCC';
	return c;
}

test('本番の設定は、D1 の ID とサイトキーを入れれば、そのまま出せる', () => {
	expect(productionProblems(ready(), BEFORE)).toEqual([]);
	const { staging, production } = real().env;
	expect(production.secrets.required).toEqual(expect.arrayContaining(staging.secrets.required));
	expect(production.secrets.required).toContain('MIRROR_TOKEN');
	expect(production.send_email).toEqual(staging.send_email);
	expect(production.triggers).toEqual(staging.triggers);
	expect(production.vars).toMatchObject({ NOINDEX: '2027-01-01T00:00:00+09:00' });
	// 開いた URL は記録に残さない
	expect(production.observability).toEqual({ enabled: true, logs: { invocation_logs: false } });
});

test('仮の値と、閉じ忘れ、書き忘れを見つける', () => {
	const cases: [string, (p: Env, c: Config) => void][] = [
		['D1', (p) => (p.d1_databases[0].database_id = '00000000-0000-0000-0000-000000000000')],
		['D1', (p) => (p.d1_databases[0].database_id = 'undecided')],
		['D1', (p, c) => (p.d1_databases[0].database_id = c.env.staging.d1_databases[0].database_id)],
		['D1', (p) => (p.d1_databases = [])],
		['サイトキー', (p) => (p.vars.TURNSTILE_SITE_KEY = 'undecided')],
		['サイトキー', (p) => (p.vars.TURNSTILE_SITE_KEY = '1x00000000000000000000AA')],
		['サイトキー', (p, c) => (p.vars.TURNSTILE_SITE_KEY = c.env.staging.vars.TURNSTILE_SITE_KEY)],
		['サイトキー', (p) => delete p.vars.TURNSTILE_SITE_KEY],
		['workers_dev', (p) => (p.workers_dev = true)],
		// 書かないと、top-level の true を引き継ぐ
		['workers_dev', (p) => delete p.workers_dev],
		['preview_urls', (p) => delete p.preview_urls],
		['ドメイン', (p) => delete p.routes],
		['LINE_LOGIN', (p) => delete p.vars.LINE_LOGIN],
		['YAHOO_LOGIN', (p) => delete p.vars.YAHOO_LOGIN],
		['GITHUB_LOGIN', (p) => delete p.vars.GITHUB_LOGIN],
		['NOINDEX', (p) => (p.vars.NOINDEX = '2027-01-01')],
		// 一般公開の前に、検索に載る設定で出さない
		['NOINDEX', (p) => delete p.vars.NOINDEX],
		['NOINDEX', (p) => (p.vars.NOINDEX = '0')],
		['NOINDEX', (p) => (p.vars.NOINDEX = '2026-12-01T00:00:00+09:00')],
		// 日時の打ち間違い（1日早い、9時間遅い、1年遅い）
		['NOINDEX', (p) => (p.vars.NOINDEX = '2026-12-31T00:00:00+09:00')],
		['NOINDEX', (p) => (p.vars.NOINDEX = '2027-01-01T00:00:00Z')],
		['NOINDEX', (p) => (p.vars.NOINDEX = '2028-01-01T00:00:00+09:00')],
		// 動かすときと同じ形の決まりで見る
		['NOINDEX', (p) => (p.vars.NOINDEX = '2027-13-01T00:00:00+09:00')],
		['NOINDEX', (p) => (p.vars.NOINDEX = '1')],
		['triggers', (p) => delete p.triggers],
		['triggers', (p) => (p.triggers = { crons: [] })],
		['invocation_logs', (p) => delete p.observability],
		['invocation_logs', (p) => (p.observability = { enabled: true })],
		['TEST_LOGIN', (p) => (p.vars.TEST_LOGIN = '1')],
		['秘密の値', (p) => p.secrets.required.pop()],
		['env.production', (_, c) => delete (c.env as Partial<Config['env']>).production]
	];
	for (const [word, breakIt] of cases) {
		const c = ready();
		breakIt(c.env.production, c);
		const found = productionProblems(c, BEFORE);
		expect(found, `${word} ${breakIt}`).toHaveLength(1);
		expect(found[0]).toContain(word);
	}
	// Z の付いた日時も、動かすときと同じく使える
	const utc = ready();
	utc.env.production.vars.NOINDEX = '2026-12-31T15:00:00Z';
	expect(productionProblems(utc, BEFORE)).toEqual([]);
	// 1月1日 0:00 からは、過ぎた日時のままでも、消しても出せる。形の違う値は、いつまでも載らないので断る
	expect(productionProblems(ready(), OPEN)).toEqual([]);
	const later = ready();
	delete later.env.production.vars.NOINDEX;
	expect(productionProblems(later, OPEN - 1)).toHaveLength(1);
	expect(productionProblems(later, OPEN)).toEqual([]);
	for (const bad of ['2027-01-01', '2028-01-01T00:00:00+09:00', '1']) {
		later.env.production.vars.NOINDEX = bad;
		expect(productionProblems(later, OPEN), bad).toHaveLength(1);
	}
});

test('手で wrangler deploy を流しても、仮の値のままなら止まる。手元とステージングは止めない', () => {
	const c = real();
	const command = (c.env.production.build as { command: string }).command;
	expect(c.build).toBeUndefined();
	expect(c.env.staging.build).toBeUndefined();
	const dir = mkdtempSync(join(tmpdir(), 'production-'));
	try {
		// wrangler と同じく、シェルで、設定のあるフォルダで流す。確かめる道具は、このリポジトリのものを使う
		// フォルダは junction（Windows でも、管理者の権限なしで作れる）。ファイルは写す
		for (const name of ['scripts', 'src', 'node_modules']) symlinkSync(join(root, name), join(dir, name), 'junction');
		for (const name of ['package.json', 'tsconfig.json']) copyFileSync(join(root, name), join(dir, name));
		const run = (config: object) => {
			writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify(config));
			return spawnSync(command, { shell: true, cwd: dir, encoding: 'utf8' });
		};
		const placeholder = ready();
		placeholder.env.production.vars.TURNSTILE_SITE_KEY = 'undecided';
		const stopped = run(placeholder);
		expect(stopped.status).toBe(1);
		expect(stopped.stderr).toContain('サイトキー');
		// Yahoo! のアイコンはリポジトリにないので、ビルドに入っていなければ止まる（docs/spec/253.md）
		const noIcon = run(ready());
		expect(noIcon.status).toBe(1);
		expect(noIcon.stderr).toContain('yahoo.svg');
		mkdirSync(join(dir, '.svelte-kit/cloudflare'), { recursive: true });
		writeFileSync(join(dir, '.svelte-kit/cloudflare/yahoo.abc123.svg'), '<svg/>');
		expect(run(ready()).status).toBe(0);
	} finally {
		rmSync(dir, { recursive: true });
	}
}, 60_000);
