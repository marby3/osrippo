// リンクを共有したときに出る題名と説明（Issue #389）。説明と画像は src/routes/+layout.svelte、題名は src/hooks.server.ts で入れる
import { ja } from './copy/ja.ts';

/**
 * 説明の文。課題や法案では、利用者が書いたものを使わない（非表示にした投稿が、共有した先に残らないように）。
 * 法律名は、法律のページ（取り込んだ法律名だけが入る）でだけ使う
 */
export function shareDescription(routeId: string | null, data: Record<string, unknown>): string {
	if (routeId?.startsWith('/if/')) return ja.share.ifLaw;
	if (routeId && /^\/houan\/\[id\]\/(.+\/)?(zenbun|henkou)$/.test(routeId)) return ja.share.billText;
	const title = routeId?.startsWith('/hourei/[lawId]') ? (data.law as { title?: string } | undefined)?.title : undefined;
	return title ? ja.share.law(title) : ja.share.description;
}

/** ページの <title> と同じ文を、共有用の題名にも入れる。題名は各ページが付けるので、描いた HTML から写す（文字は、もうエスケープされている） */
export const withShareTitle = (html: string): string =>
	html.replace(/<title>([^<]*)<\/title>/, (tag, title: string) => `${tag}<meta property="og:title" content="${title.replaceAll('"', '&quot;')}" />`);
