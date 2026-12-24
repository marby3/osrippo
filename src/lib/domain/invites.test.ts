// 招待コードの形と、運営が入れる数（信頼の境界。Issue #199・#274）
import { expect, test } from 'vitest';
import { generateInviteCode, isInviteCode, parseInviteCount, parseInviteMax } from './invites';

test('使える人数は1〜1000の整数。何も入れなければ1', () => {
	for (const empty of [null, '', ' ']) expect(parseInviteMax(empty)).toBe(1);
	for (const [raw, n] of [['1', 1], [' 50 ', 50], ['1000', 1000]] as const) expect(parseInviteMax(raw)).toBe(n);
	for (const bad of ['0', '-1', '1001', '1.5', '01', '1e3', '10人', '１０', '99999999999999999999']) expect(parseInviteMax(bad), bad).toBeNull();
});

test('作る数は1〜20の整数。空は断る', () => {
	expect(parseInviteCount('20')).toBe(20);
	for (const bad of ['', '0', '21', '1.5', '01']) expect(parseInviteCount(bad), bad).toBeNull();
});

test('作ったコードは、確かめる決まりに合う', () => {
	for (let i = 0; i < 100; i++) expect(isInviteCode(generateInviteCode())).toBe(true);
});
