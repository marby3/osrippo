// Issue #278：2027年1月だけ、委員長を1月のはじめに選ぶ（設計書 docs/spec/278.md）。時刻の決まりは src/lib/domain/launch-chair.test.ts。
// 特例を消すときは、このファイルも消す
import { expect, test } from 'vitest';
import { CHAIR_ACCOUNTS_PER_IP } from '../domain/chairs';
import { LAUNCH_ELECTION } from '../domain/launch-chair';
import { sessionAt, type Session } from '../domain/session';
import { candidacyChecks, castChairVote, chairPanelOf, chairPowerOf, electionPage, recallBlock, settleElection, settleLaunchElection, signRecall, standForChair, withdrawCandidacy } from '../server/chairs';
import { timedNotices } from '../server/notification-page';
import { runSessionEnd } from '../server/results';
import { chairRoleOf } from '../server/watashi';
import { openMemoryDb, type MemoryDb } from './memory';

const jst = (s: string) => Date.parse(`${s}+09:00`);
const DAY = 24 * 60 * 60 * 1000;
const JAN1 = jst('2027-01-01T00:00:00');
const JAN8 = jst('2027-01-08T00:00:00');
const JAN15 = jst('2027-01-15T00:00:00');
const JAN22 = jst('2027-01-22T00:00:00');
const FEB1 = jst('2027-02-01T00:00:00');
/** 確定できる最初の時刻（Cron の時刻と同じ） */
const SETTLE = JAN15 + 60_000;
const december = sessionAt(JAN1 - 1, null);
const january = sessionAt(JAN1, null);
const february = sessionAt(FEB1, null);
const COMMITTEE = 1;
const first = () => 0.1;

function world() {
	const { sqlite, db: raw } = openMemoryDb();
	const db = raw as MemoryDb;
	sqlite.exec("INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('issuer', 'i', 'i@test.invalid', 0, 0); INSERT OR IGNORE INTO committees (id, name) VALUES (1, '第1');");
	let n = 0;
	/** joinedAt に登録し、actedAt に「わかる」などをした人。actedAt が null なら何もしていない */
	const person = (joinedAt: number, actedAt: number | null = joinedAt, kind = 'support_add') => {
		const id = `p${++n}`;
		sqlite.prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, ?, 0)').run(id, `名前${n}`, `${id}@test.invalid`, joinedAt);
		if (actedAt !== null) sqlite.prepare("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES (?, ?, 'x', ?)").run(kind, id, actedAt);
		return id;
	};
	const actorOf = (userId: string, ipHash = `ip-${userId}`) => ({ userId, registeredAt: 0, ipHash });
	const stand = (userId: string, now: number, session = january, previous = december) => standForChair(db, actorOf(userId), COMMITTEE, session, previous, now);
	const candidate = async (now = JAN1 + 2 * DAY) => {
		const id = person(JAN1);
		expect(await stand(id, now)).toEqual({ ok: true });
		return id;
	};
	const candidateId = (userId: string, key = LAUNCH_ELECTION.key) => (sqlite.prepare('SELECT id FROM chair_candidates WHERE session_key = ? AND user_id = ?').get(key, userId) as { id: number }).id;
	const cast = (userId: string, id: number, now: number, ip?: string, session = january) => castChairVote(db, actorOf(userId, ip), COMMITTEE, session, id, now);
	const votes = async (candidate: string, count: number) => {
		for (let i = 0; i < count; i++) expect(await cast(person(JAN1), candidateId(candidate), JAN8)).toEqual({ ok: true });
	};
	const settle = (now = SETTLE, random = first) => settleLaunchElection(db, COMMITTEE, january, now, random);
	const all = (sql: string, ...params: string[]) => sqlite.prepare(sql).all(...params).map((r) => ({ ...r }));
	const terms = (session: Session = january) => all('SELECT user_id AS userId, role FROM chair_terms WHERE session_key = ? ORDER BY rank', session.key).map((r) => [r.userId, r.role]);
	const elections = () => all('SELECT session_key AS k, total_votes AS n FROM chair_elections ORDER BY session_key').map((r) => [r.k, r.n]);
	const question = (userId: string) => {
		const bill = Number(sqlite.prepare("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES ('issuer', 1, 'amend', 'proposed', 1, 2, 1, ?, '人', '副作用', 0, 0, 0)").run(`法案${++n}`).lastInsertRowid);
		sqlite.prepare("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, ?, 'question', ?, '質疑', 0)").run(bill, january.key, userId);
	};
	return { sqlite, db, person, actorOf, stand, candidate, candidateId, cast, votes, settle, all, terms, elections, question };
}
const closed = { ok: false, reason: 'closed' };

