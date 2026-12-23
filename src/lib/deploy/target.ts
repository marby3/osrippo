// 取り込みのスクリプト（sync:laws・sync:readable・backfill:law-refs）を、手元・ステージング・本番の D1 につなぐ（設計書 docs/spec/203.md の6・7）。
// 本番は、確認の言葉がなければ、することを書き出すだけで何も変えない。本物につなぐ所（open）は、外から渡す
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { drizzle } from 'drizzle-orm/d1';
import { TARGET_LAWS } from '../db/seed';
import type { BatchDb } from '../server/law';
import { isRealDatabaseId } from './production';

const TASKS = {
	/** batch：自宅サーバーのタイマーから、確認の言葉なしで流してよい。limit：数を区切れる */
	'sync:laws': { what: '遊べる法律の、現実の改正を取り込む', batch: true, limit: false },
	'sync:readable': { what: '読める法律を取り込む（変わった分だけ）', batch: true, limit: true },
	'backfill:law-refs': { what: '前に書かれた本文から、条へのリンクの表を作る', batch: false, limit: false }
};
export type TaskName = keyof typeof TASKS;

/** 取り込みの1本ごとの知らせ。false を返すと、そこで止まる（syncReadable に渡す） */
export type Report = (r: { ok: boolean; /** つながらない失敗か（その法律だけの失敗なら false） */ disconnected: boolean; done: number; total: number }) => boolean;
export type TaskContext = { report: Report };

type Database = { binding: string; database_name: string; database_id: string };
type Config = { compatibility_date?: string; env?: Record<string, { d1_databases?: Partial<Database>[] }> };
export type TaskDeps = {
	/** wrangler.jsonc の中身 */
	config: unknown;
	/** いまのコミット。分からなければ null。clean は、コミットしていない変更がないこと */
	commit: { id: string; clean: boolean } | null;
	/** OSRIPPO_PRODUCTION_BATCH */
	batch: string | undefined;
	print: (line: string) => void;
	now: () => number;
	/** Ctrl+C で止められたときにすることを決める。返り値で、見張りを外す */
	onInterrupt: (cleanup: () => void) => () => void;
	/** wrangler の getPlatformProxy */
	open: (options: { persist: boolean | { path: string }; remoteBindings?: boolean; configPath?: string; envFiles?: string[] }) => Promise<{ env: { DB: D1Database }; dispose: () => Promise<void> }>;
};

/** 無料プランの1日の上限と、知らせ始める行数 */
const FREE_DAILY_ROWS = 100_000;
const WARN_ROWS = 80_000;
/** 1本も成功しないまま、つながらない失敗がこれだけになったら止まる。その法律だけの失敗は数えない（流し直したときに、先頭に集まって先へ進めなくなるため） */
const MAX_FAILURES = 5;
/** 残りがこれより少なければ、失敗だけが残った回かもしれないので、止まらずに全部を試す */
const FEW = 20;
const EXIT = { ok: 0, failed: 1, usage: 2, unconfirmed: 3 };

const comma = (n: number) => n.toLocaleString('en-US');

/** 書いた行数を数える D1。数は、D1 が結果に付ける値（表と索引の行）。INSERT … RETURNING のように行を返す文の分は入らないことがある */
export function meterD1(db: D1Database, onWrite: (total: number) => void): { db: D1Database; written: () => number } {
	let total = 0;
	const originals = new WeakMap<object, D1PreparedStatement>();
	const count = <T extends { meta?: { rows_written?: number } }>(result: T): T => {
		total += result.meta?.rows_written ?? 0;
		onWrite(total);
		return result;
	};
	const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
		const wrapped = {
			bind: (...values: unknown[]) => wrap(s.bind(...values)),
			all: async () => count(await s.all()),
			run: async () => count(await s.run()),
			raw: (options?: never) => s.raw(options as never),
			first: (column?: never) => s.first(column as never)
		} as unknown as D1PreparedStatement;
		originals.set(wrapped, s);
		return wrapped;
	};
	const metered = {
		prepare: (sql: string) => wrap(db.prepare(sql)),
		// 本物の D1 は、自分の作った文しか受け取らない
		batch: async (list: D1PreparedStatement[]) => (await db.batch(list.map((s) => originals.get(s) ?? s))).map(count)
	} as unknown as D1Database;
	return { db: metered, written: () => total };
}

class Usage extends Error {}

function read(task: TaskName, args: string[]) {
	let values;
	try {
		({ values } = parseArgs({ args, options: { env: { type: 'string' }, remote: { type: 'boolean', default: false }, 'persist-to': { type: 'string' }, confirm: { type: 'string' }, limit: { type: 'string' } } }));
	} catch {
		throw new Usage('引数が違います');
	}
	const { env, remote, confirm } = values;
	if (remote !== (env !== undefined)) throw new Usage('--env と --remote は、一緒に付けてください');
	if (remote && values['persist-to'] !== undefined) throw new Usage('--remote と --persist-to は、一緒に付けられません');
	if (env !== undefined && env !== 'staging' && env !== 'production') throw new Usage('--env は staging か production です');
	if (confirm !== undefined && env !== 'production') throw new Usage('--confirm は、本番のときだけ付けます');
	if (values.limit !== undefined && !TASKS[task].limit) throw new Usage('--limit は、sync:readable だけです');
	if (values.limit !== undefined && !/^[1-9]\d{0,4}$/.test(values.limit)) throw new Usage('--limit は、1以上の数です');
	return { env: env as 'staging' | 'production' | undefined, confirm, persistTo: values['persist-to'], limit: values.limit === undefined ? Infinity : Number(values.limit) };
}

