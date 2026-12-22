// 退会の SQL を作る（Issue #231 基準6。設計書 docs/spec/231-b.md の W〜FF、手順は docs/taikai.md）。DB にはつながない。
// 流すのは運営者が手で行う。書き出すのは scripts/taikai-sql.ts。
// user の行は消さず、だれのものでもない行に変える（行1）。公開の数に入る評価や「わかる」は、つながりのない行（行2）へ移す。
import { sessionAt } from '../domain/session';
import { literal } from './seed';

const DAY = 86_400_000;

/**
 * user を参照する列ごとの扱い。列か表を足したら、ここと docs/taikai.md を直す（taikai.test.ts が、スキーマと比べる）
 * - keep：残す（行1。投稿、法案の履歴、運営の操作の記録）
 * - erase：消す
 * - partial：結果の出ていない法案や確定の前の選挙の分だけ、消すか変える
 * - count：数だけ残す（行2へ移す）
 * - record：議員・有識者の控え（画面からは読まない）
 */
export const TAIKAI_COLUMNS = {
	'session.user_id': 'erase',
	'account.user_id': 'erase',
	'notifications.user_id': 'erase',
	'notification_reads.user_id': 'erase',
	'bans.user_id': 'erase',
	'user_verifications.user_id': 'erase',
	'issue_hirotta.user_id': 'erase',
	'election_candidates.user_id': 'erase',
	'votes.user_id': 'erase',
	'amendment_votes.user_id': 'erase',
	'vote_assignments.user_id': 'erase',
	'stances.user_id': 'erase',
	'stance_log.user_id': 'erase',
	'chair_votes.user_id': 'erase',
	'recall_signatures.user_id': 'erase',
	'actions.user_id': 'erase',
	'toben_want_logs.user_id': 'erase',
	'bill_cosponsors.user_id': 'partial',
	'bill_withdraw_consents.user_id': 'partial',
	'bill_merge_consents.user_id': 'partial',
	'chair_candidates.user_id': 'partial',
	'issue_supports.user_id': 'count',
	'solution_reactions.user_id': 'count',
	'bill_supports.user_id': 'count',
	'amendment_supports.user_id': 'count',
	'toben_wants.user_id': 'count',
	'evaluations.user_id': 'count',
	'post_views.user_id': 'count',
	'reports.user_id': 'count',
	'solution_reports.user_id': 'count',
	'bill_reports.user_id': 'count',
	'post_reports.user_id': 'count',
	'amendment_reports.user_id': 'count',
	'commentary_reports.user_id': 'count',
	'toben_reports.user_id': 'count',
	'issues.user_id': 'keep',
	'solutions.user_id': 'keep',
	'bills.user_id': 'keep',
	'posts.user_id': 'keep',
	'amendments.user_id': 'keep',
	'expert_commentaries.user_id': 'keep',
	'toben_events.user_id': 'keep',
	'toben_questions.user_id': 'keep',
	'toben_answers.user_id': 'keep',
	'chair_terms.user_id': 'keep',
	'agreements.user_id': 'keep',
	'invites.used_by': 'keep',
	'invites.created_by': 'keep',
	'suspensions.user_id': 'keep',
	'suspensions.actor_user_id': 'keep',
	'suspensions.lifted_by': 'keep',
	'user_verification_logs.user_id': 'keep',
	'user_verification_logs.actor_user_id': 'keep',
	'issue_hirotta_logs.user_id': 'keep',
	'elections.created_by': 'keep',
	'issues.status_actor_user_id': 'keep',
	'solutions.status_actor_user_id': 'keep',
	'posts.status_actor_user_id': 'keep',
	'bills.moderation_actor_user_id': 'keep',
	'amendments.moderation_actor_user_id': 'keep',
	'moderation_logs.actor_user_id': 'keep',
	'bill_moderation_logs.actor_user_id': 'keep',
	'toben_moderation_logs.actor_user_id': 'keep',
	'vote_reviews.decided_by': 'keep',
	'verified_speakers.user_id': 'record'
} as const satisfies Record<string, 'keep' | 'erase' | 'partial' | 'count' | 'record'>;

