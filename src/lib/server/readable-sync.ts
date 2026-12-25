// 読める法律の取り込み（Issue #162、設計書 docs/spec/162.md 決めたこと3）。e-Gov の一覧の法律と憲法を、最新の版だけ入れる。
// 自宅サーバーの入口（scripts/sync-readable.ts）と db:reset から読むので、cloudflare:workers、import.meta.env、#lib に頼らない
import { asc, eq, inArray, max } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { laws, readableArticles, readableExtras, readableLawNames, readableLaws } from '../db/schema';
import { parseWholeMain, type EgovNode, type Heading, type Paragraph } from '../domain/law';
import { parseExtras, sizeOf, splitBlocks } from '../domain/law/extras';
import { readableSearchText } from '../domain/search';
import { isRetryable, readLawBody, readLawList, type FetchJson, type ListedLaw } from '../egov/client';
import type { BatchDb } from './law';

// 全文検索の表は FTS5 で、スキーマでは管理しない（drizzle/0033_readable_laws.sql）。D1 の batch は値つきの db.run を受け付けないので、builder で書くためにここで形だけ宣言する。
// contentless_delete = 1 なので、消すときは rowid の DELETE だけでよい
const searchInsert = sqliteTable('readable_search', { rowid: integer('rowid').notNull(), text: text('text').notNull() });

// D1 の上限（https://developers.cloudflare.com/d1/platform/limits/）：1文の値は100個、1文100KB、1回の batch に1000文。余裕をとって下回る値にする
const MAX_PARAMS = 100;
const MAX_BYTES = 90_000;
const STATEMENTS_PER_BATCH = 500;
/**
 * 1条の paragraphs がこれを超える法令は失敗にする。値は文に結び付けて送るので、1文100KBの上限には数えない。1つの値と1行の上限（2MB）より余裕をとる
 * （設計書 docs/spec/251.md。地方税法第53条は約100KB）
 */
const ARTICLE_MAX_BYTES = 1_000_000;
/** e-Gov への負荷（決めたこと3の8）：1件ずつ1秒あけ、やり直しは5秒あけて1回 */
const PACE = 1_000;
const RETRY_WAIT = 5_000;

export type Sleep = (ms: number) => Promise<void>;
export const sleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** 値の数と大きさで分ける。size は1行の大きさ（バイト） */
function chunks<T>(rows: T[], perRow: number, size: (row: T) => number): T[][] {
	const result: T[][] = [];
	let chunk: T[] = [];
	let total = 0;
	for (const row of rows) {
		const s = size(row);
		if (chunk.length && ((chunk.length + 1) * perRow > MAX_PARAMS || total + s > MAX_BYTES)) {
			result.push(chunk);
			chunk = [];
			total = 0;
		}
		chunk.push(row);
		total += s;
	}
	if (chunk.length) result.push(chunk);
	return result;
}

const groups = <T>(rows: T[], size: number) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

/** 文の組を、組を割らずに size 文までの batch に詰める（1つの法令の文は同じ batch に入れる。前だけ通って名前が消えたまま残らないように） */
function packs<T>(sets: T[][], size: number): T[][] {
	const result: T[][] = [];
	let batch: T[] = [];
	for (const set of sets) {
		if (batch.length && batch.length + set.length > size) {
			result.push(batch);
			batch = [];
		}
		batch.push(...set);
	}
	if (batch.length) result.push(batch);
	return result;
}

const D1_DOWN = /D1 DB is overloaded|Network connection lost|storage operation exceeded timeout|Requests queued for too long|daily row (?:read|write) limit/i;
const SOCKET = /^(?:ECONN|ENOTFOUND$|EAI_AGAIN$|ETIMEDOUT$|EPIPE$|EHOSTUNREACH$|ENETUNREACH$|UND_ERR_)/;

/**
 * つながらない失敗か（e-Gov の 429・5xx・時間切れ・通信、D1 の過負荷・切断・1日の上限）。どの法律でも同じに失敗するもの。
 * 本文の形が違うなど、その法律だけの失敗は false。drizzle は元の失敗を cause に入れるので、5段までたどる
 */
export function isDisconnected(e: unknown): boolean {
	for (let i = 0; i < 5 && e instanceof Error; i++, e = e.cause) {
		if (isRetryable(e) || D1_DOWN.test(e.message) || SOCKET.test(String((e as { code?: unknown }).code ?? '')) || (e instanceof TypeError && e.message === 'fetch failed')) return true;
	}
	return false;
}