class Refused extends Error {}

/** その環境の D1 だけを書いた設定。wrangler.jsonc に remote: true を書くと、wrangler dev が本物を開いてしまう */
function remoteConfig(config: Config, env: string) {
	const of = (name: string) => config.env?.[name]?.d1_databases?.find((d) => d.binding === 'DB');
	const d1 = of(env);
	if (!d1?.database_id || !d1.database_name || !isRealDatabaseId(d1.database_id)) throw new Refused(`wrangler.jsonc の env.${env} の D1 の ID が、まだ仮の値です。つないでいません`);
	// 貼り間違えると、ステージングのつもりで、確認の言葉なしに本番へ書いてしまう
	if (of('staging')?.database_id === of('production')?.database_id) throw new Refused('wrangler.jsonc の、ステージングと本番の D1 の ID が同じです。つないでいません');
	return { name: 'osrippo-torikomi', compatibility_date: config.compatibility_date, d1_databases: [{ binding: 'DB', database_name: d1.database_name, database_id: d1.database_id, remote: true }] };
}

async function stateOf(db: D1Database) {
	const row = await db
		.prepare(
			`SELECT (SELECT count(*) FROM laws WHERE id IN (${TARGET_LAWS.map(() => '?').join(', ')})) AS laws, (SELECT count(*) FROM committee_laws WHERE law_id IN (${TARGET_LAWS.map(() => '?').join(', ')})) AS finished, (SELECT count(*) FROM law_revisions) AS revisions, (SELECT count(*) FROM readable_laws) AS readable, (SELECT count(*) FROM readable_laws WHERE article_count IS NULL AND id NOT IN (SELECT id FROM laws)) AS unread`
		)
		.bind(...TARGET_LAWS, ...TARGET_LAWS)
		.first<{ laws: number; /** 最初に入れる SQL の、最後の文で入る行 */ finished: number; revisions: number; readable: number; unread: number }>();
	if (!row) throw new Error('D1 の状態を読めませんでした');
	return row;
}

const USAGE = (task: TaskName) =>
	`使い方：pnpm ${task} [--persist-to <手元の D1 のフォルダ>]\n　　　　pnpm ${task} --env <staging|production> --remote${TASKS[task].limit ? ' [--limit <本数>]' : ''} [--confirm <確認の言葉>]`;

/**
 * つないで、仕事を流し、終了コードを返す：0 済んだ、1 失敗した、2 引数の間違い、3 本番の確認がない（何も変えていない）。
 * work は、うまくいったかを返す
 */
