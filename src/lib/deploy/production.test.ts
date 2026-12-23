// Issue #203 基準1：本番の設定（設計書 docs/spec/203.md の4）
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { productionProblems, readConfig } from './production';

const root = join(import.meta.dirname, '../../..');
type Env = Record<string, unknown> & { vars: Record<string, string>; secrets: { required: string[] }; d1_databases: Record<string, string>[] };
type Config = { env: { staging: Env; production: Env }; [key: string]: unknown };
const real = () => readConfig(readFileSync(join(root, 'wrangler.jsonc'), 'utf8')) as Config;
/** 本番の値が入ったあとの設定 */
function ready(): Config {
	const c = real();
	c.env.production.d1_databases[0].database_id = '12345678-1234-4234-8234-123456789abc';
	c.env.production.vars.TURNSTILE_SITE_KEY = '0x4AAAAAAABBBBBBBBCCCCCC';
	return c;
}

test('本番の設定は、D1 の ID とサイトキーを入れれば、そのまま出せる', () => {
	expect(productionProblems(ready())).toEqual([]);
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
		['NOINDEX', (p) => (p.vars.NOINDEX = '2027-01-01')],
		['TEST_LOGIN', (p) => (p.vars.TEST_LOGIN = '1')],
		['秘密の値', (p) => p.secrets.required.pop()],
		['env.production', (_, c) => delete (c.env as Partial<Config['env']>).production]
	];
	for (const [word, breakIt] of cases) {
		const c = ready();
		breakIt(c.env.production, c);
		const found = productionProblems(c);
		expect(found, `${word} ${breakIt}`).toHaveLength(1);
		expect(found[0]).toContain(word);
	}
	// 1月1日のあとで NOINDEX を消した設定も出せる
	const later = ready();
	delete later.env.production.vars.NOINDEX;
	expect(productionProblems(later)).toEqual([]);
});

test('手で wrangler deploy を流しても、仮の値のままなら止まる。手元とステージングは止めない', () => {
	const c = real();
	const command = (c.env.production.build as { command: string }).command;
	expect(c.build).toBeUndefined();
	expect(c.env.staging.build).toBeUndefined();
	const dir = mkdtempSync(join(tmpdir(), 'production-'));
	try {
		// wrangler と同じく、シェルで、設定のあるフォルダで流す。確かめる道具は、このリポジトリのものを使う
		for (const name of ['scripts', 'src', 'node_modules', 'package.json', 'tsconfig.json']) symlinkSync(join(root, name), join(dir, name));
		const run = (config: object) => {
			writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify(config));
			return spawnSync(command, { shell: true, cwd: dir, encoding: 'utf8' });
		};
		const placeholder = ready();
		placeholder.env.production.vars.TURNSTILE_SITE_KEY = 'undecided';
		const stopped = run(placeholder);
		expect(stopped.status).toBe(1);
		expect(stopped.stderr).toContain('サイトキー');
		expect(run(ready()).status).toBe(0);
	} finally {
		rmSync(dir, { recursive: true });
	}
}, 60_000);
