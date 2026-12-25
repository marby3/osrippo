// 本番の設定が出してよい形かを見て、だめなら終了コード1で止まる（Issue #203。設計書 docs/spec/203.md の4）。
// wrangler.jsonc の env.production の build.command が呼ぶので、wrangler deploy --env production の前に必ず走る
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { productionProblems, readConfig } from '../src/lib/deploy/production';

const config = readConfig(readFileSync('wrangler.jsonc', 'utf8'));
const problems = productionProblems(config, Date.now());
// アイコンはリポジトリに入れていないので、これから出すビルドに入っているかを見る。ビルドのあとに置いても入らない（docs/spec/253.md）
const BUILT = '.svelte-kit/cloudflare';
const hasYahooIcon = () => existsSync(BUILT) && readdirSync(BUILT, { recursive: true, encoding: 'utf8' }).some((f) => /yahoo[^/\\]*\.svg$/.test(f) || (f.endsWith('.js') && /FF0033/i.test(readFileSync(join(BUILT, f), 'utf8'))));
if ((config as { env?: { production?: { vars?: Record<string, string> } } }).env?.production?.vars?.YAHOO_LOGIN === '1' && !hasYahooIcon())
	problems.push('Yahoo! JAPAN のアイコン（src/lib/assets/yahoo.svg）がビルドに入っていません。置いてから、ビルドし直してください');
if (problems.length) {
	console.error(`本番には出せません。wrangler.jsonc の env.production を直してください\n${problems.map((p) => `- ${p}`).join('\n')}`);
	process.exit(1);
}
console.log('本番の設定：問題なし');