const REPORT_TABLES = ['reports', 'solution_reports', 'bill_reports', 'post_reports', 'amendment_reports', 'commentary_reports', 'toben_reports'];
/** 行2へ移すとき、時刻を保つ表（注目の並び、戻したあとの通報の数に使う） */
const KEEP_TIME = ['issue_supports', ...REPORT_TABLES];
/** 行2へ移すとき、時刻を 0 にする表（時刻を使う所がない） */
const ZERO_TIME = ['solution_reactions', 'bill_supports', 'amendment_supports', 'toben_wants', 'post_views'];
/** 2回目に消す表。stances は stance_log より先 */
const ERASE_LATER = ['votes', 'amendment_votes', 'vote_assignments', 'stances', 'stance_log', 'chair_votes', 'recall_signatures', 'actions', 'toben_want_logs', 'user_verifications', 'notifications', 'notification_reads', 'bans'];

/** 氏名の代わり。控えを作る文が、もう消した名前を写さないための印にもなる */
const GONE = '退会したユーザー';

/** 本人の確かめ方：login＝ログイン中に窓口から送られた、records＝ログインできない人の答えを記録と照らし合わせた（docs/taikai.md の2） */
export const TAIKAI_IDENTITIES = ['login', 'records'] as const;

export type TaikaiInput = {
	step: 1 | 2;
	/** 対象の人の内部の番号（user.id） */
	user: string;
	/** この SQL を流す時刻 */
	at: number;
	/** 1回目を流した時刻（2回目だけ使う） */
	withdrawnAt: number;
	identity: (typeof TAIKAI_IDENTITIES)[number];
	/** 表示名に付ける6桁 */
	number: number;
	/** 架空のメールに入れる、でたらめな値 */
	token: string;
	/** 行2の内部の番号（2回目だけ使う） */
	row2: string;
};

const ID = /^[A-Za-z0-9_-]{12,64}$/;
const TOKEN = /^[a-z0-9]{6,64}$/;
/** 日本時間の「2050-06-01 00:00」 */
const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');

type Who = Pick<TaikaiInput, 'user' | 'at' | 'identity'>;

/** だれの、いつの、本人の確かめが済んだものか */
function checkWho(v: Who) {
	if (!ID.test(v.user)) throw new Error('--user は内部の番号（半角の英数字と - _、12〜64字）です。表示名ではありません');
	if (!(TAIKAI_IDENTITIES as readonly string[]).includes(v.identity)) throw new Error(`--honnin は ${TAIKAI_IDENTITIES.join(' か ')} です。本人の確かめが済んでいなければ、作れません`);
	if (!Number.isSafeInteger(v.at)) throw new Error('時刻の形が違います');
}

/** 入れた値を確かめ、流せる期間を求める */
function check(v: TaikaiInput) {
	if (v.step !== 1 && v.step !== 2) throw new Error('--step は 1 か 2 です');
	checkWho(v);
	if (!Number.isSafeInteger(v.withdrawnAt)) throw new Error('時刻の形が違います');
	if (!Number.isInteger(v.number) || v.number < 100_000 || v.number > 999_999) throw new Error('番号は6桁です');
	if (!TOKEN.test(v.token)) throw new Error('メールに入れる値の形が違います');
	const base = sessionAt(v.step === 1 ? v.at : v.withdrawnAt, null);
	const next = sessionAt(base.endsAt, null);
	if (v.step === 1) return { session: base, next, deadline: base.endsAt };
	if (!ID.test(v.row2) || v.row2 === v.user) throw new Error('行2の番号の形が違います');
	if (v.at < next.startsAt + DAY) throw new Error(`2回目は、1回目の次の会期の2日（${jst(next.startsAt + DAY)}）から流せます`);
	// 遅れても流せるようにする（消すべきものが残り続けないように）
	return { session: base, next, deadline: sessionAt(v.at, null).endsAt };
}

export type TaikaiSql = {
	header: string;
	/** 流す前に見る SELECT */
	before: { what: string; sql: string }[];
	statements: string[];
	/** 流したあとに見る SELECT。どれも 0 件になる */
	after: { what: string; sql: string }[];
};

