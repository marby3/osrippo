// 本番の D1 に最初に入れる、対象3法の SQL（設計書 docs/spec/203.md の7）。読める法律は入れない（sync:readable が入れる）
import { seedStatements, TARGET_LAWS } from '../db/seed';

/** 1行でもあれば、空の DB ではない */
const EMPTY_TABLES = ['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'search_bigram', 'committee_laws', 'bills'];

/**
 * 空でない DB では、1文目が失敗して止まる：id などに NULL を入れようとして、NOT NULL の決まりに当たる（空なら0行の INSERT で、何も起きない）。
 * SQL には「条件に合わなければ止める」文がないため。流し直しや、途中まで入った DB で、検索の行が二重になるのを防ぐ
 */
const stopUnlessEmpty = `INSERT INTO laws (id, title, title_kana, law_num) SELECT NULL, NULL, NULL, NULL WHERE ${EMPTY_TABLES.map((t) => `EXISTS (SELECT 1 FROM ${t})`).join(' OR ')};`;

/** load(name) は tests/fixtures/egov/<name>.json の中身を返す */
export function launchSeedSql(load: (name: string) => unknown): string {
	return [
		'-- 対象3法を入れる SQL（Issue #203）。空の D1 にだけ流す。流す前に、運営者の確認を取る',
		'-- 「NOT NULL constraint failed: laws.…」で止まったら、空の D1 ではない。何も変わっていないので、消したり流し直したりせずに、中を見る',
		stopUnlessEmpty,
		...seedStatements(TARGET_LAWS, load)
	].join('\n').concat('\n');
}