/** 1件ずつ間をあけて読み、429・5xx・タイムアウトは1回だけやり直す */
function paced(fetchJson: FetchJson, wait: Sleep): FetchJson {
	let first = true;
	return async (url) => {
		if (!first) await wait(PACE);
		first = false;
		try {
			return await fetchJson(url);
		} catch (e) {
			if (!isRetryable(e)) throw e;
			await wait(RETRY_WAIT);
			return fetchJson(url);
		}
	};
}

type SearchRow = { rowid: number; text: string };
const searchRowBytes = (r: SearchRow) => bytes(r.text) + 16;

/** 条の行から、索引の text を作り直す（入れたときと同じ文字列） */
const searchRowOf = (a: { id: number; caption: string; paragraphs: Paragraph[] }): SearchRow => ({ rowid: a.id, text: readableSearchText(a.caption, a.paragraphs) });

/** その法令の索引と条を消す文（索引が先。索引は rowid だけで消す。contentless_delete = 1） */
function deleteArticles(db: BatchDb, lawId: string): BatchItem<'sqlite'>[] {
	const ids = db.select({ id: readableArticles.id }).from(readableArticles).where(eq(readableArticles.lawId, lawId));
	return [db.delete(searchInsert).where(inArray(searchInsert.rowid, ids)), db.delete(readableArticles).where(eq(readableArticles.lawId, lawId))];
}

/** その法令の名前の行（正式名と略称）を書き直す文。本文の「特商法9条」を名前で引くため（Issue #165） */
function writeNames(db: BatchDb, law: ListedLaw): BatchItem<'sqlite'>[] {
	// 空の略称は入れない（マイグレーション 0035 と同じ）
	const names = [...new Set([law.title, ...law.abbrevs])].filter((n) => n !== '');
	return [
		db.delete(readableLawNames).where(eq(readableLawNames.lawId, law.lawId)),
		...chunks(names, 2, (n) => bytes(n) + 64).map((part) => db.insert(readableLawNames).values(part.map((name) => ({ name, lawId: law.lawId }))))
	];
}

/** 法令名などの欄（synced_updated・article_count・headings・extras_updated 以外） */
const fieldsOf = (law: ListedLaw) => ({
	title: law.title,
	titleKana: law.titleKana,
	lawNum: law.lawNum,
	lawType: law.lawType,
	category: law.category,
	abbrevs: law.abbrevs,
	promulgationDate: law.promulgationDate,
	lastAmended: law.lastAmended,
	revisionId: law.revisionId,
	updated: law.updated
});

type Stored = typeof readableLaws.$inferSelect;
const sameFields = (stored: Stored, law: ListedLaw) => {
	const fields = fieldsOf(law);
	return (Object.keys(fields) as (keyof typeof fields)[]).every((k) => JSON.stringify(stored[k]) === JSON.stringify(fields[k]));
};

/** 本文を入れ替える（決めたこと3の5）。途中で失敗しても synced_updated は NULL のままなので、次の回に読み直す */
async function replaceArticles(db: BatchDb, law: ListedLaw, body: { articles: { num: string; label: string; caption: string; paragraphs: Paragraph[] }[]; headings: Heading[] }) {
	const rows = body.articles.map((a, seq) => ({ seq, num: a.num, label: a.label, caption: a.caption, paragraphs: a.paragraphs, size: bytes(JSON.stringify(a.paragraphs)) }));
	const tooLarge = rows.find((r) => r.size > ARTICLE_MAX_BYTES);
	if (tooLarge) throw new Error(`${law.lawId}：第${tooLarge.num}条の本文が ${ARTICLE_MAX_BYTES} バイトを超えています`);

	await db.batch([
		db.update(readableLaws).set({ syncedUpdated: null, articleCount: null }).where(eq(readableLaws.id, law.lawId)),
		...deleteArticles(db, law.lawId)
	] as never);

	// id は表の最大値 + 1 から順に振る（索引の rowid を入れる前に決める）
	const [{ top }] = await db.select({ top: max(readableArticles.id) }).from(readableArticles);
	const first = (top ?? 0) + 1;
	const articles = rows.map(({ size, ...r }, i) => ({ id: first + i, lawId: law.lawId, ...r, size }));
	// 条と、その条の索引の行は同じ batch に入れる（索引だけ残ると、次の 'delete' と合わなくなる）
	for (const group of groups(articles, 1_000)) {
		const statements: BatchItem<'sqlite'>[] = [
			...chunks(group, 7, (a) => a.size + bytes(a.caption + a.label + a.num) + 64).map((part) => db.insert(readableArticles).values(part.map(({ size, ...a }) => a))),
			...chunks(group.map(searchRowOf), 2, searchRowBytes).map((part) => db.insert(searchInsert).values(part))
		];
		for (const batch of groups(statements, STATEMENTS_PER_BATCH)) await db.batch(batch as never);
	}

	await db
		.update(readableLaws)
		.set({ syncedUpdated: law.updated, articleCount: articles.length, headings: body.headings, revisionId: law.revisionId })
		.where(eq(readableLaws.id, law.lawId));
}

