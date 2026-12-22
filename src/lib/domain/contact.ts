// 問い合わせの窓口の決まり（Issue #231 基準4。設計書 docs/spec/231-b.md の A〜E）。DB にも画面にも触れない
import { checkText, type IssueError } from './issues';

/** 種類。URL の ?shurui= とフォームの値：問い合わせ、削除依頼、運営の対応への異議、退会と個人データ */
export const CONTACT_KINDS = ['toiawase', 'sakujo', 'igi', 'taikai'] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const CONTACT_MAX = { email: 254, target: 500, body: 2000 } as const;

/** 24時間に受け付ける数。削除依頼は、全体の数に入れず、全体の上限でも断らない（決めたことD） */
export const CONTACT_LIMITS = { perIp: 5, total: 200 } as const;
export const countsInTotal = (kind: ContactKind) => kind !== 'sakujo';

export type ContactField = 'kind' | 'email' | 'target' | 'body';
export type ContactErrors = Partial<Record<ContactField, IssueError | 'format'>>;
export type ContactInput = { kind: ContactKind; email: string; target: string | null; body: string };

/** 4つのほかは、選んでいないものとして扱う */
export const parseContactKind = (raw: string | null | undefined): ContactKind | null => CONTACT_KINDS.find((k) => k === raw) ?? null;

/** 1つのアドレスだけ。返信先のヘッダーに入れるので、半角の英数字と、アドレスに使う記号のほかは断る */
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export function validateContact(raw: Record<ContactField, string | null>): { ok: true; value: ContactInput } | { ok: false; errors: ContactErrors } {
	const errors: ContactErrors = {};
	const kind = parseContactKind(raw.kind);
	if (!kind) errors.kind = 'required';
	const [email, emailError] = checkText(raw.email, CONTACT_MAX.email, false);
	if (emailError) errors.email = emailError;
	else if (!EMAIL.test(email)) errors.email = 'format';
	const [target, targetError] = checkText(raw.target, CONTACT_MAX.target, false);
	// 対象のページが要るのは削除依頼だけ
	if (targetError && (targetError !== 'required' || kind === 'sakujo')) errors.target = targetError;
	const [body, bodyError] = checkText(raw.body, CONTACT_MAX.body, true);
	if (bodyError) errors.body = bodyError;
	if (!kind || Object.keys(errors).length) return { ok: false, errors };
	return { ok: true, value: { kind, email, target: target || null, body } };
}