export async function runTask(task: TaskName, args: string[], deps: TaskDeps, work: (db: BatchDb, context: TaskContext) => Promise<boolean>): Promise<number> {
	const { print } = deps;
	let given;
	try {
		given = read(task, args);
	} catch (e) {
		if (!(e instanceof Usage)) throw e;
		print(`${e.message}\n${USAGE(task)}`);
		return EXIT.usage;
	}
	const { env, limit } = given;
	const needsWord = env === 'production' && !(TASKS[task].batch && deps.batch === '1');
	let remote: ReturnType<typeof remoteConfig> | null = null;
	try {
		if (env) remote = remoteConfig(deps.config as Config, env);
		if (needsWord && !deps.commit?.clean) throw new Refused(`${deps.commit ? 'コミットしていない変更があります' : 'いまのコミットが分かりません'}。確認の言葉が、コードの変化を見つけられないので、本番には流せません。つないでいません`);
	} catch (e) {
		if (!(e instanceof Refused)) throw e;
		print(e.message);
		return EXIT.failed;
	}

	const folder = remote ? mkdtempSync(join(tmpdir(), 'osrippo-torikomi-')) : null;
	const removeFolder = () => folder && rmSync(folder, { recursive: true, force: true });
	/** 仕事を始めたら、書いた行数と秒数を出す文になる */
	let summary: (() => string) | null = null;
	const removeInterrupt = deps.onInterrupt(() => {
		removeFolder();
		if (summary) print(`止めました。${summary()}\nもう一度流すと、続きから進みます`);
	});
	let proxy: Awaited<ReturnType<TaskDeps['open']>> | null = null;
	try {
		if (folder) {
			const configPath = join(folder, 'wrangler.json');
			writeFileSync(configPath, JSON.stringify(remote), { mode: 0o600 });
			proxy = await deps.open({ configPath, persist: false, envFiles: [] });
		} else {
			proxy = await deps.open({ persist: given.persistTo === undefined ? true : { path: join(given.persistTo, 'v3') }, remoteBindings: false });
		}

		if (remote) {
			const state = await stateOf(proxy.env.DB);
			// 欠けたまま流すと、欠けた法律を読める法律として入れたり、欠けた版の上に改正を重ねたりする
			if (state.laws !== TARGET_LAWS.length || state.finished !== TARGET_LAWS.length) {
				print(
					state.laws === 0
						? '対象3法が入っていません。先に、pnpm launch:seed の SQL を流してください（docs/launch.md）。何も変えていません'
						: `対象3法を入れる SQL が、途中で止まっています（法律 ${state.laws}本、終わりの印 ${state.finished} / ${TARGET_LAWS.length}）。何も変えていません。消したり流し直したりせずに、中を見てください`
				);
				return EXIT.failed;
			}
			const { database_name: name, database_id: id } = remote.d1_databases[0];
			const plan = [
				`つなぐ先：${env === 'production' ? '本番' : 'ステージング'}の D1（${name}、${id}）`,
				`すること：${task}：${TASKS[task].what}`,
				...(TASKS[task].limit ? [`本数の区切り：${limit === Infinity ? 'なし' : `${limit}本`}`] : []),
				`コミット：${deps.commit ? `${deps.commit.id}${deps.commit.clean ? '' : '（コミットしていない変更あり）'}` : '不明'}`,
				`いまの中身：対象3法 ${state.laws}本（版 ${state.revisions}）、読める法律 ${state.readable}本（条をまだ読んでいない ${state.unread}本）`
			];
			plan.forEach(print);
			if (task === 'sync:readable' && state.readable - state.unread < 1000) print('はじめての取り込みでは、約25万行を書きます。無料プランの D1 は1日10万行で止まるので、有料プランに切り替えてから流してください');
			if (needsWord) {
				const word = `production-${createHash('sha256').update(plan.join('\n')).digest('hex').slice(0, 8)}`;
				if (given.confirm !== word) {
					if (given.confirm !== undefined) print('確認の言葉が違います。書き出したあとで、コード、引数、D1 の中身のどれかが変わったかもしれません');
					print(`まだ何も変えていません。上のとおりでよければ、次を付けて、もう一度流してください\n--confirm ${word}`);
					return EXIT.unconfirmed;
				}
			}
		}

		const started = deps.now();
		const elapsed = () => (deps.now() - started) / 1000;
		let warned = false;
		const metered = meterD1(proxy.env.DB, (total) => {
			if (!remote || warned || total < WARN_ROWS) return;
			warned = true;
			print(`【知らせ】この回で ${comma(total)}行を書きました。無料プランの D1 は、1日${FREE_DAILY_ROWS / 10_000}万行で、その日の読み書きが両方とも止まります。有料プランでなければ、ここで止めてください（Ctrl+C。続きから流せます）`);
		});
		summary = () => `書いた行 ${comma(metered.written())}行、${Math.round(elapsed())}秒`;
		let succeeded = false;
		let failures = 0;
		/** 途中で止まった（残りがある） */
		let rest = false;
		let gaveUp = false;
		let firstAt = 0;
		const report: Report = ({ ok, disconnected, done, total }) => {
			succeeded ||= ok;
			if (disconnected) failures++;
			if (done === 1) firstAt = elapsed();
			// はじめの5本は、つながるかと1本の秒数を見るため
			if (done <= 5 || done % 100 === 0 || done === total) print(`${done} / ${total}本（${comma(metered.written())}行、${Math.round(elapsed())}秒）`);
			if (done === 5 && total > 5) {
				// 一覧を読む時間と、法律の行を書く時間は、1本目までに入っている
				const each = (elapsed() - firstAt) / 4;
				print(`残りの見込み：約${Math.ceil((each * (total - done)) / 60)}分（1本 ${each.toFixed(1)}秒）`);
			}
			if (!succeeded && failures >= MAX_FAILURES && total > FEW) {
				gaveUp = rest = true;
				print(`1本も成功しないまま、${failures}本でつながらなかったので、止まりました。e-Gov か D1 が止まっているかもしれません。時間をおいて、もう一度流してください`);
				return false;
			}
			if (done >= limit && done < total) {
				rest = true;
				print(`${limit}本で区切りました。続きは、同じ命令をもう一度流す`);
				return false;
			}
			return true;
		};
		const ok = (await work(drizzle(metered.db) as unknown as BatchDb, { report })) && !gaveUp;
		print(summary());
		if (!ok) print(rest ? '途中までの分は残っています。もう一度流すと、続きから進みます' : '失敗した分は、次に流したときに、もう一度試します。ほかの分は済んでいます');
		return ok ? EXIT.ok : EXIT.failed;
	} catch (e) {
		print(`失敗しました：${e instanceof Error ? e.message : String(e)}`);
		if (summary) print(`${summary()}\n途中までの分は残っています。もう一度流すと、続きから進みます`);
		return EXIT.failed;
	} finally {
		removeInterrupt();
		await proxy?.dispose();
		removeFolder();
	}
}
