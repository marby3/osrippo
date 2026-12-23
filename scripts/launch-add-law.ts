// 動いている D1 に、あとから委員会と法律を足す SQL を作る（Issue #251。手順は docs/launch.md の E）。D1 にはつながない
//   pnpm launch:add-law -- --committee <2|3> --fetch --data <リポジトリの外のフォルダ>
//       … e-Gov から、版の一覧と本文を取っておく（労働基準法と著作権法で約1分）
//   pnpm launch:add-law -- --committee <2|3> --data <同じフォルダ> --out <リポジトリの外のフォルダ> [--as-of <日付>]
//       … 足す SQL（tasu.sql）と、前の確かめ（mae.sql）、比べる（kurabe.sql）、あとの確かめ（ato.sql）、引っ込める（kakusu.sql）、もう一度出す（dasu.sql）を書く。--as-of は予行（その日になったことにする）
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { addCommitteeSql, committeeOf, fetchCommittee } from '../src/lib/deploy/add-law';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';
import { fetchEgovJson } from '../src/lib/egov/client';
import { sleep } from '../src/lib/server/readable-sync';

const root = join(import.meta.dirname, '..');
/** 取ってからこの日数を過ぎたら、取り直す（そのあいだに「現行」が変わりうる） */
const FRESH_DAYS = 2;
const DAY = 86_400_000;

await runTool('使い方：pnpm launch:add-law -- --committee <2|3> --data <フォルダ> (--fetch | --out <フォルダ> [--as-of <YYYY-MM-DD>])', async () => {
	const { values } = parseArgs({ args: toolArgs(), options: { committee: { type: 'string' }, data: { type: 'string' }, out: { type: 'string' }, fetch: { type: 'boolean', default: false }, 'as-of': { type: 'string' } } });
	const asOf = values['as-of'];
	if (!values.data) throw new ToolError('--data がありません');
	if (values.fetch === (values.out !== undefined)) throw new ToolError('--fetch か --out の、どちらか1つを付けてください');
	if (asOf !== undefined && (values.fetch || !/^\d{4}-\d{2}-\d{2}$/.test(asOf))) throw new ToolError('--as-of は、--out と一緒に、2027-01-01 の形で付けてください');
	const committee = committeeOf(Number(values.committee));
	const data = outsidePath(root, values.data);
	const pathOf = (name: string) => join(data, `${name}.json`);
	const stamp = pathOf(`fetched-${committee.id}`);

	if (values.fetch) {
		mkdirSync(data, { recursive: true });
		// 途中で失敗したら、前の回の印で SQL を作らないように、先に消す
		rmSync(stamp, { force: true });
		const write = (name: string, value: unknown) => {
			writeFileSync(`${pathOf(name)}.tmp`, JSON.stringify(value));
			renameSync(`${pathOf(name)}.tmp`, pathOf(name));
		};
		const { read } = await fetchCommittee(committee.id, fetchEgovJson, sleep, { has: (name) => existsSync(pathOf(name)), write });
		write(`fetched-${committee.id}`, { at: Date.now() });
		console.log(`${data}\ne-Gov から ${read}件を読みました。次は、同じ --data に --out を付けて、SQL を作ってください`);
		return;
	}

	if (!existsSync(stamp)) throw new ToolError('e-Gov のデータがそろっていません。先に --fetch で取ってください');
	const { at } = JSON.parse(readFileSync(stamp, 'utf8')) as { at: number };
	if (asOf === undefined && Date.now() - at > FRESH_DAYS * DAY) throw new ToolError(`取ってから${FRESH_DAYS}日を過ぎています。「現行」の版が変わっているかもしれないので、--fetch で取り直してください`);
	const out = outsidePath(root, values.out as string);
	const made = addCommitteeSql(committee.id, (name) => JSON.parse(readFileSync(pathOf(name), 'utf8')), { asOf });
	const file = (name: string) => join(out, `${made.rehearsal ? 'yoko-' : ''}${name}`);
	writePrivate([
		{ path: file('tasu.sql'), body: made.sql },
		{ path: file('mae.sql'), body: made.checks.before },
		{ path: file('kakusu.sql'), body: made.hide },
		{ path: file('dasu.sql'), body: made.show },
		{ path: file('kurabe.sql'), body: made.checks.compare },
		{ path: file('ato.sql'), body: made.checks.after },
		{ path: file('ato.kitai.json'), body: `${JSON.stringify(made.checks.expected, null, 2)}\n` }
	]);
	if (made.rehearsal) console.log(`【予行】${asOf} になったことにしました。本番とステージングには流さないでください`);
	console.log(`${file('tasu.sql')}\n委員会${committee.id}「${committee.name}」`);
	for (const c of made.current) console.log(`${c.title}：いまの版は ${c.date} 施行（${c.revisionId}）`);
	console.log('まだ何も流していません。docs/launch.md の E の順に、mae.sql と kurabe.sql から流してください。日をあけて流すときは、--fetch から作り直してください');
});
