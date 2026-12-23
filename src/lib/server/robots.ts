// 検索に載せない（Issue #156・#203）。wrangler.jsonc の vars の NOINDEX で決める：ステージングは "1"（いつも）、本番は一般公開の日時（その時刻まで）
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

/** NOINDEX の読み方：載せない期限の時刻。いつも載せないなら Infinity、いつも載せるなら -Infinity、形が違えば null */
export function noindexUntil(value: string | undefined): number | null {
	if (value === undefined || value === '0') return -Infinity;
	if (value === '1') return Infinity;
	const until = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
	return Number.isNaN(until) ? null : until;
}

/** NOINDEX で決めたあいだだけ、応答に X-Robots-Tag を付ける */
export function withNoindex(response: Response, noindex: string | undefined, now: number): Response {
	// 形の違う値は、載せない側に倒す
	return now < (noindexUntil(noindex) ?? Infinity) ? withHeaders(response, { 'x-robots-tag': VALUE }) : response;
}
