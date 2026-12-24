// 退会の SQL を作る（Issue #231 基準6。設計書 docs/spec/231-b.md の W〜FF、手順は docs/taikai.md）。DB にはつながない。
// 流すのは運営者が手で行う。書き出すのは scripts/taikai-sql.ts。
// user の行は消さず、だれのものでもない行に変える（行1）。公開の数に入る評価や「わかる」は、つながりのない行（行2）へ移す。
import { WITHDRAWN_EMAIL } from '../domain/auth';
import { sessionAt, type Session } from '../domain/session';
import { literal } from './seed';
import { WHOLE_COMMITTEE } from '../server/committees';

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
	'user_name_logs.user_id': 'erase',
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
	'invite_uses.user_id': 'keep',
	'invite_requirement_logs.actor_user_id': 'keep',
	'invites.created_by': 'keep',
	'suspensions.user_id': 'keep',
	'suspensions.actor_user_id': 'keep',
	'suspensions.lifted_by': 'keep',
	'name_resets.user_id': 'keep',
	'name_resets.actor_user_id': 'keep',
	'name_report_checks.actor_user_id': 'keep',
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
	/** この SQL を作った時刻。流せる時期の確かめと、先頭のコメントだけに使う */
	madeAt: number;
	/** 退会の時刻（1回目を流す時刻）。控え、知らせ、取り消しに書く。流し直しでも、2回目でも、同じ値を渡す */
	withdrawnAt: number;
	/** 1回目の流し直しのために、前と同じ退会の時刻で作り直す */
	retry: boolean;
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

type Who = Pick<TaikaiInput, 'user' | 'madeAt' | 'identity'>;

/** だれの、いつ作った、本人の確かめが済んだものか */
function checkWho(v: Who) {
	if (!ID.test(v.user)) throw new Error('--user は内部の番号（半角の英数字と - _、12〜64字）です。表示名ではありません');
	if (!(TAIKAI_IDENTITIES as readonly string[]).includes(v.identity)) throw new Error(`--honnin は ${TAIKAI_IDENTITIES.join(' か ')} です。本人の確かめが済んでいなければ、作れません`);
	if (!Number.isSafeInteger(v.madeAt)) throw new Error('作った時刻の形が違います');
}

/** 入れた値を確かめ、流せる期限を求める */
function check(v: TaikaiInput) {
	if (v.step !== 1 && v.step !== 2) throw new Error('--step は 1 か 2 です');
	checkWho(v);
	if (!Number.isSafeInteger(v.withdrawnAt)) throw new Error('--withdrawn（退会の時刻）がないか、形が違います');
	if (!Number.isInteger(v.number) || v.number < 100_000 || v.number > 999_999) throw new Error('番号は6桁です');
	if (!TOKEN.test(v.token)) throw new Error('メールに入れる値の形が違います');
	const session = sessionAt(v.withdrawnAt, null);
	const next = sessionAt(session.endsAt, null);
	if (v.step === 1) {
		if (v.withdrawnAt > v.madeAt + DAY) throw new Error('退会の時刻は、いまから24時間のうちにしてください（流す直前に作るため）');
		if (v.withdrawnAt < v.madeAt - DAY && !v.retry) throw new Error('退会の時刻が24時間より前です。流し直しなら --nagashinaoshi を付けてください');
		// 退会の時刻が、実際に流した時刻から離れないようにする
		return { session, next, deadline: Math.min(v.withdrawnAt + DAY, session.endsAt) };
	}
	if (!ID.test(v.row2) || v.row2 === v.user) throw new Error('行2の番号の形が違います');
	if (v.madeAt < next.startsAt + DAY) throw new Error(`2回目は、1回目の次の会期の2日（${jst(next.startsAt + DAY)}）から流せます`);
	// 遅れても流せるようにする（消すべきものが残り続けないように）
	return { session, next, deadline: sessionAt(v.madeAt, null).endsAt };
}

export type TaikaiSql = {
	header: string;
	/** 流す前に見る SELECT */
	before: { what: string; sql: string }[];
	statements: string[];
	/** 流したあとに見る SELECT。どれも 0 件になる */
	after: { what: string; sql: string }[];
};

