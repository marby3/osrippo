// Issue #313 基準3：いまのバージョンは、いちばん新しい更新の版。版の重複と、順の間違いを見つける
import { expect, test } from 'vitest';
import { CURRENT_VERSION, UPDATES } from './koushin';

const parts = (version: string) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(version)!.slice(1).map(Number);
const newer = (a: string, b: string) => {
	const [x, y] = [parts(a), parts(b)];
	const i = x.findIndex((n, k) => n !== y[k]);
	return i >= 0 && x[i] > y[i];
};

test('基準3：更新は新しい順で、版は重ならず、日付は戻らない。いまのバージョンは、いちばん新しい版', () => {
	for (const u of UPDATES) {
		expect(u.version).toMatch(/^v\d+\.\d+\.\d+$/);
		expect(new Date(`${u.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(u.date);
		expect([u.added, u.changed, u.fixed].flatMap((x) => x ?? []).length, u.version).toBeGreaterThan(0);
	}
	UPDATES.slice(1).forEach((older, i) => {
		expect(newer(UPDATES[i].version, older.version), `${UPDATES[i].version} と ${older.version}`).toBe(true);
		expect(UPDATES[i].date >= older.date, `${UPDATES[i].version} の日付`).toBe(true);
	});
	expect(UPDATES.every((u) => u.version === CURRENT_VERSION || newer(CURRENT_VERSION, u.version))).toBe(true);
});
