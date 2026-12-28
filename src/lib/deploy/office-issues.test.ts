// Issue #399：運営が用意した課題を入れる SQL と、その課題の見え方
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { validateIssue } from '../domain/issues';
import { parseQuery } from '../domain/search';
import type { Db } from '../server/law';
import { getIssue, listIssues, setSupport } from '../server/issues';
import { issueSampleShown } from '../server/samples';
import { OFFICE_ISSUES, officeIssuesSql } from './office-issues';
import { codeSql } from './operator';

const NOW = Date.UTC(2026, 11, 30);
const ALL = { sort: 'new', topic: 'all', solutions: false, bills: false, q: '', page: 1 } as const;
let sqlite: DatabaseSync;
let db: Db;
const flow = (made: { statements: string[] }) => made.statements.forEach((s) => sqlite.exec(s));
const n = (sql: string) => Number((sqlite.prepare(sql).get() as { n: number }).n);

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	sqlite.exec("INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'u1', 'u1@x', 1, 1)");
	flow(codeSql({ code: 'ABCDEFGHJKLM', now: 1000 }));
});

test('基準1：3つ入り、運営が用意した課題と分かる。ほかの人の課題には付かない', async () => {
	flow(officeIssuesSql({ now: NOW }));
	sqlite.exec(`INSERT INTO issues (user_id, title, affected, example, created_at) VALUES ('u1', 'ふつうの課題', '人', '例', ${NOW})`);
	const { rows } = await listIssues(db, ALL, null, NOW);
	expect(rows.map((r) => [r.title, r.office])).toEqual([['ふつうの課題', false], ...OFFICE_ISSUES.map((i) => [i.title, true]).reverse()]);
	for (const r of rows) expect((await getIssue(db, r.id, null))!.office).toBe(r.office);
});

test('基準2：投稿と同じ決まりに合い、検索で見つかり、「わかる」を押せる', async () => {
	flow(officeIssuesSql({ now: NOW }));
	for (const i of OFFICE_ISSUES) expect(validateIssue({ ...i, topic: '1' }, 1).ok, i.title).toBe(true);
	const search = parseQuery('割引');
	const found = await listIssues(db, ALL, null, NOW, search.ok ? search.words : []);
	expect(found.rows.map((r) => r.title)).toEqual([OFFICE_ISSUES[0].title]);
	const actor = { userId: 'u1', ipHash: 'ip', registeredAt: 1 };
	expect(await setSupport(db, actor, found.rows[0].id, 'add', NOW)).toMatchObject({ ok: true, count: 1 });
});

test('基準3：参加者に数える行動の記録を残さず、「わかる」は0', async () => {
	flow(officeIssuesSql({ now: NOW }));
	expect(n('SELECT count(*) AS n FROM actions')).toBe(0);
	expect(n('SELECT count(*) AS n FROM issue_supports')).toBe(0);
});

test('基準4：サンプルへの入口は残る', async () => {
	flow(officeIssuesSql({ now: NOW }));
	expect(await issueSampleShown(db)).toBe(true);
});

test('流し直しても増えない。事務局の行がなければ何も入れない', () => {
	const made = officeIssuesSql({ now: NOW });
	flow(made);
	flow(made);
	expect(n('SELECT count(*) AS n FROM issues')).toBe(3);
	expect(n("SELECT count(*) AS n FROM search_trigram WHERE kind = 'issue'")).toBe(9);
	expect(n("SELECT count(*) AS n FROM search_bigram WHERE kind = 'issue'")).toBe(9);
	expect(made.after.map((c) => n(c.sql))).toEqual([3, 9]);

	({ sqlite, db } = openMemoryDb());
	flow(made);
	expect(n('SELECT count(*) AS n FROM issues')).toBe(0);
});
