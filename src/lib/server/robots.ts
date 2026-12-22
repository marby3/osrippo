// ステージングを検索に載せない（Issue #156）。wrangler.jsonc の env.staging の vars で NOINDEX を "1" にする。本番には置かない
const VALUE = 'noindex, nofollow';

/** 応答にヘッダーを付ける。ヘッダーを変えられない応答（Response.redirect など）は作り直す */
export function withHeaders(response: Response, headers: Record<string, string>): Response {
	const setAll = (target: Response) => {
		for (const [name, value] of Object.entries(headers)) target.headers.set(name, value);
		return target;
	};
	try {
		return setAll(response);
	} catch (e) {
		// 変えられないヘッダー（Response.redirect など）だけを作り直す。ほかの失敗はそのまま投げる
		if (!(e instanceof TypeError)) throw e;
		return setAll(new Response(response.body, response));
	}
}

/** NOINDEX が "1" のときだけ、応答に X-Robots-Tag を付ける */
export function withNoindex(response: Response, noindex: string | undefined): Response {
	return noindex === '1' ? withHeaders(response, { 'x-robots-tag': VALUE }) : response;
}