test('基準1・3：立候補は、1月に参加した人が、1月1日から8日の0時の前まで。運営はできない', async () => {
	const w = world();
	const a = w.person(JAN1);
	expect(await w.stand(a, JAN1 - 1)).toEqual(closed);
	expect(await w.stand(a, JAN8)).toEqual(closed);
	expect(await w.stand(a, JAN15 - 1)).toEqual(closed);
	expect(await w.stand(a, JAN15)).toEqual(closed);
	expect(await w.stand(a, JAN1)).toEqual({ ok: true });
	expect(await w.stand(a, JAN1 + 1)).toEqual({ ok: true });
	expect(w.all('SELECT session_key AS k, user_id AS u FROM chair_candidates')).toEqual([{ k: LAUNCH_ELECTION.key, u: a }]);

	// 質疑は要らない。何もしていない人、12月にだけ参加した人、立場を付けただけの人はできない
	for (const kind of ['issue_post', 'solution_post', 'support_add', 'bill_support_add']) expect(await w.stand(w.person(JAN1, JAN1, kind), JAN8 - 1), kind).toEqual({ ok: true });
	expect(await w.stand(w.person(JAN1, null), JAN8 - 1)).toEqual({ ok: false, reason: 'noJoin' });
	expect(await w.stand(w.person(JAN1 - DAY, JAN1 - 1), JAN8 - 1)).toEqual({ ok: false, reason: 'noJoin' });
	expect(await w.stand(w.person(JAN1, JAN1, 'violation'), JAN8 - 1)).toEqual({ ok: false, reason: 'noJoin' });
	// 12月に登録した人も、1月に参加すればできる
	expect(await w.stand(w.person(JAN1 - DAY, JAN1), JAN8 - 1)).toEqual({ ok: true });
	for (const role of ['moderator', 'operator']) {
		const staff = w.person(JAN1);
		w.sqlite.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, staff);
		expect(await w.stand(staff, JAN1)).toEqual({ ok: false, reason: 'staff' });
	}
	// わたしの記録の判定も同じ
	expect(await candidacyChecks(w.db, a, COMMITTEE, january, december, JAN1)).toEqual({ staff: false, posted: true, chairedTwice: false });

	// 取り下げは、立候補の期間だけ
	const withdraw = (now: number) => withdrawCandidacy(w.db, w.actorOf(a), COMMITTEE, january, now);
	for (const now of [JAN1 - 1, JAN8, JAN15, JAN22]) expect(await withdraw(now), String(now)).toBe(false);
	expect(await withdraw(JAN8 - 1)).toBe(true);
	expect(await withdraw(JAN8 - 1)).toBe(false);
});

test('基準2・3：投票は、1月8日 0時の前に登録と参加をした人が、15日の0時の前まで', async () => {
	const w = world();
	const [a, b] = [await w.candidate(), await w.candidate()];
	const [idA, idB] = [w.candidateId(a), w.candidateId(b)];
	const v = w.person(JAN8 - 1);
	expect(await w.cast(v, idA, JAN8 - 1)).toEqual(closed);
	expect(await w.cast(v, idA, JAN15)).toEqual(closed);
	expect(await w.cast(v, idA, JAN8)).toEqual({ ok: true });
	// 締切まで変えられ、1人1票
	expect(await w.cast(v, idB, JAN15 - 1)).toEqual({ ok: true });
	expect(w.all('SELECT session_key AS k, candidate_id AS c FROM chair_votes')).toEqual([{ k: LAUNCH_ELECTION.key, c: idB }]);
	expect((await electionPage(w.db, COMMITTEE, january, v, first, JAN15 - 1)).myVote).toBe(idB);

	const late = { ok: false, reason: 'lateJoin' };
	expect(await w.cast(w.person(JAN8), idA, JAN15 - 1)).toEqual(late);
	expect(await w.cast(w.person(JAN8 - 1, JAN8), idA, JAN15 - 1)).toEqual(late);
	expect(await w.cast(w.person(JAN1, null), idA, JAN15 - 1)).toEqual(late);
	// 12月に登録して参加した人は投票できる
	expect(await w.cast(w.person(JAN1 - 10 * DAY), idA, JAN8)).toEqual({ ok: true });
	const staff = w.person(JAN1);
	w.sqlite.prepare("UPDATE user SET role = 'moderator' WHERE id = ?").run(staff);
	expect(await w.cast(staff, idA, JAN8)).toEqual({ ok: false, reason: 'staff' });
	// 1回線の上限は、いつもの選挙と同じ
	for (let i = 0; i < CHAIR_ACCOUNTS_PER_IP; i++) expect(await w.cast(w.person(JAN1), idA, JAN8, 'line')).toEqual({ ok: true });
	expect(await w.cast(w.person(JAN1), idA, JAN8, 'line')).toEqual({ ok: false, refusal: { kind: 'chair-vote-ip' } });
});

