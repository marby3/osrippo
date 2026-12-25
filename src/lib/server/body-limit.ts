// 送られた本文の大きさの上限（Issue #329。設計書 docs/spec/329.md の6〜8）。本文は読まず、content-length だけを見る
import { error } from '@sveltejs/kit';
import { ja } from '../copy/ja';

const MIB = 1024 * 1024;
/** 法案のフォームだけは、条文1万字 × 50か所で約4.6MB（4バイト文字ばかりなら約6.1MB）になる */
const LARGE_ROUTES = new Set(['/houan/kaku', '/houan/[id]/kaku']);
const limitOf = (routeId: string | null) => (routeId !== null && LARGE_ROUTES.has(routeId) ? 8 * MIB : MIB);

/**
 * 大きすぎるか、大きさの分からない本文を断る。通れば null。
 * use:enhance の送信には、アクションの失敗と同じ形で返す。エラーの画面に替わると、書いた文が消えるため。文は全体の枠が出す
 */
export function refuseBody(request: Request, routeId: string | null): Response | null {
	const length = request.headers.get('content-length');
	if (length === null && request.body === null) return null;
	const known = length !== null && /^\d+$/.test(length);
	if (known && Number(length) <= limitOf(routeId)) return null;
	const status = known ? 413 : 411;
	const message = known ? ja.guard.tooLarge : ja.guard.lengthRequired;
	if (request.headers.get('x-sveltekit-action') !== 'true') error(status, message);
	// data は、SvelteKit がアクションの失敗を読むときの形（devalue）。{ refused: message } と同じ
	return Response.json({ type: 'failure', status, data: JSON.stringify([{ refused: 1 }, message]) }, { status });
}
