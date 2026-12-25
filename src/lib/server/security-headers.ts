import { cspHeader, CSP_DIRECTIVES } from './csp';

// 応答のヘッダー（Issue #231 基準5、Issue #329。設計書 docs/spec/231-b.md の S と docs/spec/329.md）。
// Worker を通らない静的なファイルには、リポジトリの直下の _headers が同じ値を付ける（同じことは src/worker/headers.test.ts が確かめる）
export const SECURITY_HEADERS: Record<string, string> = {
	// 枠への埋め込みを断る（古いブラウザのため。新しいブラウザは CSP の frame-ancestors を見る）
	'X-Frame-Options': 'DENY',
	// ページには、SvelteKit が nonce を足した値を付ける（src/worker/fetch.ts はそれを残す）
	'Content-Security-Policy': cspHeader(CSP_DIRECTIVES),
	'X-Content-Type-Options': 'nosniff',
	// no-referrer にすると、フォームの Origin が null になって送信が断られうる
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
	// 使わない機能
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
	'Cross-Origin-Opener-Policy': 'same-origin'
};