test('基準4・6：15日 0時の1分あとに1度だけ確定する。その前は権限がない。くじを変えて何度走っても、最初の結果だけが残る', async () => {
	const w = world();
	const [a, b, c, d, e] = [await w.candidate(), await w.candidate(), await w.candidate(), await w.candidate(), await w.candidate()];
	for (const [who, n] of [[a, 5], [b, 4], [c, 3], [d, 2], [e, 1]] as const) await w.votes(who, n);
	for (const now of [JAN8, JAN15 - 1, JAN15, SETTLE - 1]) {
		await w.settle(now);
		expect(await chairPowerOf(w.db, a, now, null)).toBeNull();
	}
	expect([w.terms(), w.elections()]).toEqual([[], []]);
	expect(await chairPanelOf(w.db, COMMITTEE, january, JAN1)).toMatchObject({ chair: null, settling: false, vacancy: 'waiting' });
	expect(await chairPanelOf(w.db, COMMITTEE, january, JAN15 - 1)).toMatchObject({ settling: false, vacancy: 'waiting' });
	expect(await chairPanelOf(w.db, COMMITTEE, january, JAN15)).toMatchObject({ chair: null, settling: true });

	await w.settle();
	const result = [[a, 'chair'], [b, 'director'], [c, 'director'], [d, 'director']];
	expect(w.terms()).toEqual(result);
	expect(w.elections()).toEqual([[LAUNCH_ELECTION.key, 15]]);
	await w.settle(SETTLE + 1, () => 0.9);
	await runSessionEnd(w.db, SETTLE + DAY);
	expect(w.terms()).toEqual(result);
	expect(w.all("SELECT user_id AS u, kind AS k FROM notifications ORDER BY user_id")).toEqual([[a, 'chair_elected'], [b, 'director_elected'], [c, 'director_elected'], [d, 'director_elected']].map(([u, k]) => ({ u, k })));

	// 権限は、いつもの委員長と同じ。理事の代行は、任期の始まり（15日）から7日
	expect(await chairPowerOf(w.db, a, SETTLE, null)).toBe('chair');
	expect(await chairPowerOf(w.db, a, FEB1 - 1, null)).toBe('chair');
	expect(await chairPowerOf(w.db, a, FEB1, null)).toBeNull();
	expect(await chairPowerOf(w.db, e, SETTLE, null)).toBeNull();
	expect(await chairPowerOf(w.db, b, SETTLE, null)).toBeNull();
	expect(await chairPowerOf(w.db, b, JAN22 - 1, null)).toBeNull();
	expect(await chairPowerOf(w.db, b, JAN22, null)).toBe('director');
	const kinds = async (now: number) => (await timedNotices(w.db, b, now, null)).filter((t) => t.kind === 'acting').map((t) => t.at);
	expect(await kinds(JAN22 - 1)).toEqual([]);
	expect(await kinds(JAN22)).toEqual([JAN22]);
	const panel = await chairPanelOf(w.db, COMMITTEE, january, SETTLE);
	expect(panel).toMatchObject({ chair: { name: '名前1' }, acting: false, recalled: false, settling: false, vacancy: null });
	expect(panel.directors).toHaveLength(3);
});

