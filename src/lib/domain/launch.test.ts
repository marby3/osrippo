// Issue #228 基準1・4：公開月（2027年1月）だけの参加の特例の判定（設計書 docs/spec/228.md）
import { expect, test } from 'vitest';
import { isLaunchSession, voterCutoff } from './launch';
import { billWaitUntil, checkPost, DAY, HOUR } from './limits';
import { sessionAt } from './session';

const jst = (s: string) => Date.parse(`${s}+09:00`);
const START = jst('2027-01-01T00:00:00');
const END = jst('2027-02-01T00:00:00');
/** 登録から1時間の人が、直近に n 件書いたあとの判定 */
const post = (now: number, n: number) => checkPost({ accountPostTimes: Array.from({ length: n }, (_, i) => now - i - 1), ipPosts: 0, registeredAt: now - HOUR }, now)?.kind ?? null;

test('基準1：1月は登録から1日で法案に関われ、課題は登録した直後から24時間に3件まで書ける', () => {
	for (const now of [START, jst('2027-01-14T12:00:00'), END - 1]) {
		// ちょうど1日で待ちが終わる。1ミリ秒前はまだ
		expect(billWaitUntil(now - DAY, now)).toBeNull();
		expect(billWaitUntil(now - DAY + 1, now)).not.toBeNull();
		expect([0, 1, 2, 3].map((n) => post(now, n))).toEqual([null, null, null, 'post-new']);
	}
	expect(billWaitUntil(START, START)).toBe(START + DAY);
	// 1日たつ前に1月が終わる人には、2月からの決まり（7日）の時刻を出す
	expect(billWaitUntil(END - DAY - 1, END - DAY)).toBe(END - 1);
	expect(billWaitUntil(END - DAY, END - DAY)).toBe(END + 6 * DAY);
	// 12月に登録した人には、7日を待たずに1月1日か、登録から1日の遅いほうからと出す。それより前に7日たつ人は、そのまま
	expect(billWaitUntil(jst('2026-12-31T12:00:00'), START - 1)).toBe(jst('2027-01-01T12:00:00'));
	expect(billWaitUntil(jst('2026-12-29T00:00:00'), START - 1)).toBe(START);
	expect(billWaitUntil(jst('2026-12-20T00:00:00'), jst('2026-12-22T00:00:00'))).toBe(jst('2026-12-27T00:00:00'));
});

test('基準4：1月の外は、7日の待ち、課題の上限、投票資格の区切りがふだんの決まりになる', () => {
	for (const now of [START - 1, END]) {
		expect(billWaitUntil(now, now)).not.toBeNull();
		expect([0, 1].map((n) => post(now, n))).toEqual([null, 'post-new']);
	}
	expect(billWaitUntil(END - DAY, END)).toBe(END + 6 * DAY);
	const [january, february, minute] = [sessionAt(START, null), sessionAt(END, null), sessionAt(START, 8)];
	expect([january, february, minute].map(isLaunchSession)).toEqual([true, false, false]);
	expect(voterCutoff(january)).toBe(jst('2027-01-22T00:00:00'));
	expect(voterCutoff(february)).toBe(END);
	expect(voterCutoff(minute)).toBe(minute.startsAt);
});
