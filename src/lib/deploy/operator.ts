// 最初の運営を作る SQL（設計書 docs/spec/203.md の13）。DB にはつながない。流すのは運営者の確認のあと、手で行う
import { literal } from '../db/seed';
import { isInviteCode } from '../domain/invites';

/** ログインできない「事務局」の行。最初の招待コードの作り手にする（invites.created_by は必須のため） */
export const OFFICE_ID = 'jimukyoku-000000';

export type OperatorSql = {
	header: string;
	/** 流す前に見る SELECT */
	before: { what: string; sql: string }[];
	statements: string[];
	/** 流したあとに見る SELECT */
	after: { what: string; sql: string }[];
};

const noOperator = "NOT EXISTS (SELECT 1 FROM user WHERE role = 'operator')";

/** 1つ目：事務局の行と、招待コードを1つ。運営がいるか、使っていないコードがあれば、何も変えない */
export function codeSql({ code, now }: { code: string; now: number }): OperatorSql {
	if (!isInviteCode(code)) throw new Error('招待コードの形が違います');
	const office = literal(OFFICE_ID);
	return {
		header: `-- 最初の招待コードを作る SQL（Issue #203）。流す前に、運営者の確認を取る\n-- 招待コード：${code}`,
		before: [],
		statements: [
			`INSERT INTO user (id, name, email, email_verified, created_at, updated_at) SELECT ${office}, '事務局', 'jimukyoku@users.invalid', 0, ${now}, ${now} WHERE ${noOperator} ON CONFLICT (id) DO NOTHING`,
			`INSERT INTO invites (code, created_by, created_at) SELECT ${literal(code)}, ${office}, ${now} WHERE ${noOperator} AND NOT EXISTS (SELECT 1 FROM invites WHERE created_by = ${office} AND used_at IS NULL AND revoked_at IS NULL)`
		],
		after: [{ what: '1件で、code がこのファイルの先頭のものと同じこと', sql: `SELECT code FROM invites WHERE created_by = ${office} AND used_at IS NULL AND revoked_at IS NULL` }]
	};
}

/** 2つ目：事務局のコードで登録した、その表示名の人を運営にする。ちょうど1人に決まらないときと、運営がもういるときは、何も変えない */
export function roleSql({ name }: { name: string }): OperatorSql {
	if (!/^参加者\d{6}$/.test(name)) throw new Error('表示名は「参加者」と半角の6桁です');
	const target = `FROM user u JOIN invites i ON i.used_by = u.id WHERE i.created_by = ${literal(OFFICE_ID)} AND u.name = ${literal(name)}`;
	return {
		header: `-- 最初の運営を決める SQL（Issue #203）。流す前に、運営者の確認を取る\n-- 対象の表示名：${name}`,
		before: [{ what: '1件で、表示名と登録した時刻が、いま登録した人と同じこと。0件なら、まだ登録していないか、名前が違う', sql: `SELECT u.id, u.name, u.role, datetime(u.created_at / 1000, 'unixepoch', '+9 hours') AS registered ${target}` }],
		statements: [`UPDATE user SET role = 'operator' WHERE id = (SELECT u.id ${target}) AND (SELECT count(*) ${target}) = 1 AND ${noOperator}`],
		after: [{ what: '1件で、対象の人の role が operator になっていること', sql: "SELECT id, name, role FROM user WHERE role = 'operator'" }]
	};
}
