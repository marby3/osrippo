// 公開から3か月の通し：2026年12月末〜2027年4月1日を、毎日の処理（Cron と同じ 0時1分）を回しながら、1つの DB で進める。
// 1月だけの決まり（docs/spec/228.md・278.md）から、ふだんの決まりへ、会期をまたいで正しく移ることを確かめる。会期ごとの細かい境目は、それぞれのテストにある
import { expect, test } from 'vitest';
import { candidacyOpen, electionOf, electionOpen } from '../domain/chairs';
import { sessionAt, type Session } from '../domain/session';
import { castChairVote, chairPowerOf, standForChair } from '../server/chairs';
import { proposeBill, setBillSupport } from '../server/bills';
import { replayOf } from '../server/kaiki';
import { runSessionEnd } from '../server/results';
import { castVote } from '../server/votes';
import { openMemoryDb } from './memory';

const jst = (s: string) => Date.parse(`${s}+09:00`);
const day = (d: string) => jst(`${d}T00:00:00`);
const noon = (d: string) => jst(`${d}T12:00:00`);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const COMMITTEE = 1;
const sessionsOf = (now: number) => {
	const session = sessionAt(now, null);
	return [session, sessionAt(session.startsAt - 1, null)] as const;
};

function world(skipped: readonly string[]) {
	const { sqlite, db } = openMemoryDb();
	sqlite.exec(
		"INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('issuer', 'i', 'i@test.invalid', 0, 0); INSERT OR IGNORE INTO committees (id, name) VALUES (1, '第1'); INSERT INTO issues (id, user_id, title, affected, example, topic_id, created_at) VALUES (1, 'issuer', '課題', '人', '例', NULL, 0); INSERT INTO solutions (id, issue_id, user_id, body, created_at) VALUES (1, 1, 'issuer', '解決策', 0);"
	);
	let clock = day('2026-12-27');
	let n = 0;
	/** at まで進める。通り過ぎた 0時1分ごとに毎日の処理を流す。skipped の日は、処理が動かなかったことにする */
	const goto = async (at: number) => {
		expect(at).toBeGreaterThanOrEqual(clock);
		let cron = day(new Date(clock + 9 * 60 * MINUTE).toISOString().slice(0, 10)) + MINUTE;
		if (cron < clock) cron += DAY;
		for (; cron <= at; cron += DAY) {
			if (!skipped.includes(new Date(cron + 9 * 60 * MINUTE).toISOString().slice(0, 10))) await runSessionEnd(db, cron);
		}
		// 同じ時刻の処理を2度流さない
		clock = at === cron - DAY ? at + 1 : at;
		return at;
	};
	const act = (id: string, at: number, kind = 'support_add') => sqlite.prepare("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES (?, ?, 'x', ?)").run(kind, id, at);
	const person = (joinedAt: number, actedAt: number | null = joinedAt) => {
		const id = `p${++n}`;
		sqlite.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, ?, 0)').run(id, id, `${id}@test.invalid`, joinedAt);
		if (actedAt !== null) act(id, actedAt);
		return id;
	};
	const actorOf = (userId: string) => ({ userId, registeredAt: (sqlite.prepare('SELECT created_at AS t FROM user WHERE id = ?').get(userId) as { t: number }).t, ipHash: `ip-${userId}` });
	/** 新しい法律を作る法案を、3人の賛同で発議する */
	const propose = async (author: string, backers: string[], at: number) => {
		const title = `法律${++n}`;
		const id = Number(
			sqlite
				.prepare("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, created_at, updated_at) VALUES (?, 1, 'enact', 'draft', 1, 2, ?, 'a', 's', ?, ?)")
				.run(author, title, at, at).lastInsertRowid
		);
		sqlite.prepare("INSERT INTO bill_laws (bill_id, rev, seq, action, new_title) VALUES (?, 1, 0, 'enact', ?)").run(id, title);
		sqlite.prepare('INSERT INTO bill_solutions (bill_id, rev, seq, solution_id) VALUES (?, 1, 0, 1)').run(id);
		sqlite.prepare("INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, caption, body) VALUES (?, 1, 0, '1', 'add', '（目的）', ?)").run(id, JSON.stringify([{ num: '1', text: '本文', items: [] }]));
		for (const b of backers) await setBillSupport(db, actorOf(b), id, 1, 'add', at);
		expect(await proposeBill(db, actorOf(author), id, 1, 3, at)).toEqual({ ok: true });
		return id;
	};
	const vote = (userId: string, bill: number, choice: 'yes' | 'no', at: number) => castVote(db, actorOf(userId), ...sessionsOf(at), bill, choice, at, () => 0.5);
	const stand = (userId: string, at: number) => standForChair(db, actorOf(userId), COMMITTEE, ...sessionsOf(at), at);
	const candidateId = (userId: string, at: number) =>
		(sqlite.prepare('SELECT id FROM chair_candidates WHERE session_key = ? AND user_id = ?').get(electionOf(sessionAt(at, null), at).key, userId) as { id: number }).id;
	const elect = (voter: string, candidate: string, at: number) => castChairVote(db, actorOf(voter), COMMITTEE, sessionAt(at, null), candidateId(candidate, at), at);
	const question = (userId: string, bill: number, at: number) => {
		sqlite.prepare("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, ?, 'question', ?, '質疑', ?)").run(bill, sessionAt(at, null).key, userId, at);
		act(userId, at, 'question_post');
	};
	const one = (sql: string, ...p: (string | number)[]) => {
		const row = sqlite.prepare(sql).get(...p);
		return row ? { ...row } : null;
	};
	const result = (bill: number) => one('SELECT session_key AS session, outcome, yes, no, ref_yes AS refYes, ref_no AS refNo, participants, quorum FROM bill_results WHERE bill_id = ?', bill);
	const inForce = (bill: number) => one('SELECT count(*) AS n FROM if_laws WHERE bill_id = ?', bill)?.n === 1;
	const terms = () => sqlite.prepare("SELECT session_key AS s, user_id AS u FROM chair_terms WHERE role = 'chair' ORDER BY session_key").all().map((r) => [r.s, r.u]);
	const power = (userId: string, at: number) => chairPowerOf(db, userId, at, null);
	return { sqlite, db, goto, act, person, propose, vote, stand, elect, question, result, inForce, terms, power };
}

