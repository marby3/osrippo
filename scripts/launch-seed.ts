// 本番の D1 に最初に入れる法律の SQL をファイルに書く（Issue #203。設計書 docs/spec/203.md の7、手順は docs/launch.md）。DB にはつながない
//   pnpm launch:seed -- --out <リポジトリの外のフォルダ>                          … 対象3法だけの seed.sql
//   pnpm launch:seed -- --from <手元の D1 のフォルダ> --out <リポジトリの外のフォルダ> … 手元で取り込んだ法律を全部入れる zenbu.sql。フォルダは、取り込みの --persist-to と同じもの
// 流すのは、どちらか一方だけ。--from のあいだ、手元の D1 をほかで開かない（Issue #17）
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';
import { launchAllSql, launchSeedSql } from '../src/lib/deploy/seed';

const root = join(import.meta.dirname, '..');

/** wrangler（--local --persist-to）が作る SQLite のファイルから書く。読むだけ */
async function fromLocal(from: string, path: string) {
	const folder = join(from, 'v3/d1/miniflare-D1DatabaseObject');
	const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite') : [];
	if (files.length !== 1) throw new ToolError(`手元の D1 が見つかりません（${files.length}個）。--from は、取り込みの --persist-to と同じフォルダです`);
	const local = new DatabaseSync(join(folder, files[0]), { readOnly: true });
	try {
		const { sql, laws, readable, unread } = await launchAllSql(local);
		writePrivate([{ path, body: sql }]);
		console.log(`${path}\n遊べる法律 ${laws}本、読める法律 ${readable}本`);
		if (unread.length) console.log(`条をまだ読んでいない法律（毎週の同期が拾います）：${unread.join('、')}`);
		console.log('まだ何も流していません。空の D1 にだけ、seed.sql の代わりに流してください');
	} finally {
		local.close();
	}
}

await runTool('使い方：pnpm launch:seed -- [--from <手元の D1 のフォルダ>] --out <リポジトリの外のフォルダ>', async () => {
	const { values } = parseArgs({ args: toolArgs(), options: { out: { type: 'string' }, from: { type: 'string' } } });
	if (!values.out) throw new ToolError('--out がありません');
	const out = outsidePath(root, values.out);
	if (values.from !== undefined) return fromLocal(values.from, join(out, 'zenbu.sql'));
	const path = join(out, 'seed.sql');
	writePrivate([{ path, body: launchSeedSql((name) => JSON.parse(readFileSync(join(root, 'tests/fixtures/egov', `${name}.json`), 'utf8'))) }]);
	console.log(`${path}\nまだ何も流していません。空の D1 にだけ、docs/launch.md の順に流してください`);
});
