// 退会と、票の履歴の削除の SQL をファイルに書き出す（Issue #231 基準6。手順は docs/taikai.md）。DB にはつながない。流すのは運営者が手で行う
//   pnpm taikai:sql -- --shirabe --user <内部の番号> --honnin login --out <フォルダ>
//     … 本人に伝えることを調べる SELECT だけを書く（taikai-shirabe-mae.sql）
//   pnpm taikai:sql -- --step 1 --user <内部の番号> --honnin login --withdrawn <退会の時刻> --out <フォルダ>
//   pnpm taikai:sql -- --step 2 --user <内部の番号> --honnin login --withdrawn <1回目と同じ時刻> --out <フォルダ>
//   pnpm taikai:sql -- --rireki --user <内部の番号> --honnin login --out <フォルダ>
//     … 流す前に見る SELECT（-mae.sql）、流す SQL（-nagasu.sql）、流したあとに見る SELECT（-ato.sql）を書く
// 退会の時刻は、1回目を流す時刻。流す直前に作り、流し直しでも2回目でも同じ値を渡す（1回目のファイルをなくしたときだけ --nagashinaoshi で作り直す）
// 書き出したものには内部の番号が入る。公開リポジトリに入れないよう、フォルダはリポジトリの外だけ
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { rirekiSql, shirabeSql, taikaiSql, type TaikaiInput, type TaikaiSql } from '../src/lib/db/taikai';
import { isOutside } from '../src/lib/db/taikai-out';

const root = realpathSync(join(import.meta.dirname, '..'));
// pnpm の「--」が残っていても読めるように
const args = process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--'));
function usage(message: string): never {
	console.error(message);
	console.error('使い方：pnpm taikai:sql -- --step <1|2> --user <内部の番号> --honnin <login|records> --withdrawn <退会の時刻> --out <リポジトリの外のフォルダ>');
	console.error('　　　　pnpm taikai:sql -- <--shirabe|--rireki> --user <内部の番号> --honnin <login|records> --out <リポジトリの外のフォルダ>');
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
		options: { step: { type: 'string' }, rireki: { type: 'boolean', default: false }, shirabe: { type: 'boolean', default: false }, nagashinaoshi: { type: 'boolean', default: false }, user: { type: 'string' }, honnin: { type: 'string' }, withdrawn: { type: 'string' }, 'made-at': { type: 'string' }, out: { type: 'string' } }
	});
	if (!values.out) usage('--out がありません');
	const out = realOf(resolve(values.out));
	if (!isOutside(root, out)) usage('--out は、このリポジトリの外のフォルダにしてください（内部の番号が入るため）');
	if ([values.rireki, values.shirabe, values.step !== undefined].filter(Boolean).length !== 1) usage('--step、--shirabe、--rireki の、どれか1つを付けてください');
	if (values.step !== undefined && values.withdrawn === undefined) usage('--withdrawn（退会の時刻）が要ります。1回目は流す時刻、2回目は1回目と同じ時刻です');
	const madeAt = values['made-at'] === undefined ? Date.now() : timeOf(values['made-at'], 'made-at');
	const who = { user: values.user ?? '', madeAt, identity: values.honnin as TaikaiInput['identity'] };
	const made: TaikaiSql = values.rireki
		? rirekiSql(who)
		: values.shirabe
			? shirabeSql(who)
			: taikaiSql({
				...who,
				step: (values.step === '1' ? 1 : values.step === '2' ? 2 : 0) as TaikaiInput['step'],
				withdrawnAt: timeOf(values.withdrawn ?? '', 'withdrawn'),
				retry: values.nagashinaoshi,
				number: randomInt(100_000, 1_000_000),
				token: randomBytes(12).toString('hex'),
				row2: randomUUID()
			});
	const base = join(out, values.rireki ? 'rireki' : values.shirabe ? 'taikai-shirabe' : `taikai-${values.step}`);
	const files = {
		mae: made.before.map((c) => `-- ${c.what}\n${c.sql};`).join('\n\n'),
		nagasu: made.statements.map((s) => `${s};`).join('\n'),
		ato: made.after.map((c) => `-- 0件であること：${c.what}\n${c.sql};`).join('\n\n')
	};
	mkdirSync(out, { recursive: true, mode: 0o700 });
	for (const [name, body] of Object.entries(files)) {
		if (!body) continue;
		// 途中で止まったときに流し直すファイルなので、上書きしない
		writeFileSync(`${base}-${name}.sql`, `${made.header}\n\n${body}\n`, { flag: 'wx', mode: 0o600 });
		console.log(`${base}-${name}.sql`);
	}
	console.log('まだ何も流していません。docs/taikai.md の順に進めてください');
} catch (e) {
	usage((e as NodeJS.ErrnoException).code === 'EEXIST' ? '同じ名前のファイルがあります。途中なら作り直さずに、そのファイルを流してください。別の人なら、フォルダを分けてください' : (e as Error).message);
}
