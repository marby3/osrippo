// 運営が用意した課題を入れる SQL をファイルに書く（Issue #399、手順は docs/launch.md）。DB にはつながない
//   pnpm launch:issues -- --out <フォルダ>
// 流す前に見る SELECT（-mae.sql）、流す SQL（-nagasu.sql）、流したあとに見る SELECT（-ato.sql）を書く
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { officeIssuesSql } from '../src/lib/deploy/office-issues';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';

const root = join(import.meta.dirname, '..');
await runTool('使い方：pnpm launch:issues -- --out <リポジトリの外のフォルダ>', () => {
	const { values } = parseArgs({ args: toolArgs(), options: { out: { type: 'string' } } });
	if (!values.out) throw new ToolError('--out がありません');
	const out = outsidePath(root, values.out);
	const made = officeIssuesSql({ now: Date.now() });
	const selects = (list: { what: string; sql: string }[]) => list.map((c) => `-- ${c.what}\n${c.sql};`).join('\n\n');
	const files = [
		{ part: 'mae', body: selects(made.before) },
		{ part: 'nagasu', body: `${made.header}\n\n${made.statements.map((s) => `${s};`).join('\n')}` },
		{ part: 'ato', body: selects(made.after) }
	].map(({ part, body }) => ({ path: join(out, `issues-${part}.sql`), body: `${body}\n` }));
	writePrivate(files);
	console.log([...files.map((f) => f.path), 'まだ何も流していません。docs/launch.md の順に進めてください'].join('\n'));
});
