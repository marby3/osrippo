// 現実の改正の同期の入口（設計書 docs/spec/74.md 決めたこと5）。自宅サーバーで毎日動かす。1つでも失敗すれば終了コード1で終わる。
//   pnpm sync:laws [--persist-to <フォルダ>]                                … 手元の D1
//   pnpm sync:laws --env <staging|production> --remote [--confirm <言葉>]   … 本物の D1（src/lib/deploy/target.ts。設計書 docs/spec/203.md の7）
// Worker のサーバーと同時に手元の D1 を開かない（Issue #17）
import { fetchEgovJson } from '../src/lib/egov/client';
import { guideWarnings } from '../src/lib/server/law-guide';
import { syncAll } from '../src/lib/server/law-sync';
import { main } from './task';

await main('sync:laws', async (db) => {
	const { failed, skipped } = await syncAll(db, fetchEgovJson);
	for (const s of skipped) console.warn(`${s.lawId}：固定の版より前に遅れて来た版は履歴に入っていません：${s.revisionId}`);
	// 現実の改正で、あらましと疑問の文が合わなくなっていれば知らせる（Issue #256）。同期は失敗にしない
	for (const w of await guideWarnings(db)) console.warn(w);
	console.log(failed.length ? `同期に失敗した法令：${failed.join(', ')}` : '同期が終わりました');
	return !failed.length;
});