/**
 * 流す1文と、それが済んでいなければ行を返す SELECT の対。「流したあと」の確かめと、2回目の条件は、ここから作る（別に並べると漏れるため）。
 * left がないのは、済んでいないと次の文が動かない（次の文の left に出る）もの。
 * later は、1回目のあとで、また行が増えうるもの（2回目の条件にしない。2回目でも消す）
 */
type Step = { sql: string; left?: { what: string; sql: string }; later?: true };

/** 済んでいないものの名前を1行にまとめて返す。全部済んでいれば0件。D1 は UNION を5つまでしかつなげないので、つなげない */
function remaining(steps: Step[]): string {
	const left = steps.flatMap((s) => (s.left ? [{ what: s.left.what, sql: `EXISTS (${s.left.sql})` }] : []));
	return `SELECT ${left.map((l) => `CASE WHEN ${l.sql} THEN ${literal(`${l.what} `)} ELSE '' END`).join(' || ')} AS nokori WHERE ${left.map((l) => l.sql).join(' OR ')}`;
}
/** どれも済んでいる条件 */
const allDone = (steps: Step[]) => steps.flatMap((s) => (s.left ? [`NOT EXISTS (${s.left.sql})`] : [])).join(' AND ');

/** deadline が null なら、流し直し用（もとの期限は過ぎている） */
const headerOf = (what: string, v: Who, deadline: number | null, withdrawnAt?: number) =>
	[
		`-- ${what}。作り方と流し方は docs/taikai.md`,
		`-- 対象（内部の番号）：${v.user}`,
		`-- 本人の確かめ：${v.identity === 'login' ? 'ログイン中の送信' : '記録との照らし合わせ'}`,
		`-- 作った時刻：${jst(v.madeAt)}（日本時間）`,
		...(withdrawnAt === undefined ? [] : [`-- 退会の時刻：${jst(withdrawnAt)}（日本時間）`]),
		...(deadline === null
			? ['-- 流し直し用（前と同じ退会の時刻で作ったもの）。期限はない。途中で止まったら、同じファイルをもう一度流す']
			: [`-- 流す期限：${jst(deadline)}（日本時間）より前。まだ1文も流していなければ、過ぎたら作り直す`, '-- 途中で止まったら、期限を過ぎていても、同じファイルをもう一度流す（作り直さない）']),
		'-- 流す前に、運営者の確認を取る'
	].join('\n');

/** 流す前に見る「対象の人」。本人の確かめ方で、見比べるものが違う */
const targetCheck = (v: Who, u: string) => ({
	what:
		v.identity === 'login'
			? '対象の人。1件で、表示名が、窓口から届いた依頼の件名の「ログイン中：」と同じこと'
			: '対象の人。1件で、本人の答えと記録を照らし合わせた人と同じこと（控えの内部の番号と比べる。メールの件名や本文の名前は、証拠にしない）',
	sql: `SELECT id, name, role, datetime(created_at / 1000, 'unixepoch', '+9 hours') AS registered FROM user WHERE id = ${u}`
});

/** 控えの表がないと、1回目の1文目で止まる。前の名前の表がないと、途中で止まる */
const tableCheck = { what: '0件であること。あれば、その表を作るマイグレーション（0044_verified_speakers か 0046_user_names）がまだ当たっていない。当ててから進める', sql: "SELECT t.nai FROM (SELECT 'verified_speakers' AS nai UNION ALL SELECT 'user_name_logs') t WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = t.nai)" };

