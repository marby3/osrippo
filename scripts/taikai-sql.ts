// 退会と、票の履歴の削除の SQL をファイルに書き出す（Issue #231 基準6。手順は docs/taikai.md）。DB にはつながない。流すのは運営者が手で行う
//   pnpm taikai:sql -- --step 1 --user <内部の番号> --honnin login --out <フォルダ>
//   pnpm taikai:sql -- --step 2 --user <内部の番号> --honnin login --withdrawn <1回目を流した日時> --out <フォルダ>
//   pnpm taikai:sql -- --rireki --user <内部の番号> --honnin login --out <フォルダ>
//     … <フォルダ> に、流す前に見る SELECT（-mae.sql）、流す SQL（-nagasu.sql）、流したあとに見る SELECT（-ato.sql）を書く
// 書き出したものには内部の番号が入る。公開リポジトリに入れないよう、フォルダはリポジトリの外だけ
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { rirekiSql, taikaiSql, type TaikaiInput, type TaikaiSql } from '../src/lib/db/taikai';

const root = realpathSync(join(import.meta.dirname, '..'));
// pnpm の「--」が残っていても読めるように
const args = process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--'));
function usage(message: string): never {
	console.error(message);
	console.error('使い方：pnpm taikai:sql -- --step <1|2> --user <内部の番号> --honnin <login|records> [--withdrawn <1回目の日時>] --out <リポジトリの外のフォルダ>');
	console.error('　　　　pnpm taikai:sql -- --rireki --user <内部の番号> --honnin <login|records> --out <リポジトリの外のフォルダ>');
	process.exit(2);
}
/** タイムゾーン付きの日時だけ（日本時間のつもりで書いて、9時間ずれないように） */
function timeOf(raw: string, name: string): number {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(raw) || !Number.isFinite(Date.parse(raw))) usage(`--${name} は 2027-01-15T21:00:00+09:00 の形です`);
	return Date.parse(raw);
}
/** まだないフォルダは、ある親までさかのぼって、本当の場所を見る */
function realOf(path: string): string {
	return existsSync(path) ? realpathSync(path) : join(realOf(dirname(path)), relative(dirname(path), path));
}

try {
	const { values } = parseArgs({
		args,
		options: { step: { type: 'string' }, rireki: { type: 'boolean', default: false }, user: { type: 'string' }, honnin: { type: 'string' }, withdrawn: { type: 'string' }, at: { type: 'string' }, out: { type: 'string' } }
	});
	if (!values.out) usage('--out がありません');
	const out = realOf(resolve(values.out));
	const inside = relative(root, out);
	if (inside === '' || (!inside.startsWith('..') && resolve(root, inside) === out)) usage('--out は、このリポジトリの外のフォルダにしてください（内部の番号が入るため）');
	if (values.rireki === (values.step !== undefined)) usage('--step か --rireki の、どちらか1つを付けてください');
	if (values.step === '2' && values.withdrawn === undefined) usage('2回目には --withdrawn（1回目を流した日時）が要ります');
	const at = values.at === undefined ? Date.now() : timeOf(values.at, 'at');
	const who = { user: values.user ?? '', at, identity: values.honnin as TaikaiInput['identity'] };
	const made: TaikaiSql = values.rireki
		? rirekiSql(who)
		: taikaiSql({
				...who,
				step: (values.step === '1' ? 1 : values.step === '2' ? 2 : 0) as TaikaiInput['step'],
				withdrawnAt: values.withdrawn === undefined ? at : timeOf(values.withdrawn, 'withdrawn'),
				number: randomInt(100_000, 1_000_000),
				token: randomBytes(12).toString('hex'),
				row2: randomUUID()
			});
	const base = join(out, values.rireki ? 'rireki' : `taikai-${values.step}`);
	const files = {
		mae: made.before.map((c) => `-- ${c.what}\n${c.sql};`).join('\n\n'),
		nagasu: made.statements.map((s) => `${s};`).join('\n'),
		ato: made.after.map((c) => `-- 0件であること：${c.what}\n${c.sql};`).join('\n\n')
	};
	mkdirSync(out, { recursive: true, mode: 0o700 });
	for (const [name, body] of Object.entries(files)) {
		// 途中で止まったときに流し直すファイルなので、上書きしない
		writeFileSync(`${base}-${name}.sql`, `${made.header}\n\n${body}\n`, { flag: 'wx', mode: 0o600 });
		console.log(`${base}-${name}.sql`);
	}
	console.log('まだ何も流していません。docs/taikai.md の順に進めてください');
} catch (e) {
	usage((e as NodeJS.ErrnoException).code === 'EEXIST' ? '同じ名前のファイルがあります。途中なら作り直さずに、そのファイルを流してください。別の人なら、フォルダを分けてください' : (e as Error).message);
}
