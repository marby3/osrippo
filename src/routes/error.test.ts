// Issue #287：失敗したときの画面（設計書 docs/spec/287.md）。流れは e2e/ayamari.spec.ts
import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import { ja } from '#lib/copy/ja.ts';
import { showOriginals } from '#lib/server/log.ts';

const held = vi.hoisted(() => {
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env: {} };
	return { page: { status: 500, error: null as unknown } };
});
vi.mock('$app/state', () => ({ page: held.page }));
vi.mock('$app/server', () => ({ getRequestEvent: () => null }));
const ErrorPage = (await import('./+error.svelte')).default;
const { handleError } = await import('../hooks.server');
showOriginals(false);

const event = { request: new Request('http://localhost/himitsu-no-michi'), route: { id: '/himitsu' } };
const handled = (caught: object) => handleError({ ...caught, event } as never) as { message: string; detail?: string };
/** 描いた画面（題名も） */
const shown = (status: number, caught: object) => {
	Object.assign(held.page, { status, error: { status, ...handled(caught) } });
	const { head, body } = render(ErrorPage as never, { props: {} as never });
	// 文ごとに分けた span は、つなげて見る
	return (head + body).replace(/<\/?span[^>]*>/g, '');
};
const app = (status: number, message = `Error: ${status}`) => ({ kind: 'app', error: { status, message } });
const framework = (status: number, message: string) => ({ kind: 'framework', error: { status, message } });

test('基準5：道がない 404 と、権限がない 404 は、画面もページのデータも同じ', () => {
	expect(handled(framework(404, 'Not Found'))).toEqual(handled(app(404)));
	const html = shown(404, app(404));
	expect(html).toBe(shown(404, framework(404, 'Not Found')));
	expect(html).toContain('ページが見つかりません');
	for (const href of ['/', '/hourei', '/kadai', '/toiawase']) expect(html).toContain(`href="${href}"`);
	expect(html).toContain('name="robots" content="noindex"');
});

test('基準6：番号ごとに、何をすればよいかが出る。中身、道、番号、英語の文は出ない', () => {
	const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
	const cases: [number, object, string][] = [
		[403, app(403), 'この操作はできません'],
		[400, app(400), '送られた内容を受け付けられませんでした'],
		[405, framework(405, 'Method Not Allowed'), '送られた内容を受け付けられませんでした'],
		[400, { kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues: ['himitsu'] }, '送られた内容を受け付けられませんでした'],
		[500, { kind: 'unknown', error: new Error('himitsu') }, 'ページを表示できませんでした'],
		[503, app(503, 'himitsu upstream'), 'ページを表示できませんでした']
	];
	for (const [status, caught, heading] of cases) {
		const html = shown(status, caught);
		expect(html).toContain(heading);
		expect(html, heading).not.toMatch(/himitsu|Error|Not Found|Bad Request|Method|Internal|\b[45]\d\d\b/);
		expect(JSON.stringify(handled(caught))).not.toMatch(/himitsu|Error|Bad|Method|Internal/);
	}
	quiet.mockRestore();
});

test('コードが日本語で付けた文は、失わずに出す', () => {
	expect(shown(500, app(500, ja.login.failed))).toContain(ja.login.failed);
	// 思わぬ失敗の文は、日本語でも出さない
	const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
	expect(shown(500, { kind: 'unknown', error: new Error('秘密の中身') })).not.toContain('秘密');
	quiet.mockRestore();
});

test('基準7：最後の1枚（error.html）は日本語で、外のものに頼らず、失敗の中身を入れない。文と色は、ja.ts と tokens.css にそろう', () => {
	const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
	const html = read('../error.html');
	expect(html).toContain('<html lang="ja">');
	expect(html).toContain('name="robots" content="noindex"');
	expect(html).not.toMatch(/https?:|<script|<img|@import|url\(|%sveltekit/);
	const text = html.replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, '').replace(/<title>[\s\S]*?<\/title>/, '').replace(/<[^>]*>/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
	const t = ja.errors;
	expect(text).toEqual([ja.siteName, t.plain.heading, t.plain.body, t.reload, t.home, t.contact]);
	expect(/<title>([^<]*)</.exec(html)?.[1]).toBe(t.pageTitle(t.plain.heading));
	const tokens = new Map([...read('../lib/styles/tokens.css').matchAll(/(--color-[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
	const used = [...html.matchAll(/(--color-[a-z-]+):\s*([^;]+);/g)];
	expect(used.length).toBeGreaterThan(0);
	for (const [, name, value] of used) expect(value, name).toBe(tokens.get(name));
	// 色は、上の変数を通してだけ使う
	expect(html.replace(/<!--[\s\S]*?-->/g, '').replace(/--color-[a-z-]+:\s*[^;]+;/g, '')).not.toMatch(/#[0-9a-f]{3,8}\b|rgb/i);
});
