// Worker の入口の fetch（Issue #156、Issue #231 基準5）。SvelteKit は末尾のスラッシュの 308 や、hooks の中で投げたときのエラーのページを
// hooks.handle の外で返すので、全部の応答に付けるヘッダーと、NOINDEX の X-Robots-Tag はここで付ける。Vite を通らず wrangler が束ねるので、#lib に頼らない
import { failureOf, guardConsole, logFailure } from '../lib/server/log';
import { withHeaders, withNoindex } from '../lib/server/robots';
import { SECURITY_HEADERS } from '../lib/server/security-headers';

// ライブラリが console に直に書く失敗からも、値を落とす
guardConsole(console);

const CSP = 'Content-Security-Policy';

type Fetch = (request: Request, env: Cloudflare.Env, ctx: ExecutionContext) => Promise<Response>;

export function withResponseHeaders(fetch: Fetch): Fetch {
	return async (request, env, ctx) => {
		let response: Response;
		try {
			response = await fetch(request, env, ctx);
		} catch (e) {
			// アプリが受け止めなかった失敗は、Cloudflare が文ごと記録する。種類だけの失敗に替えて投げる
			logFailure('Worker が失敗しました', e);
			throw new Error(failureOf(e));
		}
		// ページには SvelteKit が nonce 入りの CSP を付けている。上書きすると、ページのスクリプトが動かなくなる
		const own = response.headers.get(CSP);
		return withNoindex(withHeaders(response, own === null ? SECURITY_HEADERS : { ...SECURITY_HEADERS, [CSP]: own }), env.NOINDEX, Date.now());
	};
}
