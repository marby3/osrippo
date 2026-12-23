// 最初の運営を作る SQL をファイルに書く（Issue #203。設計書 docs/spec/203.md の13、手順は docs/launch.md）。DB にはつながない
//   pnpm launch:operator -- --step code --out <フォルダ>                          … 事務局の行と、招待コードを1つ
//   pnpm launch:operator -- --step role --name <登録した人の表示名> --out <フォルダ> … そのコードで登録した人を運営にする
// 流す前に見る SELECT（-mae.sql。role だけ）、流す SQL（-nagasu.sql）、流したあとに見る SELECT（-ato.sql）を書く
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { codeSql, roleSql } from '../src/lib/deploy/operator';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';
import { generateInviteCode } from '../src/lib/domain/invites';

const root = join(import.meta.dirname, '..');
await runTool('使い方：pnpm launch:operator -- --step code --out <リポジトリの外のフォルダ>\n　　　　pnpm launch:operator -- --step role --name <表示名> --out <リポジトリの外のフォルダ>', () => {
	const { values } = parseArgs({ args: toolArgs(), options: { step: { type: 'string' }, name: { type: 'string' }, out: { type: 'string' } } });
	const { step, name } = values;
	if (!values.out) throw new ToolError('--out がありません');
	if (step !== 'code' && step !== 'role') throw new ToolError('--step は code か role です');
	if ((step === 'role') !== (name !== undefined)) throw new ToolError('--name は、role のときだけ付けます');
	const out = outsidePath(root, values.out);
	let made;
	try {
		made = step === 'code' ? codeSql({ code: generateInviteCode(), now: Date.now() }) : roleSql({ name: name! });
	} catch (e) {
		throw new ToolError((e as Error).message);
	}
	const selects = (list: { what: string; sql: string }[]) => list.map((c) => `-- ${c.what}\n${c.sql};`).join('\n\n');
	const files = [
		{ part: 'mae', body: selects(made.before) },
		{ part: 'nagasu', body: made.statements.map((s) => `${s};`).join('\n') },
		{ part: 'ato', body: selects(made.after) }
	]
		.filter((f) => f.body)
		.map(({ part, body }) => ({ path: join(out, `operator-${step}-${part}.sql`), body: `${part === 'nagasu' ? `${made.header}\n\n` : ''}${body}\n` }));
	writePrivate(files);
	console.log([...files.map((f) => f.path), 'まだ何も流していません。docs/launch.md の順に進めてください', ...(step === 'code' ? ['招待コードは、nagasu のファイルの先頭に書いてあります'] : [])].join('\n'));
});
