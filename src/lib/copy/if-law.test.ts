// Issue #293 基準6：画面と、外へ書き出す文に「IF世界」を残さない（「IF法律」と呼ぶ）
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('基準6：画面の文言、GitHub に書き出す文、README に「IF世界」が残らない', () => {
	for (const file of ['src/lib/copy/ja.ts', 'src/lib/domain/mirror.ts', 'README.md']) {
		const left = readFileSync(file, 'utf8')
			.split('\n')
			.filter((line) => line.includes('IF世界') && !(file.endsWith('.ts') && /^\s*(\/\/|\/?\*)/.test(line)));
		expect(left, file).toEqual([]);
	}
});
