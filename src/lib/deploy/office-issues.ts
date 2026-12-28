// 運営が用意した課題を入れる SQL（Issue #399）。DB にはつながない。流すのは運営者の確認のあと、手で行う。
// 事務局はログインできないので、画面からは書けない。actions に行を足さないので、今月の参加者には数えない。
// 文に条の番号を書くときは、流したあとに backfill:law-refs も流す（条のリンク元の行は、ここでは作らない）
import { literal } from '../db/seed';
import { OFFICE_ID } from '../domain/office';
import { issueSearchSources, searchTexts } from '../domain/search';
import type { OperatorSql } from './operator';

/** お題「消費者保護」（drizzle/0003_issues.sql） */
const TOPIC_ID = 1;

/** 体験談の作り話にせず、場面として書く。どちらかの解決策に寄せない */
export const OFFICE_ISSUES = [
	{
		title: '「今だけ割引」がずっと続いていて、本当に安いのか分からない',
		affected: 'ネットや店で、割引の表示を見て買うかを決める人。',
		example:
			'「今だけ50%オフ」と書かれた商品を買ったあと、翌月も、その次の月も、同じ割引が続いていることがあります。元の値段で売っていた期間がどれくらいあったのかは、買う側からは確かめにくいです。急いで買う必要があったのか、本当に安かったのかが分かりません。'
	},
	{
		title: 'ネットで買った服が思っていたものと違ったのに、返品できない',
		affected: 'ネット通販で服や靴を買う人。とくに、近くに試着できる店がない人。',
		example:
			'写真を見て買った服が、届いてみると、色や大きさが思っていたものと違うことがあります。訪問販売にはクーリング・オフがありますが、ネット通販にはありません。「お客さまの都合による返品はできません」と示している店では、返せないことがあります。買う前に、返品の決まりに気づかない人もいます。'
	},
	{
		title: 'スクールを途中でやめるときのキャンセル料が、なぜその額なのか分からない',
		affected: '料理やダンスなどのスクールに、まとめて料金を払って通う人。',
		example:
			'引っ越しや体調の変化でスクールを途中でやめると、キャンセル料がかかることがあります。規約に金額は書いてあっても、なぜその額になるのかは書かれていないことがあります。問い合わせても説明がはっきりしないと、払う側には、高すぎるのかどうかを判断できません。'
	}
] as const;

export function officeIssuesSql({ now }: { now: number }): OperatorSql {
	const office = literal(OFFICE_ID);
	const statements = OFFICE_ISSUES.flatMap((issue) => {
		const title = literal(issue.title);
		const texts = issueSearchSources(issue).flatMap((s) => searchTexts(s) ?? []);
		// 検索の行。もうあれば足さない
		const search = (table: string, key: 'trigram' | 'bigram') =>
			`INSERT INTO ${table} (kind, ref_id, text) SELECT 'issue', i.id, t.text FROM issues i CROSS JOIN (${texts.map((t) => `SELECT ${literal(t[key])} AS text`).join(' UNION ALL ')}) t WHERE i.user_id = ${office} AND i.title = ${title} AND NOT EXISTS (SELECT 1 FROM ${table} s WHERE s.kind = 'issue' AND s.ref_id = i.id)`;
		return [
			`INSERT INTO issues (user_id, title, affected, example, topic_id, created_at) SELECT ${office}, ${title}, ${literal(issue.affected)}, ${literal(issue.example)}, ${TOPIC_ID}, ${now} WHERE EXISTS (SELECT 1 FROM user WHERE id = ${office}) AND NOT EXISTS (SELECT 1 FROM issues WHERE user_id = ${office} AND title = ${title})`,
			search('search_trigram', 'trigram'),
			search('search_bigram', 'bigram')
		];
	});
	return {
		header: '-- 運営が用意した課題を入れる SQL（Issue #399）。流す前に、運営者の確認を取る',
		before: [{ what: 'n が 1 であること。0 なら、事務局の行がないので、流しても何も入らない', sql: `SELECT count(*) AS n FROM user WHERE id = ${office}` }],
		statements,
		after: [
			{ what: `n が ${OFFICE_ISSUES.length} であること`, sql: `SELECT count(*) AS n FROM issues WHERE user_id = ${office}` },
			{ what: `n が ${OFFICE_ISSUES.length * 3} であること（検索の行）`, sql: `SELECT count(*) AS n FROM search_trigram WHERE kind = 'issue' AND ref_id IN (SELECT id FROM issues WHERE user_id = ${office})` }
		]
	};
}