/** 本人に伝えることを調べる SELECT（docs/taikai.md の3）。sessionKey は、いまの会期 */
const effectsOf = (v: Who, u: string, now: number) => {
	const key = literal(sessionAt(now, null).key);
	return [
		{ what: '要調整の法案（あれば、退会すると直せなくなり、IF世界に入らないことを伝える）', sql: `SELECT b.id, b.title FROM bill_adjustments a JOIN bills b ON b.id = a.bill_id WHERE b.user_id = ${u} AND a.resolved_at IS NULL AND a.due_at > ${now}` },
		{ what: 'まだ票を入れていない割り当て（あれば、入れた票も参考の票になることを伝える）', sql: `SELECT va.bill_id FROM vote_assignments va WHERE va.user_id = ${u} AND va.session_key = ${key} AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.session_key = va.session_key AND v.bill_id = va.bill_id AND v.user_id = va.user_id)` },
		{ what: 'いまの会期の委員長・理事（あれば、権限がすぐなくなることを伝える）', sql: `SELECT committee_id, role FROM chair_terms WHERE user_id = ${u} AND session_key = ${key}` },
		{ what: '確定していない立候補（あれば、立候補と、入った票が消えることを伝える）', sql: `SELECT c.committee_id, c.session_key FROM chair_candidates c WHERE c.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM chair_elections e WHERE e.committee_id = c.committee_id AND e.session_key = c.session_key)` },
		{ what: '議員・有識者の認証（あれば、控えが残ることを伝える）', sql: `SELECT kind, action, datetime(created_at / 1000, 'unixepoch', '+9 hours') AS at FROM user_verification_logs WHERE user_id = ${u}` }
	];
};

/** 本人に伝えることを調べるだけ（返事をもらう前に使う。流す文はない） */
export function shirabeSql(v: Who): TaikaiSql {
	checkWho(v);
	const u = literal(v.user);
	return { header: headerOf('退会の前に調べる SELECT（何も変えない）', v, sessionAt(v.madeAt, null).endsAt), before: [targetCheck(v, u), tableCheck, ...effectsOf(v, u, v.madeAt)], statements: [], after: [] };
}

export function taikaiSql(v: TaikaiInput): TaikaiSql {
	const { session, next, deadline } = check(v);
	const header = headerOf(`退会の SQL（${v.step}回目。全部で2回）`, v, v.step === 1 && v.retry ? null : deadline, v.withdrawnAt);
	const steps = firstSteps(v, next.endsAt);
	return { header, ...(v.step === 1 ? first(v, steps) : second(v, steps, session.key, next)) };
}

/**
 * どこまで済んだかの印。user.email の頭に付ける（架空のアドレスなので、ほかに使う所がない）。
 * a：1回目の途中 → b：1回目が全部済んだ → c：2回目の途中 → d：2回目が全部済んだ
 */
const MARK = { started: `${WITHDRAWN_EMAIL}a-`, first: `${WITHDRAWN_EMAIL}b-`, moving: `${WITHDRAWN_EMAIL}c-`, done: `${WITHDRAWN_EMAIL}d-` } as const;
const marked = (u: string, ...marks: string[]) => `EXISTS (SELECT 1 FROM user m WHERE m.id = ${u} AND (${marks.map((m) => `m.email LIKE '${m}%'`).join(' OR ')}))`;
/** 印を次に進める文。steps が全部済んでいるときだけ動く */
const advance = (u: string, from: string, to: string, what: string, conditions: string): Step => ({
	sql: `UPDATE user SET email = replace(email, '${from}', '${to}') WHERE id = ${u} AND email LIKE '${from}%' AND ${conditions}`,
	left: { what, sql: `SELECT 1 FROM user WHERE id = ${u} AND email NOT LIKE '${to}%'` }
});

/** いまの発議の結果がまだない（bills を b とする）。要調整で発議し直した法案には、前の会期の結果が残っている */
const unsettled = 'NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.bill_id = b.id AND r.settled_at >= b.proposed_at)';
/** 結果の出ていない、撤回もされていない法案 */
const unfinished = (column: string) => `EXISTS (SELECT 1 FROM bills b WHERE b.id = ${column} AND b.status IN ('draft', 'proposed') AND ${unsettled})`;