/** 保存している条が、本文から作った条と同じか。読み取り方を直したとき（Issue #207 の箇条書き）に、変わる法律だけを入れ替えるため */
async function sameArticles(db: BatchDb, lawId: string, articles: { num: string; label: string; caption: string; paragraphs: Paragraph[] }[]) {
	const stored = await db
		.select({ num: readableArticles.num, label: readableArticles.label, caption: readableArticles.caption, paragraphs: readableArticles.paragraphs })
		.from(readableArticles)
		.where(eq(readableArticles.lawId, lawId))
		.orderBy(asc(readableArticles.seq));
	const key = (list: typeof articles) => JSON.stringify(list.map((a) => [a.num, a.label, a.caption, a.paragraphs]));
	return key(stored) === key(articles);
}

/** 附則と別表を入れ替える（docs/spec/207.md）。途中で失敗しても extras_updated は NULL のままなので、次の回に読み直す */
async function replaceExtras(db: BatchDb, law: ListedLaw, text: EgovNode) {
	const rows = parseExtras(text).flatMap(({ blocks, ...extra }, seq) => splitBlocks(blocks).map((part, i) => ({ lawId: law.lawId, seq, part: i, ...extra, size: sizeOf(part), blocks: part })));
	await db.batch([
		db.update(readableLaws).set({ extrasUpdated: null }).where(eq(readableLaws.id, law.lawId)),
		db.delete(readableExtras).where(eq(readableExtras.lawId, law.lawId))
	] as never);
	const statements = chunks(rows, 8, (r) => bytes(JSON.stringify(r.blocks) + r.title + (r.lawNum ?? '')) + 64).map((part) => db.insert(readableExtras).values(part));
	// 1回に送る量を抑える（1文は90KBまで。100文で9MB）
	for (const batch of groups(statements, 100)) await db.batch(batch as never);
	await db.update(readableLaws).set({ extrasUpdated: law.updated }).where(eq(readableLaws.id, law.lawId));
}

export type ReadableSyncResult = {
	/** 一覧を読めなかったか、形が違ったときの理由。このときは何も書いていない */
	listError: string | null;
	/** 失敗した法令 */
	failed: string[];
	/** 本文を読んだ法令 */
	read: string[];
	/** 本則に条も項もない法令（ページは出さない。docs/readable-laws.md に載せる） */
	empty: string[];
	/** 消した法令（一覧から消えた） */
	removed: string[];
	/** report が止めたので、残りを読んでいない。次に流すと続きから進む */
	stopped: boolean;
};

