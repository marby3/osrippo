// 動いている D1 に、あとから委員会と法律を足す SQL（Issue #251。設計書 docs/spec/251.md、手順は docs/launch.md の E）。
// D1 にはつながない。e-Gov から取る fetchCommittee と、SQL を作る addCommitteeSql を分ける
import { BASELINE_DATE, parseLaw, type EgovNode } from '../domain/law';
import { ADDED_COMMITTEES, ID_BLOCK, type AddedCommittee, type AddedLaw } from '../db/added-laws';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import { checkRevision, isRetryable, readLawText, type FetchJson } from '../egov/client';
import { oldestFirst, revisionStatus, type EgovRevision } from '../egov/revision';
import { ToolError } from './out';

type RevisionList = { law_info: { law_num: string }; revisions: EgovRevision[] };
type Load = (name: string) => unknown;

/**
 * 同じ施行日の中で、最後に「現行」だった版（2026-12-23 の一覧で確かめた）。「現行」が次の版に移ると一覧からは分からなくなるので、覚えておく。
 * 覚えないと、改正の履歴で、政治資金規正法の22条の7が1月1日に変わったように見える
 */
const LAST_OF_DAY = ['323AC1000000194_20260101_507AC0000000041'];

export function committeeOf(id: number): AddedCommittee {
	const found = ADDED_COMMITTEES.find((c) => c.id === id);
	if (!found) throw new ToolError(`委員会の番号は、${ADDED_COMMITTEES.map((c) => `${c.id}（${c.name}）`).join('、')} です`);
	return found;
}

/** 予行：一覧（新しい順）を、その日になったときの形にする。施行日が来た版を施行済みにし、いちばん新しい版を「現行」にする */
export function asOfList<T extends { amendment_enforcement_date: string; current_revision_status: string }>(revisions: readonly T[], date: string): T[] {
	const due = revisions.findIndex((r) => r.current_revision_status === 'UnEnforced' && r.amendment_enforcement_date <= date);
	if (due < 0) return revisions.map((r) => ({ ...r }));
	return revisions.map((r, i) => (i < due ? { ...r } : { ...r, current_revision_status: i === due ? 'CurrentEnforced' : 'PreviousEnforced' }));
}

/** 一覧の行を使う形にする：予行の日付と、同じ日の並び */
function listOf(load: Load, law: AddedLaw, asOf?: string): RevisionList {
	const raw = load(`law_revisions_${law.id}`) as RevisionList;
	const revisions = asOf ? asOfList(raw.revisions, asOf) : [...raw.revisions];
	for (const id of LAST_OF_DAY) {
		const from = revisions.findIndex((r) => r.law_revision_id === id);
		if (from < 0) continue;
		const [row] = revisions.splice(from, 1);
		revisions.splice(revisions.findIndex((r) => r.amendment_enforcement_date <= row.amendment_enforcement_date), 0, row);
	}
	return { ...raw, revisions };
}

/** DB に入れる版（古い順）。起点より前は入れない（seedStatements と同じ） */
function chosenOf(revisions: EgovRevision[]) {
	const all = oldestFirst(revisions);
	return all.slice(Math.max(all.findLastIndex((r) => r.amendment_enforcement_date <= BASELINE_DATE), 0));
}

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const inList = (ids: readonly string[]) => `(${ids.map(quote).join(', ')})`;
/**
 * 番号を空けておく幅。流しはじめに、条と版の表へ「始まり＋この幅」の行を1つずつ置き、入れ終わったら消す。
 * ほかの法律の番号は、同期（law-sync.ts）も、可決した法案で足す条（if-world.ts）も、いまの最大の次になる。途中で止まったあいだに、
 * これから使う番号へ入り込まないように、先にいちばん大きい番号を押さえる。入れ終わったあとは、流し直さないので、入り込んでもよい
 */
const RESERVED = ID_BLOCK / 2;
const range = (law: AddedLaw) => `BETWEEN ${law.firstId} AND ${law.firstId + RESERVED}`;

