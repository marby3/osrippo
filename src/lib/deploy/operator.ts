// 最初の運営を作る SQL（設計書 docs/spec/203.md の13）。DB にはつながない。流すのは運営者の確認のあと、手で行う
import { literal } from '../db/seed';
import { isInviteCode } from '../domain/invites';
import { checkName } from '../domain/names';
import { OFFICE_ID } from '../domain/office';

// 「事務局」の行を、最初の招待コードの作り手にする（invites.created_by は必須のため）
export { OFFICE_ID };

export type OperatorSql = {
	/** 流す SQL の先頭に書く。招待コードが入ることがあるので、確かめの SELECT のファイルには書かない */
	header: string;
	/** 流す前に見る SELECT。--command で流して画面に出すので、人数と時刻だけを返す（コード、名前、内部の番号を返さない）。after も同じ */
	before: { what: string; sql: string }[];
	statements: string[];
	/** 流したあとに見る SELECT */
	after: { what: string; sql: string }[];
};

const noOperator = "NOT EXISTS (SELECT 1 FROM user WHERE role = 'operator')";

/** 1つ目：事務局の行と、招待コードを1つ（1人用）。運営がいるか、使っていないコードがあれば、何も変えない */
export function codeSql({ code, now }: { code: string; now: number }): OperatorSql {
	if (!isInviteCode(code)) throw new Error('招待コードの形が違います');
	const office = literal(OFFICE_ID);
	return {
		header: `-- 最初の招待コードを作る SQL（Issue #203）。流す前に、運営者の確認を取る\n-- 招待コード：${code}`,
		before: [],
		statements: [
			`INSERT INTO user (id, name, email, email_verified, created_at, updated_at) SELECT ${office}, '事務局', 'jimukyoku@users.invalid', 0, ${now}, ${now} WHERE ${noOperator} ON CONFLICT (id) DO NOTHING`,
			`INSERT INTO invites (code, created_by, created_at) SELECT ${literal(code)}, ${office}, ${now} WHERE ${noOperator} AND NOT EXISTS (SELECT 1 FROM invites WHERE created_by = ${office} AND used_count < max_uses AND revoked_at IS NULL)`
		],
		after: [{ what: 'n が 1 であること。0 なら、このファイルのコードは作られていない（運営がもういるか、前に作ったコードがまだ使われていない。そのときは、前のファイルのコードを使う）', sql: `SELECT count(*) AS n FROM invites WHERE created_by = ${office} AND created_at = ${now} AND used_count = 0 AND revoked_at IS NULL` }]
	};
}

/** 2つ目：事務局のコードで登録した、その表示名の人を運営にする。ちょうど1人に決まらないときと、運営がもういるときは、何も変えない */
export function roleSql({ name }: { name: string }): OperatorSql {
	const checked = checkName(name);
	if (!/^参加者\d{6}$/.test(name) && !(checked.ok && checked.value === name)) throw new Error('表示名は「参加者」と半角の6桁か、自分で決めた名前です');
	const target = `FROM user u JOIN invite_uses x ON x.user_id = u.id JOIN invites i ON i.code = x.code WHERE i.created_by = ${literal(OFFICE_ID)} AND u.name = ${literal(name)}`;
	return {
		header: `-- 最初の運営を決める SQL（Issue #203）。流す前に、運営者の確認を取る\n-- 対象の表示名：${name}`,
		before: [{ what: 'n が 1 で、registered が、いま登録した時刻と同じこと。0 なら、まだ登録していないか、名前が違う', sql: `SELECT count(*) AS n, datetime(max(u.created_at) / 1000, 'unixepoch', '+9 hours') AS registered ${target}` }],
		statements: [`UPDATE user SET role = 'operator' WHERE id = (SELECT u.id ${target}) AND (SELECT count(*) ${target}) = 1 AND ${noOperator}`],
		after: [{ what: 'operators（運営の人数）と honnin（そのうち対象の人）が、どちらも 1 であること', sql: `SELECT count(*) AS operators, sum(name = ${literal(name)}) AS honnin FROM user WHERE role = 'operator'` }]
	};
}
