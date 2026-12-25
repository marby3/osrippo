// アプリ内通知のルール（Issue #78。設計書 docs/spec/78.md 決めたこと11）。本文は持たず、読むときに種類と題名から作る

/** 行を書く種類 */
export const NOTIFICATION_KINDS = [
	'bill_proposed',
	'bill_passed',
	'bill_rejected',
	'bill_lapsed',
	'bill_reviewing',
	'bill_voided',
	'bill_adjustment',
	'bill_law_repealed',
	'bill_adjusted',
	'bill_conflict',
	'cosponsor_requested',
	'cosponsor_left',
	'cosponsor_accepted',
	'cosponsor_declined',
	'cosponsor_removed',
	'withdraw_requested',
	'bill_withdrawn',
	'merge_requested',
	'merge_proposed',
	'bill_edited',
	// 法案の非表示（docs/spec/231.md の U）。target は法案
	'bill_hidden',
	'bill_restored',
	'mind_changed_post',
	'mind_changed_solution',
	'issue_hidden',
	'issue_restored',
	'issue_merged',
	'solution_hidden',
	'solution_restored',
	'post_hidden',
	'post_restored',
	'question_merged',
	'amendment_hidden',
	'amendment_restored',
	'chair_elected',
	'director_elected',
	'chair_recalled',
	'chair_vote_removed',
	// 議員の「拾った」ステータス（Issue #150）
	'issue_considered',
	'issue_questioned',
	// 専門家の解説（Issue #152）。target は法案
	'commentary_hidden',
	'commentary_restored',
	// 答弁イベントの質問と答弁（Issue #181）。target は答弁イベント
	'toben_answered',
	'toben_question_hidden',
	'toben_question_restored',
	'toben_answer_hidden',
	'toben_answer_restored',
	// アカウントの停止（Issue #231 基準3）。target は停止の番号
	'account_suspended',
	'account_restored',
	// 運営が名前を戻した（Issue #290）。target は戻した記録の番号
	'account_name_reset',
	// ログイン方法が増えた（Issue #269）。target は提供元の番号（domain/auth.ts の PROVIDERS の順、1から）
	'account_login_added'
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** 時刻から求める種類（行を書かない） */
export type TimedKind = 'vote_open' | 'election_open' | 'launch_candidacy_open' | 'launch_voting_open' | 'my_bill_deliberation' | 'my_bill_vote' | 'my_bill_expired' | 'acting';

export type NoticeKind = NotificationKind | TimedKind;

/** 異議を送れる知らせ：自分の投稿や法案が非表示になったものと、アカウントが止められたもの（docs/spec/231-b.md の H）、名前が戻されたもの */
export const appealable = (kind: NoticeKind) => kind.endsWith('_hidden') || kind === 'account_suspended' || kind === 'account_name_reset';

export type NoticeTarget = 'bill' | 'issue' | 'solution' | 'post' | 'amendment' | 'committee' | 'toben' | 'account';

/** target_id が指すもの。投稿と解決策は番号の並びが別なので、種類で分ける */
export function targetOf(kind: NotificationKind): NoticeTarget {
	if (kind.startsWith('toben_')) return 'toben';
	if (kind.startsWith('account_')) return 'account';
	if (kind === 'mind_changed_post' || kind === 'post_hidden' || kind === 'post_restored' || kind === 'question_merged') return 'post';
	if (kind === 'amendment_hidden' || kind === 'amendment_restored') return 'amendment';
	if (kind.startsWith('issue_')) return 'issue';
	if (kind === 'mind_changed_solution' || kind.startsWith('solution_')) return 'solution';
	if (kind.startsWith('chair_') || kind === 'director_elected') return 'committee';
	return 'bill';
}

/** 結果のページへ。否決と廃案は、出し直しのある法案のページへ */
const RESULT_KINDS: readonly NoticeKind[] = ['bill_passed', 'bill_reviewing', 'bill_voided'];

/** リンク先。billId は法案か投稿の法案、issueId は課題か解決策の課題 */
export function hrefOf(kind: NoticeKind, ids: { billId?: number; issueId?: number; tobenId?: number }): string {
	if (kind.startsWith('toben_')) return `/toben/${ids.tobenId}`;
	if (kind.startsWith('account_')) return '/watashi';
	if (kind === 'vote_open') return '/saiketsu';
	if (kind === 'election_open' || kind === 'launch_candidacy_open' || kind === 'launch_voting_open' || kind === 'acting' || kind === 'chair_elected' || kind === 'director_elected' || kind === 'chair_recalled' || kind === 'chair_vote_removed') return '/iinkai';
	if (kind === 'mind_changed_post' || kind === 'post_hidden' || kind === 'post_restored' || kind === 'question_merged') return `/houan/${ids.billId}/shitsugi`;
	if (kind === 'amendment_hidden' || kind === 'amendment_restored') return `/houan/${ids.billId}/shusei`;
	if (kind === 'mind_changed_solution' || kind === 'solution_hidden' || kind === 'solution_restored') return `/kadai/${ids.issueId}/kaiketsu`;
	if (kind === 'issue_hidden' || kind === 'issue_restored' || kind === 'issue_merged' || kind === 'issue_considered' || kind === 'issue_questioned') return `/kadai/${ids.issueId}`;
	return RESULT_KINDS.includes(kind) ? `/saiketsu/${ids.billId}/kekka` : `/houan/${ids.billId}`;
}