/** 流せない理由。どれも0件なら流せる。名前は、前の確かめの欄の名前になる */
function blockers({ id, name, laws }: AddedCommittee): Record<string, string> {
	const ids = inList(laws.map((l) => l.id));
	return {
		// 対象3法がそろっていない（最初の SQL が終わっていない）
		base_missing: `SELECT ${TARGET_LAWS.length} - count(*) FROM committee_laws WHERE law_id IN ${inList(TARGET_LAWS)}`,
		// もう足してある（引っ込めてあるときも）。委員会の行は、全部を入れ終わったあとに入る
		already_added: `SELECT count(*) FROM committees WHERE id = ${id} AND name = ${quote(name)}`,
		// 使う番号に、ほかの法律の行がある
		ids_used: laws
			.map(
				(l) =>
					`(SELECT count(*) FROM provisions WHERE id ${range(l)} AND law_id <> ${quote(l.id)}) + (SELECT count(*) FROM provision_versions v WHERE v.id ${range(l)} AND NOT EXISTS (SELECT 1 FROM provisions p WHERE p.id = v.provision_id AND p.law_id = ${quote(l.id)}))`
			)
			.join(' + ')
			.replace(/^/, 'SELECT '),
		// 同じ番号の委員会が、ほかの名前である
		name_differs: `SELECT count(*) FROM committees WHERE id = ${id} AND name <> ${quote(name)}`,
		// もうこの法律の法案がある
		bills_exist: `SELECT count(*) FROM bill_laws WHERE law_id IN ${ids}`
	};
}

const columns = (of: Record<string, string>) => `SELECT ${Object.entries(of).map(([k, sql]) => `(${sql}) AS "${k}"`).join(', ')}`;

export type Checks = {
	/** 前の確かめ。全部0なら流せる */
	before: string;
	/** 前とあとで比べる：いまの3本と、利用者のもの */
	compare: string;
	/** あとの確かめ。expected と同じになる */
	after: string;
	expected: Record<string, string | number>;
};
export type AddSql = { sql: string; /** もう一度出す */ show: string; /** 引っ込める */ hide: string; checks: Checks; rehearsal: boolean; current: { title: string; revisionId: string; date: string }[] };

