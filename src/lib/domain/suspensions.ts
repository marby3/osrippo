// アカウントの停止の決まり（Issue #231 基準3。設計書 docs/spec/231-b.md の I〜R）。事例と長さは docs/teishi-kijun.md。DB にも画面にも触れない
import { checkText } from './issues';
import { DAY } from './limits';

/** 長さは4つだけ。無期限は作らない */
export const SUSPENSION_DAYS = [1, 7, 30, 90] as const;
export type SuspensionDays = (typeof SUSPENSION_DAYS)[number];

/** 事例と、長さの目安。「その他」は作らない（当てはまらないときは、先に基準を直す） */
export const SUSPENSION_CASES = {
	spam: 1,
	troll: 1,
	attack: 7,
	privacy: 7,
	repeat: 7,
	exposure: 30,
	multi: 30,
	impersonation: 30,
	threat: 90,
	fraud: 90,
	credential: 90
} as const satisfies Record<string, SuspensionDays>;
export type SuspensionCase = keyof typeof SUSPENSION_CASES;
export const SUSPENSION_CASE_KEYS = Object.keys(SUSPENSION_CASES) as SuspensionCase[];

/** 書いた人にたどるもとの投稿の種類 */
export const SUSPENSION_SOURCES = ['issue', 'solution', 'bill', 'post', 'amendment', 'commentary', 'toben_question', 'toben_answer'] as const;
export type SuspensionSource = (typeof SUSPENSION_SOURCES)[number];
export const parseSuspensionSource = (raw: string | null): SuspensionSource | null => SUSPENSION_SOURCES.find((k) => k === raw) ?? null;

export const SUSPENSION_NOTE_MAX = 200;
/** 前の停止が終わってから、繰り返しとみなすまでの長さ */
const REPEAT_WINDOW = 180 * DAY;

type Past = { until: number; liftedAt: number | null };

/** 前の停止が終わってから180日以内か。続いている停止と、解除した停止（まちがいだったこともある）は数えない */
export const isRepeat = (history: Past[], now: number) => history.some((h) => h.liftedAt === null && h.until <= now && now - h.until <= REPEAT_WINDOW);

/** 長さの目安：事例の長さ。繰り返しなら1つ上（90日が上限） */
export function suggestedDays(reason: SuspensionCase, history: Past[], now: number): SuspensionDays {
	const step = SUSPENSION_DAYS.indexOf(SUSPENSION_CASES[reason]) + (isRepeat(history, now) ? 1 : 0);
	return SUSPENSION_DAYS[Math.min(step, SUSPENSION_DAYS.length - 1)];
}

export type SuspensionInput = { reason: SuspensionCase; days: SuspensionDays; note: string; staffNote: string | null };

/** 目安と違う長さなら、運営用のメモに理由が要る（staffNote） */
export function validateSuspension(
	raw: Record<'reason' | 'days' | 'note' | 'staffNote', string | null>,
	history: Past[],
	now: number
): { ok: true; value: SuspensionInput } | { ok: false; error: 'invalid' | 'staffNote' } {
	const reason = SUSPENSION_CASE_KEYS.find((k) => k === raw.reason);
	const days = SUSPENSION_DAYS.find((d) => String(d) === raw.days);
	const [note, noteError] = checkText(raw.note, SUSPENSION_NOTE_MAX, true);
	const [staffNote, staffNoteError] = checkText(raw.staffNote, SUSPENSION_NOTE_MAX, true);
	if (!reason || !days || noteError || (staffNoteError && staffNoteError !== 'required')) return { ok: false, error: 'invalid' };
	if (!staffNote && days !== suggestedDays(reason, history, now)) return { ok: false, error: 'staffNote' };
	return { ok: true, value: { reason, days, note, staffNote: staffNote || null } };
}

/** 止まっていても通す法案の編集：要調整の法案を、提出者が直すことだけ（止めると期限切れで法案の進みが変わる。docs/spec/231-b.md の M） */
export const adjustableWhileSuspended = (edit: { adjusting: boolean; userId: string } | null, userId: string) => edit !== null && edit.adjusting && edit.userId === userId;