test('基準4：同数はくじ。同じ時刻に違うくじで同時に走っても、片方の結果だけが残る', async () => {
	for (const second of [SETTLE, SETTLE + 1]) {
		const w = world();
		const [a, b, c, d, e, f] = [await w.candidate(), await w.candidate(), await w.candidate(), await w.candidate(), await w.candidate(), await w.candidate()];
		for (const who of [a, b, c, d, e, f]) await w.votes(who, 2);
		const draws = (values: number[]) => () => values.shift() as number;
		// どちらも、確定の印を読んだあとで書く
		await Promise.all([w.settle(SETTLE, draws([1, 2, 3, 4, 5, 6])), w.settle(second, draws([6, 5, 4, 3, 2, 1]))]);
		const one = [[a, 'chair'], [b, 'director'], [c, 'director'], [d, 'director']];
		const two = [[f, 'chair'], [e, 'director'], [d, 'director'], [c, 'director']];
		expect([one, two]).toContainEqual(w.terms());
		expect(w.elections()).toEqual([[LAUNCH_ELECTION.key, 12]]);
		expect(w.all('SELECT user_id FROM notifications')).toHaveLength(4);
	}
});

test('基準5：合計が9票なら委員長も理事も置かず、10票なら置く。候補がいなくても1度だけ確定する', async () => {
	const nine = world();
	const [a, b] = [await nine.candidate(), await nine.candidate()];
	await nine.votes(a, 6);
	await nine.votes(b, 3);
	await nine.settle();
	expect([nine.terms(), nine.elections()]).toEqual([[], [[LAUNCH_ELECTION.key, 9]]]);
	expect(await chairPanelOf(nine.db, COMMITTEE, january, SETTLE)).toMatchObject({ chair: null, settling: false, vacancy: 'short' });
	expect(await chairPowerOf(nine.db, a, SETTLE, null)).toBeNull();
	expect(nine.all('SELECT * FROM notifications')).toEqual([]);

	const ten = world();
	const [c, d] = [await ten.candidate(), await ten.candidate()];
	await ten.votes(c, 6);
	await ten.votes(d, 4);
	await ten.settle();
	expect(ten.terms()).toEqual([[c, 'chair'], [d, 'director']]);

	const empty = world();
	await empty.settle();
	expect([empty.terms(), empty.elections()]).toEqual([[], [[LAUNCH_ELECTION.key, 0]]]);
});

test('基準4：確定が遅れても、次に走ったときに確定する。それまでは「集計しています」。Cron でも確定する', async () => {
	const w = world();
	const a = await w.candidate();
	await w.votes(a, 10);
	const late = JAN15 + 3 * DAY;
	expect(await chairPanelOf(w.db, COMMITTEE, january, late)).toMatchObject({ chair: null, settling: true });
	expect(await chairPowerOf(w.db, a, late, null)).toBeNull();
	// 1月の選挙の確定の前に、いつもの選挙の区画に1月の候補が混ざらない
	expect((await electionPage(w.db, COMMITTEE, january, null, first, late)).candidates).toEqual([]);
	await runSessionEnd(w.db, late);
	expect(w.terms()).toEqual([[a, 'chair']]);
	expect(w.elections()).toEqual([['2026-12', 0], [LAUNCH_ELECTION.key, 10]]);
	// 毎日の Cron の最初の時刻は、ちょうど1分後
	const daily = world();
	const b = await daily.candidate();
	await daily.votes(b, 10);
	await runSessionEnd(daily.db, JAN15);
	expect(daily.terms()).toEqual([]);
	await runSessionEnd(daily.db, SETTLE);
	expect(daily.terms()).toEqual([[b, 'chair']]);
});

test('12月は、資格のある人が送っても、立候補・取り下げ・投票を断り、行も変えない', async () => {
	const w = world();
	const november = sessionAt(december.startsAt - 1, null);
	const u = w.person(november.startsAt);
	w.question(u);
	w.sqlite.prepare("UPDATE posts SET session_key = '2026-12'").run();
	w.sqlite.prepare("INSERT INTO chair_candidates (id, committee_id, session_key, user_id, created_at) VALUES (900, 1, '2026-12', ?, 0)").run(w.person(november.startsAt));
	const old = (w.all('SELECT user_id AS u FROM chair_candidates')[0] as { u: string }).u;
	for (const now of [december.voteAt, december.voteAt + DAY, JAN1 - 1]) {
		expect(await w.stand(u, now, december, november)).toEqual(closed);
		expect(await w.cast(u, 900, now, undefined, december)).toEqual(closed);
		expect(await withdrawCandidacy(w.db, w.actorOf(old), COMMITTEE, december, now)).toBe(false);
	}
	expect(w.all('SELECT id FROM chair_candidates')).toEqual([{ id: 900 }]);
	expect(w.all('SELECT * FROM chair_votes')).toEqual([]);
	// すでに立候補した人がいても、画面のデータに出さない
	expect((await electionPage(w.db, COMMITTEE, december, u, first, december.voteAt)).candidates).toEqual([]);
});

