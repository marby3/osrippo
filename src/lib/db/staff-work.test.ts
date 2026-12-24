// Issue #289 基準2・3・6・7：運営の画面で対応が要るものの数と、ヘッダーに出すかの判断（設計書 docs/spec/289.md）
import { expect, test } from 'vitest';
import { needsWork } from '../domain/reports';
import { menuState, unreadCount } from '../server/notification-page';
import { staffMenuOf, staffWorkCount } from '../server/staff-work';
import { NOW, S, world } from './staff-world';

const op = { userId: 'op', role: 'operator' as const };

test('対応が要るもの：自動で非表示、通報があって見えているもの、表示に戻したあとで通報されたもの', () => {
	const row = (status: string, fresh: number) => needsWork({ status: status as 'visible', fresh });
	expect([row('auto_hidden', 0), row('visible', 1), row('restored', 1)]).toEqual([true, true, true]);
	expect([row('visible', 0), row('restored', 0), row('hidden', 3), row('merged', 3)]).toEqual([false, false, false, false]);
});

test.each(['issue', 'solution', 'post', 'bill', 'amendment', 'commentary', 'toben'] as const)('基準2・3：ヘッダーの件数は、運営の画面の一覧から数えた数と同じ（%s）', async (kind) => {
	const w = world();
	expect(await staffWorkCount(w.db, op)).toBe(0);
	const make = w.make[kind];
	make('visible', null);
	make('visible', 50);
	const auto = make('auto_hidden', 50);
	make('hidden', 50);
	make('restored', 50);
	make('restored', 150);
	// 自分のものは対応できないので、数えない
	make('auto_hidden', 50, 'op');
	expect(await w.listed(op)).toBe(3);
	expect(await staffWorkCount(w.db, op)).toBe(3);
	// 同じものへの2つ目の通報で、数は増えない
	const [table, column] = { issue: ['reports', 'issue_id'], solution: ['solution_reports', 'solution_id'], post: ['post_reports', 'post_id'], bill: ['bill_reports', 'bill_id'], amendment: ['amendment_reports', 'amendment_id'], commentary: ['commentary_reports', 'commentary_id'], toben: ['toben_reports', 'target_id'] }[kind];
	const cols = w.sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name as string).filter((c) => c !== 'id');
	w.sqlite.prepare(`INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map((c) => (c === 'user_id' ? "'r2'" : c)).join(', ')} FROM ${table} WHERE ${column} = ?`).run(auto);
	expect(await staffWorkCount(w.db, op)).toBe(3);
});

test.each(['issue', 'solution', 'post', 'bill', 'amendment', 'commentary', 'toben'] as const)('一覧の上限（100件）を超えても、対応が要る古いものは、新しく通報されて済んだものに押し出されない（%s）', async (kind) => {
	const w = world();
	const make = w.make[kind];
	make('visible', 50);
	make('restored', 150);
	for (let i = 0; i < 101; i++) make('hidden', 1000 + i);
	// 済んだもの：表示に戻したあとの通報はない
	const at = { issue: 'issues.status_changed_at', solution: 'solutions.status_changed_at', post: 'posts.status_changed_at', bill: 'bills.moderation_changed_at', amendment: 'amendments.moderation_changed_at', commentary: 'expert_commentaries.moderation_changed_at', toben: 'toben_questions.moderation_changed_at' }[kind].split('.');
	const done = make('restored', 2000);
	w.sqlite.prepare(`UPDATE ${at[0]} SET ${at[1]} = 3000 WHERE id = ?`).run(done);
	expect(await staffWorkCount(w.db, op)).toBe(2);
	expect(await w.listed(op)).toBe(2);
});

test('基準2・6：確認中の法案は、関わっていないものだけを数える。法案の通報は、委員長には数えない', async () => {
	const w = world();
	w.make.review();
	w.make.review('op');
	w.make.bill('auto_hidden', 50);
	const chair = { userId: 'chair', role: 'chair' as const };
	expect([await staffWorkCount(w.db, op), await w.listed(op)]).toEqual([2, 2]);
	expect([await staffWorkCount(w.db, chair), await w.listed(chair)]).toEqual([2, 2]);
});

test('基準2・7：ふつうの参加者には何も返さず、文も増えない。役職と、いまの会期の委員長と代行中の理事にだけ返す', async () => {
	const w = world();
	w.make.issue('auto_hidden', 50);
	const menu = async (id: string, role: 'operator' | 'moderator' | null = null, now = NOW) => staffMenuOf(w.db, { id, role }, (await menuState(w.db, id, now, null)).term, now, null);
	expect(await menu('op', 'operator')).toEqual({ count: 1 });
	expect(await menu('op', 'moderator')).toEqual({ count: 1 });
	expect(await menu('r2')).toBeNull();
	const before = await w.statements(() => unreadCount(w.db, 'r2', NOW, null));
	const after = await w.statements(() => menu('r2'));
	expect(after).toEqual(before);
	// chair_terms を読む文は、もとからある1つだけ
	expect(after.filter((sql) => /chair_terms/.test(sql))).toHaveLength(1);
	expect(after.filter((sql) => /from "user"/i.test(sql))).toEqual([]);

	w.term('chair', 'chair', 0);
	w.term('r1', 'director', 1);
	// 期限の7日を過ぎていれば、理事が代行できる
	expect(await menu('chair')).toEqual({ count: 1 });
	expect(await menu('r1', null, S.startsAt + 1)).toBeNull();
	expect(await menu('r1')).toEqual({ count: 1 });
	// 任期が終わると出ない。締め出されているあいだも出ない
	expect(await menu('chair', null, S.endsAt)).toBeNull();
	w.sqlite.prepare("INSERT INTO bans (user_id, until, created_at) VALUES ('chair', ?, 0)").run(NOW + 1000);
	expect(await menu('chair')).toBeNull();
});