/** load(name) は、取っておいた law_revisions_<法令ID> と law_data_<版> の中身を返す。asOf は予行の日付 */
export function addCommitteeSql(committeeId: number, load: Load, { asOf }: { asOf?: string } = {}): AddSql {
	const committee = committeeOf(committeeId);
	const { id, name, laws } = committee;
	const made = laws.map((law) => {
		const list = listOf(load, law, asOf);
		const chosen = chosenOf(list.revisions);
		const current = chosen.findLast((r) => revisionStatus(r.current_revision_status) === 'enforced');
		if (!current) throw new ToolError(`${law.title}：施行済みの版がありません`);
		if (current.law_title !== law.title) throw new ToolError(`${law.title}：題名が違います（${current.law_title}）`);
		if (law.notBefore && current.amendment_enforcement_date < law.notBefore)
			throw new ToolError(
				`${law.title}：e-Gov の「現行」が、まだ ${current.amendment_enforcement_date} 施行の版です。${law.notBefore} の改正が「現行」になってから取り直してください（予行なら --as-of ${law.notBefore}）`
			);
		const statements = seedStatements([law.id], (n) => (n === `law_revisions_${law.id}` ? list : load(n)), { provisionId: law.firstId, versionId: law.firstId });
		const articles = parseLaw((load(`law_data_${current.law_revision_id}`) as { law_full_text: EgovNode }).law_full_text).length;
		return { law, current, statements, revisions: chosen.length, articles };
	});

	const stop = blockers(committee);
	const guard = `INSERT INTO laws (id, title, title_kana, law_num) SELECT NULL, NULL, NULL, NULL WHERE ${Object.values(stop).map((q) => `(${q}) <> 0`).join(' OR ')};`;
	const ids = inList(laws.map((l) => l.id));
	// 途中で止まった前の回の行を消す。委員会の行が入る前なので、この法律の法案はない（1文目で確かめている）。
	// 番号ではなく法律で選ぶ（ほかの法律の行が、離れた番号に入っていてもよい）。0:01 の処理が書いた取り込みの記録も消す
	const mine = `(SELECT id FROM provisions WHERE law_id IN ${ids})`;
	const versions = `(SELECT id FROM provision_versions WHERE provision_id IN ${mine})`;
	const clean = [
		`DELETE FROM search_trigram WHERE kind = 'provision' AND ref_id IN ${versions};`,
		`DELETE FROM search_bigram WHERE kind = 'provision' AND ref_id IN ${versions};`,
		...['if_import_articles', 'if_imports', 'if_import_runs', 'if_branches'].map((t) => `DELETE FROM ${t} WHERE law_id IN ${ids};`),
		`DELETE FROM provision_versions WHERE provision_id IN ${mine};`,
		`DELETE FROM provisions WHERE law_id IN ${ids};`,
		`DELETE FROM law_revisions WHERE law_id IN ${ids};`,
		`DELETE FROM laws WHERE id IN ${ids};`
	];
	/** 番号を押さえる行を、条を入れる前に置く。親のない号にして、どの画面にも出ないようにする */
	const reserve = ({ law, current, statements }: (typeof made)[number]) => {
		const at = statements.findIndex((x) => x.startsWith('INSERT INTO provisions '));
		const top = law.firstId + RESERVED;
		return [
			...statements.slice(0, at),
			`INSERT INTO provisions (id, law_id, kind) VALUES (${top}, ${quote(law.id)}, 'item');`,
			`INSERT INTO provision_versions (id, provision_id, from_revision_id, num, change) VALUES (${top}, ${top}, ${quote(current.law_revision_id)}, '0', 'baseline');`,
			...statements.slice(at)
		];
	};
	const tops = laws.map((l) => l.firstId + RESERVED).join(', ');
	// 読める法律の本文と索引を消す（索引が先）。行と名前は、一覧と略称に使うので残す。毎週の同期からは、対象3法と同じく「本文を読まない法律」に見える
	const unread = [
		`DELETE FROM readable_search WHERE rowid IN (SELECT id FROM readable_articles WHERE law_id IN ${ids});`,
		`DELETE FROM readable_articles WHERE law_id IN ${ids};`,
		`UPDATE readable_laws SET article_count = NULL, headings = NULL, synced_updated = updated WHERE id IN ${ids};`
	];

	/**
	 * 押さえた番号の行を消し、書く画面と一覧に出す。委員会の行（入れ終わった印）があるときだけで、何度流してもよい。
	 * 押さえた行は、印のあとで消す（先に消すと、そのあいだに番号が入り込み、流し直せなくなる）
	 */
	const finished = `EXISTS (SELECT 1 FROM committees WHERE id = ${id} AND name = ${quote(name)})`;
	const show = [
		`DELETE FROM provision_versions WHERE id IN (${tops}) AND provision_id = id AND num = '0' AND ${finished};`,
		`DELETE FROM provisions WHERE id IN (${tops}) AND kind = 'item' AND parent_id IS NULL AND ${finished};`,
		// 最後の文：ここで初めて、書く画面と委員会の一覧に出る
		`INSERT INTO committee_laws (committee_id, law_id) SELECT c.id, l.id FROM committees c JOIN laws l ON l.id IN ${ids} WHERE c.id = ${id} AND c.name = ${quote(name)} ON CONFLICT DO NOTHING;`
	].join('\n');
	/** 引っ込める。この委員会の法律の法案があれば、何もしない。法律の行は残す（毎日の同期が続く） */
	const hide = `DELETE FROM committee_laws WHERE committee_id = ${id} AND NOT EXISTS (SELECT 1 FROM bill_laws WHERE law_id IN ${ids});`;

	const rehearsal = asOf !== undefined;
	const sql = [
		...(rehearsal ? [`-- 【予行】${asOf} になったことにして作った SQL。本番とステージングには流さない`] : []),
		`-- 委員会${id}「${name}」と、${laws.map((l) => l.title).join('、')}を足す SQL（Issue #251）。流す前に、運営者の確認を取る`,
		...made.map((m) => `-- ${m.law.title}：いまの版 ${m.current.law_revision_id}（${m.current.amendment_enforcement_date} 施行）、版 ${m.revisions}`),
		'-- 「NOT NULL constraint failed: laws.…」で止まったら、何も変わっていない。前の確かめ（mae.sql）の、0でない欄を見る',
		guard,
		...clean,
		...made.flatMap(reserve),
		...unread,
		// ここまで来たら、流し直さない印
		`INSERT INTO committees (id, name) VALUES (${id}, ${quote(name)});`,
		show
	]
		.join('\n')
		.concat('\n');

	const base = inList(TARGET_LAWS);
	const compare = columns({
		revisions: `SELECT count(*) FROM law_revisions WHERE law_id IN ${base}`,
		provisions: `SELECT count(*) || '/' || sum(id) FROM provisions WHERE law_id IN ${base}`,
		versions: `SELECT count(*) || '/' || sum(v.id) || '/' || sum(length(v.text)) || '/' || count(v.to_revision_id) FROM provision_versions v JOIN provisions p ON p.id = v.provision_id WHERE p.law_id IN ${base}`,
		if_revisions: 'SELECT count(*) FROM if_revisions',
		if_imports: 'SELECT count(*) FROM if_imports',
		issues: 'SELECT count(*) FROM issues',
		bills: 'SELECT count(*) FROM bills',
		bill_changes: 'SELECT count(*) FROM bill_changes',
		supports: 'SELECT count(*) FROM bill_supports',
		votes: 'SELECT count(*) FROM votes',
		posts: 'SELECT count(*) FROM posts',
		users: 'SELECT count(*) FROM user',
		participants: 'SELECT COALESCE(sum(active_count), 0) FROM session_participants'
	});
	const currentId = (lawId: string) => `SELECT id FROM law_revisions WHERE law_id = ${quote(lawId)} AND branch = 'real' AND status = 'enforced' ORDER BY seq DESC LIMIT 1`;
	const after: Record<string, [sql: string, expected: string | number]> = { laws: [`SELECT count(*) FROM committee_laws WHERE committee_id = ${id}`, laws.length], readable_left: [`SELECT count(*) FROM readable_articles WHERE law_id IN ${ids}`, 0] };
	for (const m of made) {
		const law = m.law;
		after[`${law.title}_current`] = [currentId(law.id), m.current.law_revision_id];
		after[`${law.title}_revisions`] = [`SELECT count(*) FROM law_revisions WHERE law_id = ${quote(law.id)}`, m.revisions];
		after[`${law.title}_articles`] = [
			`SELECT count(*) FROM provision_versions v JOIN provisions p ON p.id = v.provision_id JOIN law_revisions f ON f.id = v.from_revision_id LEFT JOIN law_revisions t ON t.id = v.to_revision_id JOIN law_revisions c ON c.id = (${currentId(law.id)}) WHERE p.law_id = ${quote(law.id)} AND p.kind = 'article' AND f.seq <= c.seq AND (t.seq IS NULL OR t.seq > c.seq)`,
			m.articles
		];
		after[`${law.title}_not_searchable`] = [`SELECT count(*) = 0 FROM search_trigram WHERE kind = 'provision' AND ref_id ${range(law)}`, 0];
	}
	return {
		sql,
		show,
		hide,
		rehearsal,
		current: made.map((m) => ({ title: m.law.title, revisionId: m.current.law_revision_id, date: m.current.amendment_enforcement_date })),
		checks: {
			before: columns(stop),
			compare,
			after: columns(Object.fromEntries(Object.entries(after).map(([k, [q]]) => [k, q]))),
			expected: Object.fromEntries(Object.entries(after).map(([k, [, v]]) => [k, v]))
		}
	};
}