/** 1回目の文。ログインと、本人につながるものを消す。票と行動の記録は、会期の結果が出るまで残す */
function firstSteps(v: TaikaiInput, until: number): Step[] {
	const u = literal(v.user);
	const at = v.withdrawnAt;
	const gone = literal(GONE);
	/** 2回目を始めた人には、何もしない */
	const open = `NOT ${marked(u, MARK.moving, MARK.done)}`;
	const removal = (table: string, what: string, where = '1 = 1'): Step => ({
		sql: `DELETE FROM ${table} WHERE user_id = ${u} AND ${where} AND ${open}`,
		left: { what, sql: `SELECT 1 FROM ${table} WHERE user_id = ${u} AND ${where}` }
	});
	/** 値を変える文。dirty は、まだ変わっていない行の条件 */
	const change = (table: string, what: string, set: string, dirty: string, extra = ''): Step => ({
		sql: `UPDATE ${table} SET ${set} WHERE user_id = ${u} AND ${dirty}${extra} AND ${open}`,
		left: { what, sql: `SELECT 1 FROM ${table} WHERE user_id = ${u} AND ${dirty}` }
	});
	/** 確定の前の立候補。確定が遅れている前の会期の分も入れる（残すと、いない人が委員長になりうる） */
	const running = (c: string) => `${c}.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM chair_elections e WHERE e.committee_id = ${c}.committee_id AND e.session_key = ${c}.session_key)`;
	const votesForMe = `candidate_id IN (SELECT c.id FROM chair_candidates c WHERE ${running('c')})`;

	/** 本人が提出した法案 */
	const own = (column: string) => `EXISTS (SELECT 1 FROM bills o WHERE o.id = ${column} AND o.user_id = ${u})`;

	const speakers = 'INSERT INTO verified_speakers (user_id, kind, display_name, field, granted_at, expires_at, revoked_at, withdrawn_at)';
	/** 控えのない、いまの認証と前の認証。いまの認証の控えには期限が入る。期限の一致は見ない（あとで延長されると、進まなくなるため） */
	const noRecord = {
		current: `SELECT 1 FROM user_verifications c WHERE c.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM verified_speakers s WHERE s.user_id = c.user_id AND s.kind = c.kind AND s.granted_at = c.granted_at AND s.expires_at IS NOT NULL)`,
		past: `SELECT 1 FROM user_verification_logs l WHERE l.user_id = ${u} AND l.action = 'grant' AND NOT EXISTS (SELECT 1 FROM verified_speakers s WHERE s.user_id = l.user_id AND s.kind = l.kind AND s.granted_at = l.created_at)`
	};
	/** 控えができるまで、氏名を消さない */
	const recorded = ` AND NOT EXISTS (${noRecord.current}) AND NOT EXISTS (${noRecord.past})`;

	const steps: Step[] = [
		// 議員・有識者の控え。氏名を消す前に、DB の中の値を写す（FF）。いまの認証 → 前の認証の順
		{
			sql: `${speakers} SELECT user_id, kind, display_name, field, granted_at, expires_at, revoked_at, ${at} FROM user_verifications WHERE user_id = ${u} AND display_name <> ${gone} AND ${open} ON CONFLICT (user_id, kind, display_name, granted_at) DO UPDATE SET expires_at = excluded.expires_at, revoked_at = excluded.revoked_at`,
			left: { what: '控え（いまの認証）', sql: noRecord.current }
		},
		{
			// 取り消しは、次の付与より前のものだけを結び付ける（期限が来て終わった認証に、次の認証の取り消しを付けない）
			sql: `${speakers} SELECT l.user_id, l.kind, l.display_name, l.field, l.created_at, NULL, (SELECT min(x.created_at) FROM user_verification_logs x WHERE x.user_id = l.user_id AND x.action = 'revoke' AND x.id > l.id AND NOT EXISTS (SELECT 1 FROM user_verification_logs g WHERE g.user_id = l.user_id AND g.action = 'grant' AND g.id > l.id AND g.id < x.id)), ${at} FROM user_verification_logs l WHERE l.user_id = ${u} AND l.action = 'grant' AND l.display_name <> ${gone} AND ${open} ON CONFLICT DO NOTHING`,
			left: { what: '控え（前の認証）', sql: noRecord.past }
		},
		{
			// 登録の日時と email_verified は2回目に変える（W）
			sql: `UPDATE user SET name = ${literal(`${GONE}${v.number}`)}, name_key = NULL, name_changed_at = NULL, email = ${literal(`${MARK.started}${v.token}@users.invalid`)}, role = NULL, image = NULL WHERE id = ${u} AND email NOT LIKE 'taikai-%'`,
			left: { what: '表示名と提供元の番号', sql: `SELECT 1 FROM user WHERE id = ${u} AND (email NOT LIKE 'taikai-%' OR name NOT LIKE '${GONE}%' OR name_key IS NOT NULL OR name_changed_at IS NOT NULL OR role IS NOT NULL OR image IS NOT NULL)` }
		},
		// 自分で決めた名前の、前の名前（docs/spec/290.md の S）
		removal('user_name_logs', '前の名前'),
		removal('session', 'ログイン'),
		removal('account', '提供元とのつながり'),
		{
			// 途中の要求と、役職の権限を止める（委員長なら、理事が代行できる）
			sql: `INSERT INTO bans (user_id, until, created_at) SELECT id, ${until}, ${at} FROM user WHERE id = ${u} AND ${open} ON CONFLICT (user_id) DO UPDATE SET until = excluded.until, created_at = excluded.created_at`,
			left: { what: '締め出し', sql: `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ${u} AND until >= ${until})` }
		},
		// 2回目までのあいだに、法案の結果などの知らせがまた入る
		{ ...removal('notifications', '通知'), later: true },
		{ ...removal('notification_reads', '通知の既読'), later: true },
		// 氏名。議員の行は、消すと「今月の参加者」に入ってしまうので、2回目まで残す。有識者の分野は、CHECK 制約で NULL にできない
		change('user_verifications', '認証の氏名', `display_name = ${gone}, field = CASE kind WHEN 'expert' THEN '退会' END`, `(display_name <> ${gone} OR field <> '退会')`, recorded),
		change('user_verification_logs', '認証の記録の氏名', `display_name = ${gone}, field = NULL`, `(display_name <> ${gone} OR field IS NOT NULL)`, recorded),
		change('issue_hirotta_logs', '「拾った」の記録の氏名', `display_name = ${gone}`, `display_name <> ${gone}`),
		removal('issue_hirotta', '「拾った」の印'),
		removal('election_candidates', '選挙の候補の印'),
		// 確定の前の候補：入れた人への知らせ → 票 → 候補の順。知らせが入っていない票は消さないので、知らせの漏れは票の残りに出る
		{ sql: `INSERT INTO notifications (user_id, kind, target_id, ref_id, created_at) SELECT v.user_id, 'chair_vote_removed', v.committee_id, ${at}, ${at} FROM chair_votes v JOIN chair_candidates c ON c.id = v.candidate_id WHERE ${running('c')} AND v.user_id <> ${u} AND ${open} ON CONFLICT DO NOTHING` },
		{
			sql: `DELETE FROM chair_votes WHERE ${votesForMe} AND (user_id = ${u} OR EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = chair_votes.user_id AND n.kind = 'chair_vote_removed' AND n.target_id = chair_votes.committee_id AND n.ref_id = ${at})) AND ${open}`,
			left: { what: '候補への票', sql: `SELECT 1 FROM chair_votes WHERE ${votesForMe}` }
		},
		{
			sql: `DELETE FROM chair_candidates WHERE ${running('chair_candidates')} AND NOT EXISTS (SELECT 1 FROM chair_votes v WHERE v.candidate_id = chair_candidates.id) AND ${open}`,
			left: { what: '立候補', sql: `SELECT 1 FROM chair_candidates WHERE ${running('chair_candidates')}` }
		},
		change('toben_events', 'これからの答弁イベント', `cancelled_at = ${at}`, `cancelled_at IS NULL AND ends_at > ${at}`),
		// 結果の出ていない法案の共同提出者から抜ける（撤回や統合の同意が、そろわなくならないように）。
		// 提出者は抜けられず、同意が要るままなので、本人が提出した法案の同意は残す。統合案の席も、その同意があるあいだは残す（席がないと、統合の発議が通らない）
		removal('bill_cosponsors', '共同提出の申し出', "status = 'requested'"),
		change('bill_cosponsors', '共同提出者', "status = 'left'", `status = 'accepted' AND ${unfinished('bill_cosponsors.bill_id')} AND NOT EXISTS (SELECT 1 FROM bill_merge_consents k WHERE k.merged_bill_id = bill_cosponsors.bill_id AND k.user_id = ${u} AND ${own('k.origin_bill_id')})`),
		removal('bill_withdraw_consents', '撤回の同意', `${unfinished('bill_withdraw_consents.bill_id')} AND NOT ${own('bill_withdraw_consents.bill_id')}`),
		removal('bill_merge_consents', '統合の同意', `${unfinished('bill_merge_consents.merged_bill_id')} AND NOT ${own('bill_merge_consents.origin_bill_id')}`),
		// 本人が書いた説明と、本人あての文
		...REPORT_TABLES.map((t) => change(t, `通報の説明（${t}）`, 'note = NULL', 'note IS NOT NULL')),
		change('suspensions', '停止のメモ', "note = '', staff_note = NULL, lift_note = NULL", "(note <> '' OR staff_note IS NOT NULL OR lift_note IS NOT NULL)")
	];
	// 全部済んだときだけ、1回目が済んだ印に進める
	return [...steps, { ...advance(u, MARK.started, MARK.first, '1回目の済んだ印', allDone(steps)), left: { what: '1回目の済んだ印', sql: `SELECT 1 FROM user WHERE id = ${u} AND (email NOT LIKE 'taikai-%' OR email LIKE '${MARK.started}%')` } }];
}

