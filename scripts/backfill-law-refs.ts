// 条のリンク元（Issue #166）の一度きりの処理：law_refs を作る前に書いた課題・解決策・質疑・答弁・補足の本文から、触れている条を law_refs へ入れる。
// マイグレーションでは本文を読み解けない。何度流しても同じ行になる（すでにある行は足さない）。本番は空から始まるので、流さなくてよい。
//   pnpm backfill:law-refs [--persist-to <フォルダ>]                                … 手元の D1
//   pnpm backfill:law-refs --env <staging|production> --remote [--confirm <言葉>]   … 本物の D1（src/lib/deploy/target.ts）
// Worker のサーバーと同時に手元の D1 を開かない（Issue #17）
import { backfillLawRefs } from '../src/lib/server/law-refs';
import { main } from './task';

await main('backfill:law-refs', async (db) => {
	const read = await backfillLawRefs(db);
	console.log(`課題 ${read.issue} 件、解決策 ${read.solution} 件、質疑・答弁・補足 ${read.post} 件を読み、条への参照 ${read.added} 行を足しました`);
	return true;
});
