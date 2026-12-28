// Issue #398 基準3：ホームに載せる招待コード。運営が載せると決めて作った、まだ使えるコードだけを返す
import { expect, test } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { createInvites, homeInvite, inviteList, revokeInvite, useInvite } from './invites';

function open() {
	const m = openMemoryDb();
	m.sqlite.exec("INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('op', 'op', 'op@x', 0, 0)");
	return m;
}

test('載せると決めたコードだけを返す。ふつうに作ったコードは返さない', async () => {
	const { db } = open();
	await createInvites(db, 'op', 2, 30, 10);
	expect(await homeInvite(db)).toBeNull();
	const [code] = await createInvites(db, 'op', 1, 30, 5, true);
	expect(await homeInvite(db)).toBe(code);
	expect((await inviteList(db)).filter((v) => v.onHome).map((v) => v.code)).toEqual([code]);
});

test('使い切ったコードと止めたコードは返さず、残っているうちの新しいものを返す', async () => {
	const { db } = open();
	const [old] = await createInvites(db, 'op', 1, 30, 1, true);
	const [middle] = await createInvites(db, 'op', 1, 1, 2, true);
	const [latest] = await createInvites(db, 'op', 1, 30, 3, true);
	expect(await homeInvite(db)).toBe(latest);
	await revokeInvite(db, latest, 9);
	expect(await homeInvite(db)).toBe(middle);
	await useInvite(db, middle);
	expect(await homeInvite(db)).toBe(old);
	await revokeInvite(db, old, 9);
	expect(await homeInvite(db)).toBeNull();
});