test('基準6：12月の選挙に票があっても、1月の委員長は置かない（1月の選挙だけで決める）', async () => {
	const w = world();
	const old = w.person(december.startsAt - DAY);
	w.sqlite.prepare("INSERT INTO chair_candidates (id, committee_id, session_key, user_id, created_at) VALUES (900, 1, '2026-12', ?, 0)").run(old);
	for (let i = 0; i < 12; i++) w.sqlite.prepare("INSERT INTO chair_votes (committee_id, session_key, user_id, candidate_id, ip_hash, created_at, updated_at) VALUES (1, '2026-12', ?, 900, 'x', 0, 0)").run(w.person(december.startsAt - DAY));
	await runSessionEnd(w.db, JAN1 + 60_000);
	expect([w.terms(), w.elections()]).toEqual([[], [['2026-12', 12]]]);
	expect(w.all('SELECT * FROM notifications')).toEqual([]);
	expect(await chairPowerOf(w.db, old, JAN1 + 60_000, null)).toBeNull();
	// 1月の選挙には影響しない
	expect((await electionPage(w.db, COMMITTEE, january, null, first, JAN1 + 60_000)).candidates).toEqual([]);
	const a = await w.candidate();
	await w.votes(a, 10);
	await w.settle();
	expect(w.terms()).toEqual([[a, 'chair']]);
});

test('基準6：1月の委員長の行が先に入っていても、15日の0時より前は権限がない', async () => {
	const w = world();
	const a = w.person(JAN1);
	w.sqlite.prepare("INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, created_at) VALUES (1, '2027-01', ?, 'chair', 0, 1, 0)").run(a);
	expect(await chairPowerOf(w.db, a, JAN15 - 1, null)).toBeNull();
	expect(await chairPowerOf(w.db, a, JAN15, null)).toBe('chair');
	// 委員長の表示、わたしの記録の役、解任の署名も、15日から
	expect(await chairPanelOf(w.db, COMMITTEE, january, JAN15 - 1)).toMatchObject({ chair: null, directors: [], settling: false, vacancy: 'waiting' });
	expect(await chairPanelOf(w.db, COMMITTEE, january, JAN15)).toMatchObject({ chair: { name: '名前1' }, vacancy: null });
	expect(await chairRoleOf(w.db, a, COMMITTEE, january, JAN15 - 1)).toBeNull();
	expect(await chairRoleOf(w.db, a, COMMITTEE, january, JAN15)).toEqual({ role: 'chair', recalled: false });
	const signer = w.actorOf(w.person(JAN1));
	expect(await signRecall(w.db, signer, COMMITTEE, january, december, JAN15 - 1)).toEqual(closed);
	expect(w.all('SELECT * FROM recall_signatures')).toEqual([]);
	expect(await signRecall(w.db, signer, COMMITTEE, january, december, JAN15)).toEqual({ ok: true, recalled: false });
});

