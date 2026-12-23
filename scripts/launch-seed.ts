// 対象3法の SQL をファイルに書く（Issue #203。設計書 docs/spec/203.md の7、手順は docs/launch.md）。DB にはつながない
//   pnpm launch:seed -- --out <リポジトリの外のフォルダ>   … seed.sql を書く
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { outsidePath, runTool, toolArgs, ToolError, writePrivate } from '../src/lib/deploy/out';
import { launchSeedSql } from '../src/lib/deploy/seed';

const root = join(import.meta.dirname, '..');
runTool('使い方：pnpm launch:seed -- --out <リポジトリの外のフォルダ>', () => {
	const { values } = parseArgs({ args: toolArgs(), options: { out: { type: 'string' } } });
	if (!values.out) throw new ToolError('--out がありません');
	const path = join(outsidePath(root, values.out), 'seed.sql');
	writePrivate([{ path, body: launchSeedSql((name) => JSON.parse(readFileSync(join(root, 'tests/fixtures/egov', `${name}.json`), 'utf8'))) }]);
	console.log(`${path}\nまだ何も流していません。空の D1 にだけ、docs/launch.md の順に流してください`);
});