test.each([
	['毎日の処理が全部動いたとき', []],
	// 会期の終わりと1月の選挙の確定の日に動かなくても、次の日に追いつく
	['会期の終わりと1月15日の処理が動かなかったとき', ['2027-01-01', '2027-01-15', '2027-02-01', '2027-03-01', '2027-04-01']]
])('1月の特例の会期から、2月・3月のふだんの会期へ、続けて進む（%s）', async (_, skipped) => {
	const w = world(skipped);
	const late = skipped.length ? DAY : 0;

	// ---- 12月末：招待で先に入った人。12月のうちの発議は1月の会期に付く。12月には選挙がない
	const early = [1, 2, 3, 4].map(() => w.person(noon('2026-12-28')));
	await w.goto(noon('2026-12-30'));
	expect(await w.stand(early[0], noon('2026-12-30'))).toMatchObject({ ok: false });
	const bill0 = await w.propose(early[0], early.slice(1), noon('2026-12-30'));

	// ---- 1月：立候補（1〜7日）、投票（8〜14日）、15日から就任
	const people = Array.from({ length: 12 }, () => w.person(noon('2027-01-01'), noon('2027-01-02')));
	const [a, b, c] = people;
	await w.goto(noon('2027-01-03'));
	expect(await w.stand(a, noon('2027-01-03'))).toEqual({ ok: true });
	expect(await w.stand(b, noon('2027-01-03'))).toEqual({ ok: true });
	expect(await w.elect(c, a, noon('2027-01-03'))).toMatchObject({ ok: false });
	await w.goto(day('2027-01-08'));
	expect(await w.stand(c, day('2027-01-08'))).toMatchObject({ ok: false });
	for (const p of people.slice(1)) expect(await w.elect(p, a, day('2027-01-08'))).toEqual({ ok: true });

	// 発議の締切：14日の最後は1月の会期、15日の0時は2月の会期に付く
	await w.goto(day('2027-01-15') - 1);
	expect(await w.power(a, day('2027-01-15') - 1)).toBeNull();
	const billJan = await w.propose(b, people.slice(3, 6), day('2027-01-15') - 1);
	const billFeb = await w.propose(b, people.slice(3, 6), day('2027-01-15'));
	await w.goto(day('2027-01-15') + MINUTE + late);
	expect(w.terms()).toEqual([['2027-01', a]]);
	expect(await w.power(a, day('2027-01-15') + MINUTE + late)).toBe('chair');
	await w.goto(noon('2027-01-17'));
	for (const p of [a, b]) w.question(p, billJan, noon('2027-01-17'));

	// 票の資格：21日の最後までに登録と行動をした人は数え、22日の0時からの人は参考の票
	const inTime = w.person(day('2027-01-22') - 2, day('2027-01-22') - 1);
	const tooLate = w.person(day('2027-01-22'));
	expect(await w.vote(c, billJan, 'yes', day('2027-01-22') - 1)).toBe(false);
	await w.goto(day('2027-01-22'));
	for (const p of [...people.slice(6), inTime]) for (const bill of [bill0, billJan]) expect(await w.vote(p, bill, 'yes', day('2027-01-22'))).toBe(true);
	for (const p of people.slice(0, 5)) for (const bill of [bill0, billJan]) await w.vote(p, bill, 'yes', noon('2027-01-23'));
	for (const bill of [bill0, billJan]) expect(await w.vote(tooLate, bill, 'no', day('2027-02-01') - 1)).toBe(true);
	// 2月の会期に付いた法案は、1月には投票できない
	expect(await w.vote(c, billFeb, 'yes', noon('2027-01-25'))).toBe(false);

	// 2月の委員長の選挙（22日〜末日）。立候補は1月の質疑が要る
	await w.goto(noon('2027-01-25'));
	expect(await w.stand(c, noon('2027-01-25'))).toMatchObject({ ok: false, reason: 'noPost' });
	expect(await w.stand(a, noon('2027-01-25'))).toEqual({ ok: true });
	expect(await w.elect(c, a, noon('2027-01-28'))).toEqual({ ok: true });

	// ---- 2月1日：1月の結果、反映、委員長の交代
	await w.goto(day('2027-02-01'));
	expect(w.result(billJan)).toBeNull();
	// 数え終わるまでは「集計しています」と出す（Issue #311）
	const january = sessionAt(day('2027-01-20'), null);
	expect(await replayOf(w.db, january)).toMatchObject({ counting: true, bills: [], votes: [] });
	expect(await w.vote(c, billJan, 'no', day('2027-02-01'))).toBe(false);
	await w.goto(day('2027-02-01') + MINUTE + late);
	for (const bill of [bill0, billJan]) {
		expect(w.result(bill)).toMatchObject({ session: '2027-01', outcome: 'passed', no: 0, refYes: 0, refNo: 1, quorum: 10 });
		expect(w.inForce(bill)).toBe(true);
	}
	expect(w.result(billFeb)).toBeNull();
	const replay = await replayOf(w.db, january);
	expect(replay).toMatchObject({ counting: false });
	expect(replay.bills.map((b) => b.id)).toEqual([bill0, billJan]);
	// 法案のなかった12月は、集計中ではない
	expect(await replayOf(w.db, sessionAt(noon('2026-12-30'), null))).toMatchObject({ counting: false, bills: [] });
	expect(w.terms()).toEqual([['2027-01', a], ['2027-02', a]]);
	expect(await w.power(a, day('2027-02-01') + MINUTE + late)).toBe('chair');

	// ---- 2月：ふだんの決まり。1日の0時からの人は参考の票。月のはじめに選挙はない
	const febMember = w.person(day('2027-02-01') - 1);
	const febNew = w.person(day('2027-02-01'));
	for (const d of ['2027-02-03', '2027-02-10', '2027-02-21']) {
		expect(candidacyOpen(sessionAt(noon(d), null), noon(d)), d).toBe(false);
		expect(electionOpen(sessionAt(noon(d), null), noon(d)), d).toBe(false);
	}
	await w.goto(day('2027-02-15') - 1);
	const billFeb2 = await w.propose(c, people.slice(3, 6), day('2027-02-15') - 1);
	const billMar = await w.propose(c, people.slice(3, 6), day('2027-02-15'));
	await w.goto(noon('2027-02-18'));
	for (const p of [a, b]) w.question(p, billFeb, noon('2027-02-18'));
	await w.goto(day('2027-02-22'));
	const february = [billFeb, billFeb2];
	for (const p of [...people, tooLate, febMember]) for (const bill of february) expect(await w.vote(p, bill, bill === billFeb ? 'yes' : 'no', day('2027-02-22')), `${p} ${bill}`).toBe(true);
	for (const bill of february) expect(await w.vote(febNew, bill, 'yes', day('2027-03-01') - 1)).toBe(true);
	// 1月と2月で続けて2会期なので、a は3月の委員長になれない
	expect(await w.stand(a, noon('2027-02-23'))).toMatchObject({ ok: false, reason: 'consecutive' });
	expect(await w.stand(b, noon('2027-02-23'))).toEqual({ ok: true });
	expect(await w.elect(febMember, b, noon('2027-02-24'))).toEqual({ ok: true });
	expect(await w.elect(febNew, b, noon('2027-02-24'))).toMatchObject({ ok: false, reason: 'ineligible' });

	// ---- 3月1日（2月は28日まで）
	await w.goto(day('2027-03-01') + MINUTE + late);
	expect(w.result(billFeb)).toMatchObject({ session: '2027-02', outcome: 'passed', refYes: 1, quorum: 10 });
	expect(w.result(billFeb2)).toMatchObject({ session: '2027-02', outcome: 'rejected', refYes: 1 });
	expect([w.inForce(billFeb), w.inForce(billFeb2), w.result(billMar)]).toEqual([true, false, null]);
	expect(w.terms().slice(2)).toEqual([['2027-03', b]]);
	expect([await w.power(a, noon('2027-03-02')), await w.power(b, noon('2027-03-02'))]).toEqual([null, 'chair']);

	// ---- 3月：票が足りなければ廃案。31日まである月も同じ
	await w.goto(noon('2027-03-31'));
	expect(await w.vote(febNew, billMar, 'yes', day('2027-04-01') - 1)).toBe(true);
	await w.goto(day('2027-04-01') + MINUTE + late);
	expect(w.result(billMar)).toMatchObject({ session: '2027-03', outcome: 'lapsed', yes: 1, refYes: 0 });
	expect(w.terms()).toHaveLength(3);
	// もう一度流しても、何も変わらない
	const before = JSON.stringify([w.sqlite.prepare('SELECT * FROM bill_results').all(), w.sqlite.prepare('SELECT * FROM chair_elections').all(), w.sqlite.prepare('SELECT * FROM notifications').all()]);
	await runSessionEnd(w.db, noon('2027-04-03'));
	expect(JSON.stringify([w.sqlite.prepare('SELECT * FROM bill_results').all(), w.sqlite.prepare('SELECT * FROM chair_elections').all(), w.sqlite.prepare('SELECT * FROM notifications').all()])).toBe(before);
}, 60_000);
