// Issue #278：2027年1月だけの委員長選挙の時刻の決まり（設計書 docs/spec/278.md）。DB のテストは src/lib/server/launch-chair.test.ts
import { expect, test } from 'vitest';
import { candidacyOpen, candidacySteps, electionOf, electionOpen } from './chairs';
import { chairStartsAt, electionSkipped, LAUNCH_ELECTION } from './launch-chair';
import { sessionAt } from './session';

const jst = (s: string) => Date.parse(`${s}+09:00`);
const JAN1 = jst('2027-01-01T00:00:00');
const JAN8 = jst('2027-01-08T00:00:00');
const JAN15 = jst('2027-01-15T00:00:00');
const JAN22 = jst('2027-01-22T00:00:00');
const FEB1 = jst('2027-02-01T00:00:00');
const january = sessionAt(JAN1, null);

test('基準1〜3：1月の立候補は1日から8日の0時まで、投票は8日から15日の0時まで。22日からは、いつもの選挙', () => {
	const open = (now: number) => [candidacyOpen(january, now), electionOpen(january, now)];
	expect(open(JAN1 - 1)).toEqual([false, false]);
	expect(open(JAN1)).toEqual([true, false]);
	expect(open(JAN8 - 1)).toEqual([true, false]);
	expect(open(JAN8)).toEqual([false, true]);
	expect(open(JAN15 - 1)).toEqual([false, true]);
	expect(open(JAN15)).toEqual([false, false]);
	expect(open(JAN22 - 1)).toEqual([false, false]);
	expect(open(JAN22)).toEqual([true, true]);
	expect(open(jst('2027-01-27T00:00:00') - 1)).toEqual([true, true]);
	expect(open(jst('2027-01-27T00:00:00'))).toEqual([false, true]);
	expect(open(FEB1 - 1)).toEqual([false, true]);
	expect(open(FEB1)).toEqual([false, false]);
});

test('基準7：1月の2つの選挙は、鍵が違う。投票資格の区切りは8日と22日', () => {
	expect(electionOf(january, JAN1)).toBe(LAUNCH_ELECTION);
	expect(electionOf(january, JAN15 - 1)).toMatchObject({ launch: true, cutoff: JAN8 });
	expect(electionOf(january, JAN15)).toMatchObject({ key: '2027-01', launch: false, cutoff: JAN22, candidacyFrom: JAN22, votingFrom: JAN22, endsAt: FEB1 });
	// 会期の鍵（"2027-01" の形）と重ならない
	expect(LAUNCH_ELECTION.key).not.toMatch(/^\d{4}-\d{2}$/);
	expect(LAUNCH_ELECTION.key).not.toMatch(/^m\d+-\d+$/);
});

test('基準6：委員長の任期の始まりは、1月だけ15日。ほかは会期の始まり', () => {
	expect(chairStartsAt(january)).toBe(JAN15);
	for (const s of [sessionAt(JAN1 - 1, null), sessionAt(FEB1, null), sessionAt(JAN8, 8)]) expect(chairStartsAt(s)).toBe(s.startsAt);
});

test('12月の会期には選挙がない。最初と最後の時刻まで、立候補も投票も受け付けない', () => {
	const december = sessionAt(JAN1 - 1, null);
	expect(electionSkipped(december)).toBe(true);
	const mid = december.voteAt + (december.endsAt - december.voteAt) / 2;
	for (const now of [december.startsAt, december.voteAt, mid - 1, mid, JAN1 - 1]) expect([candidacyOpen(december, now), electionOpen(december, now)], String(now)).toEqual([false, false]);
	for (const s of [sessionAt(december.startsAt - 1, null), january, sessionAt(FEB1, null), sessionAt(jst('2027-12-25T00:00:00'), null), sessionAt(JAN1 - 1, 8)]) expect(electionSkipped(s), s.key).toBe(false);
	expect(electionOpen(sessionAt(december.startsAt - 1, null), december.startsAt - 1)).toBe(true);
});

test('基準9：11月までと2月より後の会期と、開発用の短い会期は、いつもの選挙だけ', () => {
	const sessions = [sessionAt(jst('2026-11-05T00:00:00'), null), sessionAt(FEB1, null), sessionAt(jst('2028-01-05T00:00:00'), null), sessionAt(JAN1, 8), sessionAt(JAN8, 1440)];
	for (const s of sessions) {
		const mid = s.voteAt + Math.floor((s.endsAt - s.voteAt) / 2);
		for (const now of [s.startsAt, s.startsAt + (s.voteAt - s.startsAt) / 3, s.voteAt - 1]) {
			expect(electionOf(s, now)).toEqual({ key: s.key, launch: false, candidacyFrom: s.voteAt, candidacyEnd: mid, votingFrom: s.voteAt, endsAt: s.endsAt, cutoff: s.startsAt });
			expect([candidacyOpen(s, now), electionOpen(s, now)]).toEqual([false, false]);
		}
		expect([candidacyOpen(s, s.voteAt), candidacyOpen(s, mid - 1), candidacyOpen(s, mid), electionOpen(s, s.endsAt - 1), electionOpen(s, s.endsAt)]).toEqual([true, true, false, true, false]);
	}
});

test('基準1・8：わたしの記録の条件は、1月の選挙の期間と、登録から1日で決まる', () => {
	const checks = { staff: false, posted: true, chairedTwice: false };
	const undone = (now: number, registeredAt: number) => candidacySteps(checks, january, now, registeredAt).filter((s) => !s.done).map((s) => s.key);
	const joined = jst('2027-01-03T12:00:00');
	const day = 24 * 60 * 60 * 1000;
	expect(undone(joined + day - 1, joined)).toEqual(['registered']);
	expect(undone(joined + day, joined)).toEqual([]);
	expect(undone(JAN8 - 1, joined)).toEqual([]);
	expect(undone(JAN8, joined)).toEqual(['period']);
});
