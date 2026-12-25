// Issue #329 基準6：くじの乱数（設計書 docs/spec/329.md の11）
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { secureRandom } from './random';

afterEach(() => vi.restoreAllMocks());

const filled = (value: number) =>
	vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
		(array as unknown as Uint32Array).fill(value);
		return array;
	});

test('crypto.getRandomValues から、0 以上 1 未満の値を作る', () => {
	filled(0);
	expect(secureRandom()).toBe(0);
	filled(0xffffffff);
	expect(secureRandom()).toBeLessThan(1);
	expect(secureRandom()).toBeGreaterThan(0.999);
	filled(0x80000000);
	expect(secureRandom()).toBe(0.5);
});

test('サーバーのコードと画面の道は、Math.random を使わない', () => {
	const root = join(import.meta.dirname, '../..');
	const files = ['lib/server', 'routes', 'worker'].flatMap((dir) =>
		readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
			.filter((f) => /\.(ts|svelte)$/.test(f) && !f.endsWith('.test.ts'))
			.map((f) => join(dir, f))
	);
	expect(files.length).toBeGreaterThan(50);
	expect(files.filter((f) => readFileSync(join(root, f), 'utf8').includes('Math.random'))).toEqual([]);
});
