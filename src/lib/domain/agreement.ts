// お約束・利用規約・プライバシーポリシーと、票と立場の記録への同意（Issue #200・#291。設計書 docs/spec/291.md）。
// 文は copy/ja.ts の yakusoku、copy/kiyaku.ts、copy/privacy.ts

/** いまの版（beta-7：訪問者の数の計測（Cloudflare Web Analytics）を足した。2026-12-27、Issue #385）。3つの文書で1つ。どれかの文を変えたら上げる（上げると、同意のない人として、もう一度同意してもらう） */
export const AGREEMENT_VERSION = 'beta-7';

/** 送られた版が、いまの版そのものか（前後の空白や大文字小文字の違いも断る） */
export const isCurrentAgreement = (version: unknown): boolean => version === AGREEMENT_VERSION;

/** 2つのチェックを読む。値がいまの版そのもののときだけ、入れたとみなす */
export const readAgreement = (form: FormData) => ({ agreed: isCurrentAgreement(form.get('agree')), records: isCurrentAgreement(form.get('records')) });