const headerOf = (what: string, v: Who, deadline: number) =>
	[
		`-- ${what}。作り方と流し方は docs/taikai.md`,
		`-- 対象（内部の番号）：${v.user}`,
		`-- 本人の確かめ：${v.identity === 'login' ? 'ログイン中の送信' : '記録との照らし合わせ'}`,
		`-- 作った時刻：${jst(v.at)}（日本時間）`,
		`-- 流す期限：${jst(deadline)}（日本時間）より前。過ぎたら流さず、作り直す`,
		'-- 途中で止まったら、同じファイルをもう一度流す（作り直さない）',
		'-- 流す前に、運営者の確認を取る'
	].join('\n');

export function taikaiSql(v: TaikaiInput): TaikaiSql {
	const { session, next, deadline } = check(v);
	const u = literal(v.user);
	return { header: headerOf(`退会の SQL（${v.step}回目。全部で2回）`, v, deadline), ...(v.step === 1 ? first(v, u, session.key, next.endsAt) : second(v, u, next.key)) };
}

/** 行が残っている表の名前を1行にまとめて返す。残っていなければ0件。D1 は UNION を5つまでしかつなげないので、つなげない */
const remaining = (checks: [table: string, where: string][]) => {
	const has = checks.map(([t, where]) => [t, `EXISTS (SELECT 1 FROM ${t} WHERE ${where})`]);
	return `SELECT ${has.map(([t, sql]) => `CASE WHEN ${sql} THEN '${t} ' ELSE '' END`).join(' || ')} AS nokori WHERE ${has.map(([, sql]) => sql).join(' OR ')}`;
};

/** 結果の出ていない、撤回もされていない法案 */
const unfinished = (column: string) => `EXISTS (SELECT 1 FROM bills b WHERE b.id = ${column} AND b.status IN ('draft', 'proposed') AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.bill_id = b.id))`;