function first(v: TaikaiInput, steps: Step[]) {
	const u = literal(v.user);
	return {
		before: [
			targetCheck(v, u),
			tableCheck,
			{ what: '新しい表示名がまだ使われていないこと（0件。あれば作り直す）', sql: `SELECT id FROM user WHERE name = ${literal(`${GONE}${v.number}`)} AND id <> ${u}` },
			...effectsOf(v, u, v.withdrawnAt).map((c) => ({ ...c, what: `伝えたあとで変わっていないこと：${c.what}` }))
		],
		statements: steps.map((s) => s.sql),
		after: [{ what: '1回目で消すもの、変えるものが残っていない（残っていれば、名前が出る）', sql: remaining(steps) }]
	};
}

/**
 * 2回目：票と行動の記録を消し、公開の数に入るものを行2へ移す。
 * 1文目が、1回目が全部済んだことと、会期の集計が決まったことを確かめて印を進める。そろっていなければ、残りの文も動かない
 */
function second(v: TaikaiInput, firsts: Step[], sessionKey: string, next: Session) {
	const u = literal(v.user);
	const n = literal(v.row2);
	// 次の会期も終わっていれば、「今月の参加者」を数えるのは、その会期の結果がまだない法案があるときだけ（results.ts の settleSession）
	const late = v.madeAt < next.endsAt ? '' : ` AND EXISTS (SELECT 1 FROM bills b WHERE b.status = 'proposed' AND b.proposed_at < ${next.deliberationAt} AND ${unsettled})`;
	/** 待つもの（Z の「2回目の前に確かめること」） */
	const waiting: Step[] = [
		{ what: '退会した会期に、確認中の法案がある', sql: `SELECT 1 FROM vote_reviews WHERE status = 'open' AND session_key = ${literal(sessionKey)}` },
		{ what: '前に票か立場を入れた法案が、確認中のまま', sql: `SELECT 1 FROM vote_reviews w WHERE w.status = 'open' AND (EXISTS (SELECT 1 FROM votes v WHERE v.user_id = ${u} AND v.session_key = w.session_key AND v.bill_id = w.bill_id) OR EXISTS (SELECT 1 FROM stance_log s WHERE s.user_id = ${u} AND s.session_key = w.session_key AND s.bill_id = w.bill_id))` },
		{ what: '票を入れた法案の結果が、まだ出ていない', sql: `SELECT 1 FROM votes v WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.session_key = v.session_key AND r.bill_id = v.bill_id)` },
		{ what: '票を入れた修正案の法案の結果が、まだ出ていない', sql: `SELECT 1 FROM amendment_votes v JOIN amendments m ON m.id = v.amendment_id WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.session_key = v.session_key AND r.bill_id = m.bill_id)` },
		{ what: '票か立場を入れた法案の、立場別の分布がまだ作られていない（/saiketsu/<番号>/kekka を開く。要調整で発議し直した法案は、/toukei?kaiki=<session_key> を開く）', sql: `SELECT r.session_key, r.bill_id FROM bill_results r WHERE NOT EXISTS (SELECT 1 FROM stance_stats t WHERE t.session_key = r.session_key AND t.bill_id = r.bill_id) AND NOT EXISTS (SELECT 1 FROM vote_reviews w WHERE w.session_key = r.session_key AND w.bill_id = r.bill_id AND w.status = 'voided') AND (EXISTS (SELECT 1 FROM votes v WHERE v.user_id = ${u} AND v.session_key = r.session_key AND v.bill_id = r.bill_id) OR EXISTS (SELECT 1 FROM stance_log s WHERE s.user_id = ${u} AND s.session_key = r.session_key AND s.bill_id = r.bill_id))` },
		{ what: '次の会期の「今月の参加者」がまだ固定されていない（発議の前の法案のページを開く）', sql: `SELECT c.id FROM committees c WHERE c.id = ${WHOLE_COMMITTEE} AND NOT EXISTS (SELECT 1 FROM session_participants p WHERE p.committee_id = c.id AND p.session_key = ${literal(next.key)})${late}` },
		{ what: '票を入れた委員長選挙が、まだ確定していない', sql: `SELECT 1 FROM chair_votes v WHERE v.user_id = ${u} AND NOT EXISTS (SELECT 1 FROM chair_elections e WHERE e.committee_id = v.committee_id AND e.session_key = v.session_key)` }
	].map((left) => ({ sql: '', left }));
	/** 1回目で済んでいるはずのもの（あとから増える通知は除く） */
	const required = firsts.filter((s) => !s.later);
	const moving = marked(u, MARK.moving);
	const move = (t: string, set = ''): Step => ({
		sql: `UPDATE ${t} SET user_id = ${n}${set} WHERE user_id = ${u} AND ${moving}`,
		left: { what: t, sql: `SELECT 1 FROM ${t} WHERE user_id = ${u}` }
	});
	const work: Step[] = [
		// なければ、移す文が外部キーで止まる
		{ sql: `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) SELECT ${n}, 'taikai-' || ${n}, 'taikai-' || ${n} || '@users.invalid', 0, 0, 0 WHERE ${moving} ON CONFLICT (id) DO NOTHING` },
		...KEEP_TIME.map((t) => move(t)),
		...ZERO_TIME.map((t) => move(t, ', created_at = 0')),
		{
			// 評価は、時刻の順でスコアの上限を数えるので、その人の中の順番に置き換える
			sql: `UPDATE evaluations SET user_id = ${n}, created_at = r.i FROM (SELECT post_id AS p, kind AS k, row_number() OVER (ORDER BY created_at, post_id, kind) AS i FROM evaluations WHERE user_id = ${u}) r WHERE evaluations.user_id = ${u} AND evaluations.post_id = r.p AND evaluations.kind = r.k AND ${moving}`,
			left: { what: 'evaluations', sql: `SELECT 1 FROM evaluations WHERE user_id = ${u}` }
		},
		...ERASE_LATER.map((t): Step => ({ sql: `DELETE FROM ${t} WHERE user_id = ${u} AND ${moving}`, left: { what: t, sql: `SELECT 1 FROM ${t} WHERE user_id = ${u}` } })),
		{
			sql: `UPDATE user SET email_verified = 0, created_at = 0, updated_at = 0 WHERE id = ${u} AND email LIKE '${MARK.moving}%'`,
			left: { what: '登録の日時', sql: `SELECT 1 FROM user WHERE id = ${u} AND (email_verified <> 0 OR created_at <> 0 OR updated_at <> 0)` }
		}
	];
	const start: Step = { sql: advance(u, MARK.first, MARK.moving, '', `${allDone(required)} AND ${allDone(waiting)}`).sql };
	const finish = advance(u, MARK.moving, MARK.done, '2回目の済んだ印', allDone(work));
	const steps = [start, ...work, finish];
	return {
		before: [
			{ what: '0件であること。あれば、1回目が最後まで済んでいない（名前が出る）。1回目のファイルをもう一度流す', sql: remaining(required) },
			...waiting.map(({ left }) => ({ what: `0件であること。あれば「${left!.what}」ので、流しても何も変わらない`, sql: left!.sql }))
		],
		statements: steps.map((s) => s.sql),
		after: [{ what: '2回目で消すもの、移すものが残っていない（残っていれば、名前が出る）', sql: remaining(steps) }]
	};
}

