// Issue #366 結果の札と票の数の色（基準8・9）
import { expect, test } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { render } from 'svelte/server';

const SRC = new URL('../', import.meta.url).pathname;
const read = (path: string) => (existsSync(SRC + path) ? readFileSync(SRC + path, 'utf8') : '');
const tokens = Object.fromEntries([...read('styles/tokens.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));

/** WCAG のコントラスト比 */
function contrast(a: string, b: string): number {
	const luminance = (hex: string) =>
		[1, 3, 5]
			.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
			.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
			.reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('基準8：札の文字と地のコントラスト比は 4.5 以上。色は Tokens の変数だけ', () => {
	const css = read('components/ResultBadge.svelte');
	/** 札の見た目の決まりから、その役の色の変数を取り出す（斜線は2色ある） */
	const colors = (name: string, property: string) => {
		const rule = new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
		const lines = [...rule.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].filter((m) => (property === 'color' ? m[1] === 'color' : m[1].startsWith('background')));
		return lines.flatMap((m) => [...m[2].matchAll(/var\((--color-[\w-]+)\)/g)].map((v) => v[1]));
	};
	expect(colors('passed', 'background')).toEqual(['--color-support']);
	expect(new Set(colors('rejected', 'background'))).toEqual(new Set(['--color-oppose', '--color-del-text']));
	for (const name of ['passed', 'rejected', 'lapsed']) {
		const [text] = colors(name, 'color');
		const grounds = colors(name, 'background');
		for (const ground of grounds.length ? grounds : ['--color-bg']) expect(contrast(tokens[text], tokens[ground]), `${name} ${ground}`).toBeGreaterThanOrEqual(4.5);
	}
});

test('基準9：札・票の数・「わかる」の数は、印（アイコン）を足さず、文字と数で出る', async () => {
	const parts = import.meta.glob('./{ResultBadge,VoteCounts,CountLabel}.svelte');
	expect(Object.keys(parts)).toHaveLength(3);
	const html = async (name: string, props: Record<string, unknown>) => render(((await parts[`./${name}.svelte`]()) as { default: never }).default, { props: props as never }).body;
	const all = [
		await html('ResultBadge', { outcome: 'passed' }),
		await html('VoteCounts', { counts: { yes: 3, no: 2, abstain: 1 } }),
		await html('CountLabel', { label: 'わかる', count: 4 })
	];
	const text = all.map((h) => h.replace(/<!--.*?-->|<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
	expect(text).toEqual(['可決', '賛成 3 反対 2 棄権 1', 'わかる 4']);
	for (const h of all) expect(h).not.toMatch(/<(svg|img)/);
});