/** 1回目：ログインと、本人につながるものを消す。票と行動の記録は、会期の結果が出るまで残す */
function first(v: TaikaiInput, u: string, sessionKey: string, until: number) {
	const name = literal(`${GONE}${v.number}`);
	const gone = literal(GONE);
	const running = (c: string) => `${c}.user_id = ${u} AND ${c}.session_key = ${literal(sessionKey)} AND NOT EXISTS (SELECT 1 FROM chair_elections e WHERE e.committee_id = ${c}.committee_id AND e.session_key = ${c}.session_key)`;
	const speakers = 'INSERT INTO verified_speakers (user_id, kind, display_name, field, granted_at, expires_at, revoked_at, withdrawn_at)';
	const statements = [
		// 議員・有識者の控え。氏名を消す前に、DB の中の値を写す（FF）。いまの認証 → 前の認証の順
		`${speakers} SELECT user_id, kind, display_name, field, granted_at, expires_at, revoked_at, ${v.at} FROM user_verifications WHERE user_id = ${u} AND display_name <> ${gone} ON CONFLICT DO NOTHING`,
		`${speakers} SELECT l.user_id, l.kind, l.display_name, l.field, l.created_at, NULL, (SELECT min(x.created_at) FROM user_verification_logs x WHERE x.user_id = l.user_id AND x.action = 'revoke' AND x.created_at >= l.created_at), ${v.at} FROM user_verification_logs l WHERE l.user_id = ${u} AND l.action = 'grant' AND l.display_name <> ${gone} ON CONFLICT DO NOTHING`,
		`UPDATE user SET name = ${name}, email = ${literal(`taikai-${v.token}@users.invalid`)}, email_verified = 0, role = NULL, image = NULL WHERE id = ${u} AND email NOT LIKE 'taikai%'`,
		`DELETE FROM session WHERE user_id = ${u}`,
		`DELETE FROM account WHERE user_id = ${u}`,
		// 途中の要求と、役職の権限を止める（委員長なら、理事が代行できる）
		`INSERT INTO bans (user_id, until, created_at) SELECT id, ${until}, ${v.at} FROM user WHERE id = ${u} ON CONFLICT (user_id) DO UPDATE SET until = excluded.until, created_at = excluded.created_at`,
		`DELETE FROM notifications WHERE user_id = ${u}`,
		`DELETE FROM notification_reads WHERE user_id = ${u}`,
		// 氏名。議員の行は、消すと「今月の参加者」に入ってしまうので、2回目まで残す。有識者の分野は、CHECK 制約で NULL にできない
		`UPDATE user_verifications SET display_name = ${gone}, field = CASE kind WHEN 'expert' THEN '退会' END WHERE user_id = ${u}`,
		`UPDATE user_verification_logs SET display_name = ${gone}, field = NULL WHERE user_id = ${u}`,
		`UPDATE issue_hirotta_logs SET display_name = ${gone} WHERE user_id = ${u}`,
		`DELETE FROM issue_hirotta WHERE user_id = ${u}`,
		`DELETE FROM election_candidates WHERE user_id = ${u}`,
		// 確定の前の候補：入れた人への知らせ → 票 → 候補の順
		`INSERT INTO notifications (user_id, kind, target_id, ref_id, created_at) SELECT v.user_id, 'chair_vote_removed', v.committee_id, ${v.at}, ${v.at} FROM chair_votes v JOIN chair_candidates c ON c.id = v.candidate_id WHERE ${running('c')} AND v.user_id <> ${u} ON CONFLICT DO NOTHING`,
		`DELETE FROM chair_votes WHERE candidate_id IN (SELECT c.id FROM chair_candidates c WHERE ${running('c')})`,
		`DELETE FROM chair_candidates WHERE ${running('chair_candidates')}`,
		`UPDATE toben_events SET cancelled_at = ${v.at} WHERE user_id = ${u} AND cancelled_at IS NULL AND ends_at > ${v.at}`,
		// 結果の出ていない法案の共同提出者から抜ける（撤回や統合の同意が、そろわなくならないように）
		`DELETE FROM bill_cosponsors WHERE user_id = ${u} AND status = 'requested'`,
		`UPDATE bill_cosponsors SET status = 'left' WHERE user_id = ${u} AND status = 'accepted' AND ${unfinished('bill_cosponsors.bill_id')}`,
		`DELETE FROM bill_withdraw_consents WHERE user_id = ${u} AND ${unfinished('bill_withdraw_consents.bill_id')}`,
		`DELETE FROM bill_merge_consents WHERE user_id = ${u} AND ${unfinished('bill_merge_consents.merged_bill_id')}`,
		// 本人が書いた説明と、本人あての文
		...REPORT_TABLES.map((t) => `UPDATE ${t} SET note = NULL WHERE user_id = ${u}`),
		`UPDATE suspensions SET note = '', staff_note = NULL, lift_note = NULL WHERE user_id = ${u}`
	];
	return {
		before: [
			{ what: '対象の人。1件で、表示名が依頼の件名の「ログイン中：」と同じこと', sql: `SELECT id, name, role, datetime(created_at / 1000, 'unixepoch', '+9 hours') AS registered FROM user WHERE id = ${u}` },
			{ what: '新しい表示名がまだ使われていないこと（0件。あれば作り直す）', sql: `SELECT id FROM user WHERE name = ${name}` },
			{ what: '要調整の法案（あれば、退会すると直せなくなり、IF世界に入らないことを本人に伝える）', sql: `SELECT b.id, b.title FROM bill_adjustments a JOIN bills b ON b.id = a.bill_id WHERE b.user_id = ${u} AND a.resolved_at IS NULL AND a.due_at > ${v.at}` },
			{ what: 'まだ票を入れていない割り当て（あれば、入れた票も参考の票になることを本人に伝える）', sql: `SELECT va.bill_id FROM vote_assignments va WHERE va.user_id = ${u} AND va.session_key = ${literal(sessionKey)} AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.session_key = va.session_key AND v.bill_id = va.bill_id AND v.user_id = va.user_id)` },
			{ what: 'いまの会期の委員長・理事', sql: `SELECT committee_id, role FROM chair_terms WHERE user_id = ${u} AND session_key = ${literal(sessionKey)}` },
			{ what: '議員・有識者の認証（あれば、控えが残ることを本人に伝える）', sql: `SELECT kind, action, datetime(created_at / 1000, 'unixepoch', '+9 hours') AS at FROM user_verification_logs WHERE user_id = ${u}` }
		],
		statements,
		after: [
			{ what: 'ログインと、本人につながるものが残っていない', sql: `SELECT 'session' AS t FROM session WHERE user_id = ${u} UNION ALL SELECT 'account' FROM account WHERE user_id = ${u} UNION ALL SELECT 'user' FROM user WHERE id = ${u} AND email NOT LIKE 'taikai%'` },
			{ what: '氏名が残っていない', sql: `SELECT 'verifications' AS t FROM user_verifications WHERE user_id = ${u} AND display_name <> ${gone} UNION ALL SELECT 'logs' FROM user_verification_logs WHERE user_id = ${u} AND display_name <> ${gone} UNION ALL SELECT 'hirotta' FROM issue_hirotta_logs WHERE user_id = ${u} AND display_name <> ${gone}` },
			{ what: '議員・有識者だった人の控えができている', sql: `SELECT id FROM user_verification_logs l WHERE l.user_id = ${u} AND l.action = 'grant' AND NOT EXISTS (SELECT 1 FROM verified_speakers s WHERE s.user_id = l.user_id)` }
		]
	};
}

