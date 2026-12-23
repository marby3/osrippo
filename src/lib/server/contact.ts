// 問い合わせの窓口（Issue #231 基準4。設計書 docs/spec/231-b.md の D〜G）。中身は DB に保存せず、運営の宛先へメールで送るだけ
import { lte, sql } from 'drizzle-orm';
import { ja } from '../copy/ja';
import { contactAttempts } from '../db/schema';
import { CONTACT_LIMITS, countsInTotal, type ContactInput, type ContactKind } from '../domain/contact';
import { CONTROL } from '../domain/issues';
import { DAY } from '../domain/limits';
import type { Db } from './law';

/** 差出人。wrangler.jsonc の send_email の allowed_sender_addresses と同じ */
export const CONTACT_FROM = 'noreply@os-rippo.jp';

export type Mail = { to: string; from: string; replyTo: string; subject: string; text: string };
/** 送る相手（Cloudflare の send_email か、テストのまね） */
export type Mailer = { send: (mail: Mail) => Promise<unknown> };

/**
 * 上限を確かめて、1件と数える。送れるなら true。確かめと記録は1つの文なので、同時に送っても超えない。
 * 24時間より古い行は、送信のたびに消す（回線のハッシュを長く持たない）
 */
export async function takeContactSlot(db: Db, ipHash: string, kind: ContactKind, now: number): Promise<boolean> {
	await db.delete(contactAttempts).where(lte(contactAttempts.createdAt, now - DAY));
	const inTotal = countsInTotal(kind) ? 1 : 0;
	const taken = await db
		.insert(contactAttempts)
		.select(
			sql`SELECT NULL, ${ipHash}, ${inTotal}, ${now}
				WHERE (SELECT count(*) FROM contact_attempts WHERE ip_hash = ${ipHash}) < ${CONTACT_LIMITS.perIp}
				AND (${inTotal} = 0 OR (SELECT count(*) FROM contact_attempts WHERE in_total = 1) < ${CONTACT_LIMITS.total})`
		)
		.returning({ id: contactAttempts.id });
	return taken.length > 0;
}

/**
 * 件名は、種類と、サーバーが知っていることだけで作る。退会の本人の確かめは、この「ログイン中」だけを見る（決めたことY）。
 * 本文は送り主が自由に書けるので、表示名を本文には入れない
 */
function mailOf(to: string, value: ContactInput, name: string | null): Mail {
	const c = ja.contact;
	const sender = name === null ? c.mail.guest : c.mail.member([...name].filter((ch) => !CONTROL.test(ch)).join(''));
	return {
		to,
		from: CONTACT_FROM,
		replyTo: value.email,
		subject: c.mail.subject(c.kinds[value.kind], sender),
		text: [c.mail.lead, '', `${c.email}：${value.email}`, `${c.target}：${value.target ?? c.mail.noTarget}`, '', `${c.body}：`, value.body].join('\n')
	};
}

/** 1通送る。what は、記録で見分けるための印。送れたら true。失敗のログには種類だけを書き、宛先、送り主、中身を書かない（失敗の文にはアドレスが入りうる） */
async function deliver(what: 'contact' | 'cron', mailer: Mailer, to: string | undefined, make: (to: string) => Mail): Promise<boolean> {
	if (!to) {
		console.error(`${what}: CONTACT_TO がありません`);
		return false;
	}
	try {
		await mailer.send(make(to));
		return true;
	} catch (e) {
		const code = String((e as { code?: unknown } | null)?.code ?? '');
		console.error(`${what}: 送れませんでした`, /^E_[A-Z_]+$/.test(code) ? code : 'unknown');
		return false;
	}
}

/** 問い合わせを運営へ送る。送れたら true */
export const sendContact = (mailer: Mailer, to: string | undefined, value: ContactInput, name: string | null): Promise<boolean> => deliver('contact', mailer, to, (address) => mailOf(address, value, name));

/** 会期の終わりの処理（Cron）が失敗したことを、運営へ知らせる（docs/spec/203.md の14）。書くのは、日付、会期、失敗の種類だけ */
export const sendCronFailure = (mailer: Mailer, to: string | undefined, at: number, sessionKey: string, failure: string): Promise<boolean> =>
	deliver('cron', mailer, to, (address) => ({ to: address, from: CONTACT_FROM, replyTo: CONTACT_FROM, subject: ja.contact.cron.subject, text: ja.contact.cron.text(at, sessionKey, failure) }));