/**
 * 退会せずに、自分の票の履歴だけを消す（EE）。結果と立場別の分布が決まった会期の分だけを消す。
 * 1本でも決まっていない会期の分は、1つも消さない：決まった法案の票だけを消すと「割り当ての全部に投票」（votes.ts の countedCondition）を満たさなくなり、
 * 残した票が参考の票に変わる。割り当て、行動の記録、アカウントは残す
 */
export function rirekiSql(v: Who): TaikaiSql {
	checkWho(v);
	const u = literal(v.user);
	const settled = (session: string, bill: string) =>
		`(EXISTS (SELECT 1 FROM bills b WHERE b.id = ${bill} AND b.status = 'withdrawn' AND NOT EXISTS (SELECT 1 FROM bill_results r WHERE r.session_key = ${session} AND r.bill_id = b.id)) OR EXISTS (SELECT 1 FROM bill_results r LEFT JOIN vote_reviews w ON w.session_key = r.session_key AND w.bill_id = r.bill_id WHERE r.session_key = ${session} AND r.bill_id = ${bill} AND w.status IS NOT 'open' AND (w.status IS 'voided' OR EXISTS (SELECT 1 FROM stance_stats t WHERE t.session_key = r.session_key AND t.bill_id = r.bill_id))))`;
	const erased = ['votes', 'amendment_votes', 'stances', 'stance_log'];
	/** 本人の票、立場、割り当てがある、まだ決まっていない法案。割り当ても見る（まだ入れていない票が、同じ会期の票の数え方を決めるため） */
	const waiting = [
		...['votes', 'stances', 'stance_log', 'vote_assignments'].map((t) => ({ from: `${t} x`, bill: 'x.bill_id' })),
		{ from: 'amendment_votes x JOIN amendments m ON m.id = x.amendment_id', bill: 'm.bill_id' }
	].map(({ from, bill }) => ({ bill, rest: `FROM ${from} WHERE x.user_id = ${u} AND NOT ${settled('x.session_key', bill)}` }));
	const steps = erased.map((t): Step => {
		const where = `user_id = ${u} AND ${waiting.map((w) => `NOT EXISTS (SELECT 1 ${w.rest} AND x.session_key = ${t}.session_key)`).join(' AND ')}`;
		return { sql: `DELETE FROM ${t} WHERE ${where}`, left: { what: t, sql: `SELECT 1 FROM ${t} WHERE ${where}` } };
	});
	return {
		header: headerOf('票の履歴を消す SQL（アカウントは残す）', v, sessionAt(v.madeAt, null).endsAt),
		before: [
			targetCheck(v, u),
			{
				what: 'まだ決まっていない法案。1件でもある会期（session_key）の票と立場は、1つも消えない。採決中と確認中なら、結果が出てからもう一度作って流す。結果が出ていれば、/saiketsu/<番号>/kekka（要調整で発議し直した法案は /toukei?kaiki=<session_key>）を開いて分布を作る',
				// D1 がつなげられるのは5つまで
				sql: waiting.map((w) => `SELECT x.session_key, ${w.bill} AS bill_id ${w.rest}`).join(' UNION ')
			}
		],
		statements: steps.map((s) => s.sql),
		after: [{ what: '全部決まった会期の分が残っていない（残っていれば、名前が出る）', sql: remaining(steps) }]
	};
}