/** 2回目：票と行動の記録を消し、公開の数に入るものを行2へ移す。準備ができていないと、1文目の印が付かず、何も変わらない */
function second(v: TaikaiInput, u: string, nextKey: string) {
	const n = literal(v.row2);
	/** 流してよいか（Z の「2回目の前に確かめること」）。1つずつ、残っているものの件数 */
	const waiting = [
		{ what: '1回目が済んでいない', sql: `SELECT 1 FROM user WHERE id = ${u} AND email NOT LIKE 'taikai%'` },
		{ what: '票を入れた法案の結果が、まだ出ていない', sql: `SELECT 1 FROM votes v WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.session_key = v.session_key AND r.bill_id = v.bill_id)` },
		{ what: '票を入れた修正案の法案の結果が、まだ出ていない', sql: `SELECT 1 FROM amendment_votes v JOIN amendments m ON m.id = v.amendment_id WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.session_key = v.session_key AND r.bill_id = m.bill_id)` },
		{ what: '票か立場を入れた法案が、確認中のまま', sql: `SELECT 1 FROM vote_reviews w WHERE w.status = 'open' AND (EXISTS (SELECT 1 FROM votes v WHERE v.user_id = ${u} AND v.session_key = w.session_key AND v.bill_id = w.bill_id) OR EXISTS (SELECT 1 FROM stance_log s WHERE s.user_id = ${u} AND s.session_key = w.session_key AND s.bill_id = w.bill_id))` },
		{ what: '票か立場を入れた法案の、立場別の分布がまだ作られていない（/saiketsu/<番号>/kekka を開く）', sql: `SELECT r.bill_id FROM bill_results r WHERE NOT EXISTS (SELECT 1 FROM stance_stats t WHERE t.session_key = r.session_key AND t.bill_id = r.bill_id) AND NOT EXISTS (SELECT 1 FROM vote_reviews w WHERE w.session_key = r.session_key AND w.bill_id = r.bill_id AND w.status = 'voided') AND (EXISTS (SELECT 1 FROM votes v WHERE v.user_id = ${u} AND v.session_key = r.session_key AND v.bill_id = r.bill_id) OR EXISTS (SELECT 1 FROM stance_log s WHERE s.user_id = ${u} AND s.session_key = r.session_key AND s.bill_id = r.bill_id))` },
		{ what: '次の会期の「今月の参加者」がまだ固定されていない（発議の前の法案のページを開く）', sql: `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM session_participants WHERE session_key = ${literal(nextKey)})` },
		{ what: '票を入れた委員長選挙が、まだ確定していない', sql: `SELECT 1 FROM chair_votes v WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM chair_elections e WHERE e.committee_id = v.committee_id AND e.session_key = v.session_key)` }
	];
	/** 印（メールの頭が taikai2-）があるときだけ動く */
	const marked = `EXISTS (SELECT 1 FROM user m WHERE m.id = ${u} AND m.email LIKE 'taikai2-%')`;
	const statements = [
		`UPDATE user SET email = 'taikai2-' || substr(email, 8) WHERE id = ${u} AND email LIKE 'taikai-%' AND ${waiting.map((w) => `NOT EXISTS (${w.sql})`).join(' AND ')}`,
		`INSERT INTO user (id, name, email, email_verified, created_at, updated_at) SELECT ${n}, 'taikai-' || ${n}, 'taikai-' || ${n} || '@users.invalid', 0, 0, 0 WHERE ${marked} ON CONFLICT (id) DO NOTHING`,
		...KEEP_TIME.map((t) => `UPDATE ${t} SET user_id = ${n} WHERE user_id = ${u} AND ${marked}`),
		...ZERO_TIME.map((t) => `UPDATE ${t} SET user_id = ${n}, created_at = 0 WHERE user_id = ${u} AND ${marked}`),
		// 評価は、時刻の順でスコアの上限を数えるので、その人の中の順番に置き換える
		`UPDATE evaluations SET user_id = ${n}, created_at = r.i FROM (SELECT post_id AS p, kind AS k, row_number() OVER (ORDER BY created_at, post_id, kind) AS i FROM evaluations WHERE user_id = ${u}) r WHERE evaluations.user_id = ${u} AND evaluations.post_id = r.p AND evaluations.kind = r.k AND ${marked}`,
		...ERASE_LATER.map((t) => `DELETE FROM ${t} WHERE user_id = ${u} AND ${marked}`),
		`UPDATE user SET email_verified = 0, created_at = 0, updated_at = 0 WHERE id = ${u} AND email LIKE 'taikai2-%'`
	];
	const left = [...KEEP_TIME, ...ZERO_TIME, 'evaluations', ...ERASE_LATER];
	return {
		before: waiting.map(({ what, sql }) => ({ what: `0件であること。あれば「${what}」ので、流しても何も変わらない`, sql })),
		statements,
		after: [
			{ what: '印が付いている（付いていなければ、準備ができておらず、何も変わっていない）', sql: `SELECT id FROM user WHERE id = ${u} AND email NOT LIKE 'taikai2-%'` },
			{ what: '消すものと移すものが残っていない', sql: remaining(left.map((t) => [t, `user_id = ${u}`])) }
		]
	};
}