/** 読める法律を取り込む。fetchJson は e-Gov の JSON を読む関数、wait は待つ関数（テストは待たない） */
export async function syncReadable(db: BatchDb, fetchJson: FetchJson, wait: Sleep, report?: (r: { ok: boolean; disconnected: boolean; done: number; total: number }) => boolean): Promise<ReadableSyncResult> {
	const result: ReadableSyncResult = { listError: null, failed: [], read: [], empty: [], removed: [], stopped: false };
	const egov = paced(fetchJson, wait);

	// 1. 一覧を全部読む（全ページと2つの種類が、そろって形を通ったときだけ次へ進む）
	let listed: ListedLaw[];
	try {
		listed = [...(await readLawList(egov, 'Act')), ...(await readLawList(egov, 'Constitution'))];
	} catch (e) {
		console.error('一覧を読めませんでした', e);
		result.listError = e instanceof Error ? e.message : String(e);
		return result;
	}
	// 未施行の版しかない法律は入れない
	const current = new Map(listed.filter((l) => l.currentRevisionStatus === 'CurrentEnforced').map((l) => [l.lawId, l]));

	// 2. 保存している行と比べる
	const playable = new Set((await db.select({ id: laws.id }).from(laws)).map((l) => l.id));
	const stored = new Map((await db.select().from(readableLaws)).map((r) => [r.id, r]));
	/** 法令ごとの文の組 */
	const toWrite: BatchItem<'sqlite'>[][] = [];
	const toRead: ListedLaw[] = [];
	/** 本則も必ず入れ替える法律。ほかは、附則と別表を入れ、本則は違っていたときだけ入れ替える（遊べる法律と、附則と別表を取り込む前に本則を入れた法律） */
	const withMain = new Set<string>();
	/** 前の回に読めなかったか、途中で止まった法律。ずっと読めない法律が先頭に固まって、新しい法律を待たせないように、後回しにする */
	const again: ListedLaw[] = [];
	for (const law of current.values()) {
		const row = stored.get(law.lawId);
		const isPlayable = playable.has(law.lawId);
		// 3. 欄を書く。遊べる法律は本文を読まないので、欄がそろった時点で済み
		const fields = { ...fieldsOf(law), ...(isPlayable ? { syncedUpdated: law.updated } : {}) };
		// 名前の行は法令の行のあと（外部キー）。欄が変わったときだけ書き直す
		if (!row) toWrite.push([db.insert(readableLaws).values({ id: law.lawId, ...fields }), ...writeNames(db, law)]);
		else if (!sameFields(row, law) || (isPlayable && row.syncedUpdated !== law.updated)) toWrite.push([db.update(readableLaws).set(fields).where(eq(readableLaws.id, law.lawId)), ...writeNames(db, law)]);
		// 条のない法律（0条）は、本則をまとめて入れる形にする前のもの（Issue #207）。附則と別表を入れるときに、一緒に読み直す
		const stale = !row || row.syncedUpdated !== law.updated;
		const noExtras = row?.extrasUpdated !== law.updated;
		if (!isPlayable && (stale || row.articleCount === null || (noExtras && row.articleCount === 0))) withMain.add(law.lawId);
		if (withMain.has(law.lawId) || noExtras) (row && (!stale || row.articleCount === null) ? again : toRead).push(law);
	}
	toRead.push(...again);
	for (const batch of packs(toWrite, STATEMENTS_PER_BATCH)) await db.batch(batch as never);

	// 4・5. 読み直す法令ごとに本文を読み、入れ替える。1つの失敗でほかを止めない
	for (const [i, law] of toRead.entries()) {
		let ok = false;
		let disconnected = false;
		try {
			const body = await readLawBody(egov, law.revisionId);
			const whole = body.articles.length ? undefined : parseWholeMain(body.text);
			const articles = whole ? [whole] : body.articles;
			if (withMain.has(law.lawId) || (!playable.has(law.lawId) && !(await sameArticles(db, law.lawId, articles)))) {
				await replaceArticles(db, law, { articles, headings: body.headings });
				if (!articles.length) result.empty.push(law.lawId);
			}
			await replaceExtras(db, law, body.text);
			result.read.push(law.lawId);
			ok = true;
		} catch (e) {
			console.error(`${law.lawId} の取り込みに失敗しました`, e);
			result.failed.push(law.lawId);
			disconnected = isDisconnected(e);
		}
		if (report && !report({ ok, disconnected, done: i + 1, total: toRead.length })) {
			result.stopped = true;
			return result;
		}
	}

	// 6. 一覧にない法令を消す（索引 → 条 → 附則と別表 → 名前 → 法令の行）
	for (const id of stored.keys()) {
		if (current.has(id)) continue;
		try {
			await db.batch([...deleteArticles(db, id), db.delete(readableExtras).where(eq(readableExtras.lawId, id)), db.delete(readableLawNames).where(eq(readableLawNames.lawId, id)), db.delete(readableLaws).where(eq(readableLaws.id, id))] as never);
			result.removed.push(id);
		} catch (e) {
			console.error(`${id} を消せませんでした`, e);
			result.failed.push(id);
		}
	}
	return result;
}
