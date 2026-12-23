// Worker の入口の fetch（Issue #156、Issue #231 基準5）。SvelteKit は末尾のスラッシュの 308 や、hooks の中で投げたときのエラーのページを
// hooks.handle の外で返すので、全部の応答に付けるヘッダーと、NOINDEX の X-Robots-Tag はここで付ける。Vite を通らず wrangler が束ねるので、#lib に頼らない
import { withHeaders, withNoindex } from '../lib/server/robots';
import { SECURITY_HEADERS } from '../lib/server/security-headers';

type Fetch = (request: Request, env: Cloudflare.Env, ctx: ExecutionContext) => Promise<Response>;

export function withResponseHeaders(fetch: Fetch): Fetch {
	return async (request, env, ctx) => withNoindex(withHeaders(await fetch(request, env, ctx), SECURITY_HEADERS), env.NOINDEX, Date.now());
}