/** e-Gov への負荷：読める法律の取り込みと同じく、1件ずつ1秒あけ、やり直しは5秒あけて1回 */
const PACE = 1_000;
const RETRY_WAIT = 5_000;

export type Store = { has: (name: string) => boolean; write: (name: string, value: unknown) => void };

/** e-Gov から、一覧と、入れる版の本文を取る。形を確かめてから書く。施行済みで「現行」でない版は変わらないので、取ってあれば読み直さない */
export async function fetchCommittee(committeeId: number, fetchJson: FetchJson, wait: (ms: number) => Promise<void>, store: Store): Promise<{ read: number }> {
	let read = 0;
	const get = async (path: string) => {
		if (read++) await wait(PACE);
		const url = `https://laws.e-gov.go.jp/api/2/${path}`;
		try {
			return await fetchJson(url);
		} catch (e) {
			if (!isRetryable(e)) throw e;
			await wait(RETRY_WAIT);
			return fetchJson(url);
		}
	};
	for (const law of committeeOf(committeeId).laws) {
		const list = (await get(`law_revisions/${law.id}`)) as RevisionList;
		if (!Array.isArray(list?.revisions) || !list.revisions.length || typeof list.law_info?.law_num !== 'string') throw new ToolError(`${law.title}：版の一覧の形が違います`);
		for (const r of chosenOf(list.revisions)) {
			checkRevision(r);
			const name = `law_data_${r.law_revision_id}`;
			if (r.current_revision_status === 'PreviousEnforced' && store.has(name)) continue;
			const body = await get(`law_data/${r.law_revision_id}`);
			await readLawText(async () => body, r.law_revision_id);
			store.write(name, body);
		}
		// 一覧は最後に書く。途中で止まったら、前の一覧のまま
		store.write(`law_revisions_${law.id}`, list);
	}
	return { read };
}
