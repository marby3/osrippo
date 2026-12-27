// 訪問者の数を見る（Cloudflare Web Analytics。Issue #385。設計書 docs/spec/385.md の2・3）。
// 計測のスクリプトは Cookie を使わない。読む先は CSP の script-src にも書く（csp.ts）
export const WEB_ANALYTICS_ORIGIN = 'https://static.cloudflareinsights.com';

/** トークンに使える字。ほかの字があれば、タグを出さない（属性の中にそのまま書くため） */
const TOKEN = /^[\w-]+$/;

/** 計測のスクリプトのタグ。トークンがないときは空 */
export const beaconTag = (token: string | undefined) =>
	token !== undefined && TOKEN.test(token) ? `<script defer src="${WEB_ANALYTICS_ORIGIN}/beacon.min.js" data-cf-beacon='{"token": "${token}"}'></script>` : '';

/** ページの HTML の `</head>` の直前に、計測のスクリプトを1つ足す */
export const withBeacon = (html: string, token: string | undefined) => html.replace('</head>', () => `${beaconTag(token)}</head>`);
