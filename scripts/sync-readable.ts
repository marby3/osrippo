// 読める法律の取り込みの入口（設計書 docs/spec/162.md 決めたこと7）。自宅サーバーで動かす。一覧が読めないか、1つでも失敗すれば終了コード1で終わる。
//   pnpm sync:readable [--persist-to <フォルダ>]                                               … 手元の D1
//   pnpm sync:readable --env <staging|production> --remote [--limit <本数>] [--confirm <言葉>]  … 本物の D1（src/lib/deploy/target.ts。設計書 docs/spec/203.md の7）
// 途中で止めても、もう一度流せば続きから進む。Worker のサーバーと同時に手元の D1 を開かない（Issue #17）
import { fetchEgovJson } from '../src/lib/egov/client';
import { sleep, syncReadable } from '../src/lib/server/readable-sync';
import { main } from './task';

await main('sync:readable', async (db, { report }) => {
	const result = await syncReadable(db, fetchEgovJson, sleep, report);
	if (result.listError) {
		console.log(`一覧を読めなかったので、何も書きませんでした：${result.listError}`);
		return false;
	}
	console.log(`本文を読んだ法令 ${result.read.length} 件、消した法令 ${result.removed.length} 件`);
	if (result.empty.length) console.log(`本則の文がない法令：${result.empty.join(', ')}`);
	if (result.failed.length) console.log(`取り込みに失敗した法令：${result.failed.join(', ')}`);
	else if (!result.stopped) console.log('取り込みが終わりました');
	return !result.failed.length;
});
