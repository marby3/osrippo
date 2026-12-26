// Issue #295 基準9・11・12：期間の文は、会期の決まりの値から作る
import { expect, test } from 'vitest';
import { sessionAt } from '../domain/session';
import { ja } from './ja';

const at = (d: string) => sessionAt(Date.parse(`${d}T12:00:00+09:00`), null);

test('いまの期間と、その最後の日', () => {
	expect(ja.period.now(at('2027-01-14'))).toEqual(['いまは発議', '（1月14日まで）']);
	expect(ja.period.now(at('2027-01-15'))).toEqual(['いまは質疑と修正', '（1月21日まで）']);
	expect(ja.period.now(at('2027-02-28'))).toEqual(['いまは採決', '（2月28日まで）']);
});

test('開発用の短い会期は、時刻で出す', () => {
	const s = sessionAt(40 * 60 * 1000 * 700_000, 40);
	expect(ja.period.now(s).join('')).toMatch(/^いまは発議（\d+時\d\d分まで）$/);
});

test('質疑と修正案：始まる前と、終わったあと', () => {
	const s = at('2027-02-03');
	expect(ja.period.window('question', s, false)).toBe('この法案に質疑を書けるのは、2月15日から2月21日までです。');
	expect(ja.period.window('question', s, true)).toBe('この法案の質疑の受け付けは、2月21日で終わりました。');
	expect(ja.period.window('amendment', s, false)).toBe('この法案に修正案を出せるのは、2月15日から2月21日までです。');
	expect(ja.period.window('amendment', s, true)).toBe('この法案の修正案の受け付けは、2月21日で終わりました。');
});