test('基準7：2月の委員長の選挙は、1月の選挙と候補も票も混ざらず、いつもどおり動く。1月の任期を1回に数える', async () => {
	const w = world();
	const [a, b] = [await w.candidate(), await w.candidate()];
	await w.votes(a, 10);
	await w.settle();
	expect(await w.stand(a, JAN22 - 1)).toEqual(closed);
	// 参加だけでは足りず、質疑か答弁が要る
	expect(await w.stand(b, JAN22)).toEqual({ ok: false, reason: 'noPost' });
	w.question(a);
	w.question(b);
	expect(await w.stand(a, JAN22)).toEqual({ ok: true });
	expect(await w.stand(b, JAN22)).toEqual({ ok: true });
	expect((await electionPage(w.db, COMMITTEE, january, a, first, JAN22)).candidates).toHaveLength(2);
	// 1月の選挙の候補の番号では投票できない。資格の区切りは22日の0時
	const voter = w.person(JAN22 - 1);
	expect(await w.cast(voter, w.candidateId(a), JAN22)).toEqual({ ok: false, reason: 'noCandidate' });
	expect(await w.cast(w.person(JAN22), w.candidateId(a, '2027-01'), JAN22)).toEqual({ ok: false, reason: 'ineligible' });
	expect((await electionPage(w.db, COMMITTEE, january, voter, first, JAN22)).myVote).toBeNull();
	// いつもの選挙には、10票の決まりがない
	expect(await w.cast(voter, w.candidateId(a, '2027-01'), JAN22)).toEqual({ ok: true });
	await runSessionEnd(w.db, FEB1 + 60_000);
	expect(w.terms(february)).toEqual([[a, 'chair']]);
	expect(w.terms(january)).toEqual([[a, 'chair']]);
	expect(w.elections()).toEqual([['2027-01', 1], [LAUNCH_ELECTION.key, 10]]);
	// 1月と2月で続けて2会期なので、3月の委員長には立候補できない
	w.sqlite.prepare("UPDATE posts SET session_key = '2027-02'").run();
	expect(await w.stand(a, february.voteAt, february, january)).toEqual({ ok: false, reason: 'consecutive' });
	expect(await w.stand(b, february.voteAt, february, january)).toEqual({ ok: true });
});

test('基準8：候補の区画に、得票も、入れた人も、内部の番号も出さない', async () => {
	const w = world();
	const a = await w.candidate();
	await w.votes(a, 3);
	const seen = JSON.stringify([await electionPage(w.db, COMMITTEE, january, null, first, JAN8), await chairPanelOf(w.db, COMMITTEE, january, JAN8)]);
	expect(seen).toContain('名前1');
	for (const word of ['名前2', '"votes"', '"rank"', 'userId', 'total', 'ip-', `"${a}"`]) expect(seen, word).not.toContain(word);
});

test('基準8：お知らせは、立候補の始まりと投票の始まりを、その期間だけ出す。運営には出さない', async () => {
	const w = world();
	const u = w.person(JAN1);
	const kinds = async (now: number, id = u) => (await timedNotices(w.db, id, now, null)).map((t) => [t.kind, t.at]);
	// 12月には選挙がないので、始まりを知らせない
	expect(await kinds(december.voteAt)).toEqual([]);
	expect(await kinds(JAN1 - 1)).toEqual([]);
	expect(await kinds(JAN1)).toEqual([['launch_candidacy_open', JAN1]]);
	expect(await kinds(JAN8 - 1)).toEqual([['launch_candidacy_open', JAN1]]);
	expect(await kinds(JAN8)).toEqual([['launch_voting_open', JAN8]]);
	expect(await kinds(JAN15 - 1)).toEqual([['launch_voting_open', JAN8]]);
	expect(await kinds(JAN15)).toEqual([]);
	expect(await kinds(JAN22)).toEqual([['election_open', JAN22]]);
	w.sqlite.prepare("UPDATE user SET role = 'operator' WHERE id = ?").run(u);
	expect(await kinds(JAN1)).toEqual([]);
	expect(await kinds(JAN8)).toEqual([]);
});

test('解任の署名は、委員長が決まる前はできず、決まったあとは、いつもと同じにできる', async () => {
	const w = world();
	const a = await w.candidate();
	await w.votes(a, 10);
	const signer = w.person(JAN1);
	expect(await recallBlock(w.db, signer, COMMITTEE, january, JAN15 - 1)).toBe('closed');
	await w.settle();
	for (let i = 0; i < 9; i++) expect(await signRecall(w.db, w.actorOf(w.person(JAN1)), COMMITTEE, january, december, SETTLE)).toEqual({ ok: true, recalled: false });
	expect(await signRecall(w.db, w.actorOf(signer), COMMITTEE, january, december, SETTLE)).toEqual({ ok: true, recalled: true });
	expect(await chairPowerOf(w.db, a, SETTLE + 1, null)).toBeNull();
	// 解任されたあとに確定が走っても、戻らない
	await settleElection(w.db, COMMITTEE, december, SETTLE + 2, first, null);
	await w.settle(SETTLE + 2);
	expect(await chairPowerOf(w.db, a, SETTLE + 3, null)).toBeNull();
});
