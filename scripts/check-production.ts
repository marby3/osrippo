// 本番の設定が出してよい形かを見て、だめなら終了コード1で止まる（Issue #203。設計書 docs/spec/203.md の4）。
// wrangler.jsonc の env.production の build.command が呼ぶので、wrangler deploy --env production の前に必ず走る
import { readFileSync } from 'node:fs';
import { productionProblems, readConfig } from '../src/lib/deploy/production';

const problems = productionProblems(readConfig(readFileSync('wrangler.jsonc', 'utf8')), Date.now());
if (problems.length) {
	console.error(`本番には出せません。wrangler.jsonc の env.production を直してください\n${problems.map((p) => `- ${p}`).join('\n')}`);
	process.exit(1);
}
console.log('本番の設定：問題なし');
