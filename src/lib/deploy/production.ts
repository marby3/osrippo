// 本番の設定（wrangler.jsonc の env.production）が、出してよい形かを見る（設計書 docs/spec/203.md の4）。
// env.production の build.command から呼ばれるので、手で wrangler deploy を流しても、仮の値のままなら止まる
import ts from 'typescript';
import { LAUNCH_START } from '../domain/launch';
import { noindexUntil } from '../server/robots';
import { SECRET_NAMES } from './secrets';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 本物のサイトキーは 0x4 で始まる。1x・2x・3x は、いつも通る・いつも断るテスト用 */
const SITE_KEY = /^0x4[A-Za-z0-9_-]{15,}$/;
const DOMAIN = 'os-rippo.jp';
/** 会期の終わりの処理。日本時間の 0時1分（docs/spec/71.md） */
const CRON = '1 15 * * *';

/** 本物の D1 の ID の形か（仮の値の 0 だけの ID は違う） */
export const isRealDatabaseId = (id: string): boolean => UUID.test(id) && !/^[0-]+$/.test(id);

export function readConfig(text: string): unknown {
	const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', text);
	if (error) throw new Error('wrangler.jsonc を読めません');
	return config;
}

type Env = {
	d1_databases?: { database_id?: string }[];
	routes?: { pattern?: string; custom_domain?: boolean }[];
	workers_dev?: boolean;
	preview_urls?: boolean;
	secrets?: { required?: string[] };
	vars?: Record<string, string>;
	triggers?: { crons?: string[] };
	observability?: { enabled?: boolean; logs?: { invocation_logs?: boolean } };
};

/** 一般公開の前は、公開の時刻ちょうどだけ（打ち間違いで、早く載ることも、公開のあとも載らないこともないように）。公開のあとは、いま載る値なら何でもよい */
function badNoindex(value: string | undefined, now: number): boolean {
	const until = noindexUntil(value);
	return until === null || (now < LAUNCH_START ? until !== LAUNCH_START : until > now);
}

/** 出してはいけない理由（なければ空） */
export function productionProblems(config: unknown, now: number): string[] {
	const env = (config as { env?: Record<string, Env> }).env ?? {};
	const p = env.production;
	if (!p) return ['env.production がありません'];
	const staging = env.staging;
	const vars = p.vars ?? {};
	const id = p.d1_databases?.[0]?.database_id ?? '';
	const key = vars.TURNSTILE_SITE_KEY ?? '';
	const missing = SECRET_NAMES.filter((n) => !p.secrets?.required?.includes(n));
	const problems: [boolean, string][] = [
		[!isRealDatabaseId(id) || id === staging?.d1_databases?.[0]?.database_id, 'D1 の ID（database_id）が、仮の値か、ステージングのものです'],
		[!SITE_KEY.test(key) || key === staging?.vars?.TURNSTILE_SITE_KEY, 'Turnstile のサイトキー（TURNSTILE_SITE_KEY）が、仮の値か、テスト用か、ステージングのものです'],
		[p.workers_dev !== false, 'workers_dev を false にしてください'],
		[p.preview_urls !== false, 'preview_urls を false にしてください'],
		[!(p.routes?.length === 1 && p.routes[0].pattern === DOMAIN && p.routes[0].custom_domain === true), `ドメイン（routes）は ${DOMAIN} だけにしてください`],
		[!['0', '1'].includes(vars.LINE_LOGIN), 'LINE_LOGIN を "1"（出す）か "0"（隠す）にしてください'],
		[!['0', '1'].includes(vars.YAHOO_LOGIN), 'YAHOO_LOGIN を "1"（出す）か "0"（隠す）にしてください'],
		[!['0', '1'].includes(vars.GITHUB_LOGIN), 'GITHUB_LOGIN を "1"（出す）か "0"（隠す）にしてください'],
		[badNoindex(vars.NOINDEX, now), 'NOINDEX は、一般公開の前は公開の時刻ちょうど（"2027-01-01T00:00:00+09:00"）、公開のあとは消すか、過ぎた日時にしてください'],
		[!(p.triggers?.crons?.length === 1 && p.triggers.crons[0] === CRON), `会期の終わりの処理の時刻（triggers.crons）は "${CRON}" だけにしてください`],
		[!(p.observability?.enabled === true && p.observability.logs?.invocation_logs === false), '記録（observability）は、有効にして、invocation_logs を false にしてください（開いた URL を残さないため）'],
		[vars.TEST_LOGIN !== undefined, 'TEST_LOGIN は本番に置けません'],
		[missing.length > 0, `秘密の値の一覧（secrets.required）に足りません：${missing.join('、')}`]
	];
	return problems.filter(([bad]) => bad).map(([, message]) => message);
}
