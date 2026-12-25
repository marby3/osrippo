// CSP の元の値（Issue #329。設計書 docs/spec/329.md の1〜4）。ページには vite.config.ts から SvelteKit に渡し、nonce を足してもらう。
// ページ以外の応答と静的なファイルには、同じ値を nonce なしで付ける（security-headers.ts と _headers）
const TURNSTILE = 'https://challenges.cloudflare.com';

// 並びは SvelteKit が書き出す順（ページとほかの応答で、同じ文字列になるように）
export const CSP_DIRECTIVES = {
	'frame-src': [TURNSTILE],
	'object-src': ['none'],
	'script-src': ['self', TURNSTILE],
	'base-uri': ['self'],
	// 枠への埋め込みを断る
	'frame-ancestors': ['none']
} satisfies Record<string, ('self' | 'none' | `https://${string}`)[]>;

/** ヘッダーの形。self と none には引用符が要る */
export const cspHeader = (directives: Record<string, string[]>) =>
	Object.entries(directives)
		.map(([name, values]) => [name, ...values.map((v) => (v === 'self' || v === 'none' ? `'${v}'` : v))].join(' '))
		.join('; ');
