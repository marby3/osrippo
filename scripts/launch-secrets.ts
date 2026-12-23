// 本番の秘密の値のファイルのひな形を作る・確かめる（Issue #203。設計書 docs/spec/203.md の4、手順は docs/launch.md）。どこにもつながない。値は画面に出さない
//   pnpm launch:secrets -- --out <リポジトリの外のファイル.json>   … ひな形を作る。空の6つは、運営者が自分で書く
//   pnpm launch:secrets -- --check <そのファイル>                  … 直すところを、名前だけで知らせる
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';
import { checkSecrets, secretsTemplate } from '../src/lib/deploy/secrets';

const root = join(import.meta.dirname, '..');
await runTool('使い方：pnpm launch:secrets -- <--out|--check> <リポジトリの外のファイル.json>', () => {
	const { values } = parseArgs({ args: toolArgs(), options: { out: { type: 'string' }, check: { type: 'string' } } });
	if (!values.out === !values.check) throw new ToolError('--out か --check の、どちらか1つを付けてください');
	if (values.out) {
		const path = outsidePath(root, values.out);
		writePrivate([{ path, body: secretsTemplate() }]);
		console.log(`${path}\n空の値を埋めてから、--check で確かめてください。中身はチャットに貼らないでください`);
		return;
	}
	const path = outsidePath(root, values.check!);
	const found = checkSecrets(readFileSync(path, 'utf8'));
	// Windows では、この形の権限がない
	if (process.platform !== 'win32' && statSync(path).mode & 0o077) found.push('ほかの利用者が読めるファイルです。chmod 600 を付けてください');
	console.log(found.length ? found.join('\n') : '空の名前：なし');
	if (found.length) process.exitCode = 1;
});
