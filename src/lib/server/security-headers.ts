// 応答のヘッダー（Issue #231 基準5。設計書 docs/spec/231-b.md の S）。
// Worker を通らない静的なファイルには、リポジトリの直下の _headers が同じ値を付ける（同じことは src/worker/headers.test.ts が確かめる）
export const SECURITY_HEADERS: Record<string, string> = {
	// 枠への埋め込みを断る。スクリプトなどの制限は入れない
	'X-Frame-Options': 'DENY',
	'Content-Security-Policy': "frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	// no-referrer にすると、フォームの Origin が null になって送信が断られうる
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=31536000'
};
