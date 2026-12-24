// Issue #295 基準5・6：サンプルへの入口は、本物が5件以上になったら消える。非表示と、保存前の法案は数えない
import { beforeEach, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openMemoryDb } from './memory';
import type { Db } from '../server/law';
import { billSampleShown, issueSampleShown } from '../server/samples';

const T0 = Date.UTC(2030, 4, 3);
let sqlite: DatabaseSync;
let db: Db;
const run = (sql: string, ...p: (string | number | null)[]) => sqlite.prepare(sql).run(...p);

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	run("INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'u1', 'u1@test.invalid', ?, ?)", T0, T0);
});

const addIssue = (id: number) => run("INSERT INTO issues (id, user_id, title, affected, example, created_at) VALUES (?, 'u1', '課題', '人', '例', ?)", id, T0);

test('課題：4件までは出し、5件で消える。非表示になって減ると、また出る', async () => {
	expect(await issueSampleShown(db)).toBe(true);
	for (const id of [1, 2, 3, 4]) addIssue(id);
	expect(await issueSampleShown(db)).toBe(true);
	addIssue(5);
	expect(await issueSampleShown(db)).toBe(false);
	run("UPDATE issues SET status = 'hidden', status_actor = 'operator', status_changed_at = 0 WHERE id = 5");
	expect(await issueSampleShown(db)).toBe(true);
});

test('法案：4本までは出し、5本で消える。保存していない下書きと非表示は数えない', async () => {
	const add = (id: number, rev: number) =>
		run("INSERT INTO bills (id, user_id, committee_id, kind, title, affected, side_effects, rev, created_at, updated_at) VALUES (?, 'u1', 1, 'amend', '案', '人', '副作用', ?, ?, ?)", id, rev, T0, T0);
	for (const id of [1, 2, 3, 4]) add(id, 1);
	add(5, 0);
	expect(await billSampleShown(db)).toBe(true);
	add(6, 1);
	expect(await billSampleShown(db)).toBe(false);
	run("UPDATE bills SET moderation_status = 'hidden', moderation_actor = 'operator', moderation_changed_at = 0 WHERE id = 6");
	expect(await billSampleShown(db)).toBe(true);
});