/**
 * 退会せずに、自分の票の履歴だけを消す（EE）。結果と立場別の分布が決まった法案の分だけを消す（採決中と確認中の分は、結果が変わるので残す）。
 * 割り当て、行動の記録、アカウントは残す
 */
export function rirekiSql(v: Who): TaikaiSql {
	checkWho(v);
	const u = literal(v.user);
	const settled = (session: string, bill: string) =>
		`(EXISTS (SELECT 1 FROM bills b WHERE b.id = ${bill} AND b.status = 'withdrawn') OR EXISTS (SELECT 1 FROM bill_results r LEFT JOIN vote_reviews w ON w.session_key = r.session_key AND w.bill_id = r.bill_id WHERE r.session_key = ${session} AND r.bill_id = ${bill} AND w.status IS NOT 'open' AND (w.status IS 'voided' OR EXISTS (SELECT 1 FROM stance_stats t WHERE t.session_key = r.session_key AND t.bill_id = r.bill_id))))`;
	const tables = ['votes', 'stances', 'stance_log'];
	const amendment = '(SELECT m.bill_id FROM amendments m WHERE m.id = amendment_votes.amendment_id)';
	return {
		header: headerOf('票の履歴を消す SQL（アカウントは残す）', v, sessionAt(v.at, null).endsAt),
		before: [
			{ what: '対象の人。1件で、表示名が依頼の件名の「ログイン中：」と同じこと', sql: `SELECT id, name FROM user WHERE id = ${u}` },
			{ what: 'まだ消えないもの。採決中と確認中の分は、結果が出てからもう一度流す。結果の出た法案があれば、/saiketsu/<番号>/kekka を開いて分布を作る', sql: `SELECT session_key, bill_id FROM votes WHERE user_id = ${u} AND NOT ${settled('votes.session_key', 'votes.bill_id')}` }
		],
		statements: [
			`DELETE FROM votes WHERE user_id = ${u} AND ${settled('votes.session_key', 'votes.bill_id')}`,
			`DELETE FROM amendment_votes WHERE user_id = ${u} AND ${settled('amendment_votes.session_key', amendment)}`,
			`DELETE FROM stances WHERE user_id = ${u} AND ${settled('stances.session_key', 'stances.bill_id')}`,
			`DELETE FROM stance_log WHERE user_id = ${u} AND ${settled('stance_log.session_key', 'stance_log.bill_id')}`
		],
		after: [{ what: '結果の出た分が残っていない', sql: remaining(tables.map((t) => [t, `user_id = ${u} AND ${settled(`${t}.session_key`, `${t}.bill_id`)}`])) }]
	};
}
