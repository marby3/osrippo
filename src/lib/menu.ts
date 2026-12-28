// 全体のメニューのタブと、ページがどのタブに属するか（Issue #85）

import { ja } from './copy/ja.ts';
import { safeNext } from './domain/auth.ts';

export type Tab = 'home' | 'kadai' | 'houan' | 'saiketsu' | 'hourei' | 'toukei';

export const TABS: { key: Tab; href: string }[] = [
	{ key: 'home', href: '/' },
	{ key: 'kadai', href: '/kadai' },
	{ key: 'houan', href: '/houan' },
	{ key: 'saiketsu', href: '/saiketsu' },
	{ key: 'hourei', href: '/hourei' },
	// PC のヘッダーにだけ出す。スマホの下のタブは5つのまま（Issue #154、設計書 docs/spec/154.md の J）
	{ key: 'toukei', href: '/toukei' }
];

/** スマホの下のタブに出さないタブ */
export const PC_ONLY_TABS: readonly Tab[] = ['toukei'];

/** 組に分けて並べるリンク（フッターとメニューの画面） */
export type MenuLink = { href: string; name: string; external?: boolean };

/** 「きまり」の組 */
export const RULE_LINKS: MenuLink[] = ja.agreement.docs.map((d) => ({ href: d.href, name: d.name }));

/** 「このサイト」の組 */
export const SITE_LINKS: MenuLink[] = [
	// 問い合わせの窓口（Issue #231 基準4）
	{ href: '/toiawase', name: ja.contact.footerLink },
	// 更新履歴とこれからの予定（Issue #313）
	{ href: '/koushin', name: ja.koushin.heading },
	// プログラムの公開先（Issue #232 基準2。AGPL-3.0 の13条）
	{ href: ja.program.url, name: ja.program.footerLink, external: true }
];

/** 「ほかの画面」の組。PC のフッターだけに出す（スマホはメニューの画面から行く。Issue #365） */
export const OTHER_LINKS: MenuLink[] = [
	{ href: '/iinkai', name: ja.chair.link },
	{ href: '/asobikata', name: ja.footer.asobikata },
	{ href: '/houan/kakikata', name: ja.bill.howto.heading },
	{ href: '/unei', name: ja.unei.heading }
];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** ページが属するタブ。IF世界の法令は「法律」、会期のリプレイは「データ」。検索・通知・わたしの記録などはどれにも属さない */
export function tabOf(pathname: string): Tab | null {
	if (pathname === '/') return 'home';
	if (under(pathname, '/if/hourei')) return 'hourei';
	// 会期のリプレイは「データ」の下（PcReplay のパンくず。Issue #170）
	if (under(pathname, '/kaiki')) return 'toukei';
	return TABS.find((t) => t.key !== 'home' && under(pathname, t.href))?.key ?? null;
}

/** ログインの画面へ。いまのページに戻る（Issue #348）。ログイン・登録・メニューの画面では、もとの行き先を引き継ぐ。ないページには戻さない */
export function loginHref({ pathname, search, searchParams, origin }: Pick<URL, 'pathname' | 'search' | 'origin'> & { searchParams: Pick<URLSearchParams, 'get'> }, error = false): string {
	const next = error ? '/' : ['/login', '/touroku', '/menu'].includes(pathname) ? safeNext(searchParams.get('next'), origin) : pathname + search;
	return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}

/** 書く画面（パスの最後が kaku）。スマホでは下のタブもフッターも出さない（Issue #365） */
export const isWriting = (routeId: string | null) => routeId !== null && routeId.endsWith('/kaku');

/**
 * スマホで下のタブを隠すページ（Tokens「スマホで入力・投票中は下のメニューを隠す」、Issue #118）。
 * 書く画面と投票の画面
 */
export function hidesTabsOnSp(routeId: string | null): boolean {
	if (routeId === null) return false;
	return isWriting(routeId) || routeId === '/saiketsu/[id]';
}
