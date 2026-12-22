// 非表示の法案の中身を見られる人（設計書 docs/spec/231.md の F）
import { fail, redirect } from '@sveltejs/kit';
import { ja } from '../copy/ja';
import { isHidden } from '../domain/reports';
import type { Bill } from './bills';
import type { Db } from './law';
import { roleOf } from './reports';
import { involvedInBill } from './results';

type BillLike = Pick<NonNullable<Bill>, 'id' | 'userId' | 'moderationStatus'>;

/** 非表示の法案への書き込みを断る（書く文の条件にも入れてある）。締め出しなどの確かめのあとで呼ぶ */
export const hiddenBillRefusal = (bill: Pick<BillLike, 'moderationStatus'>) => (isHidden(bill.moderationStatus) ? fail(403, { message: ja.bill.hidden.op }) : null);

/** 表示中ならだれでも。非表示なら、提出者本人と、その法案に関わっていない運営・運営協力者だけ（委員長と理事、共同提出者には見せない） */
export async function canViewBill(db: Db, bill: BillLike, userId: string | null): Promise<boolean> {
	if (!isHidden(bill.moderationStatus)) return true;
	if (userId === null) return false;
	if (bill.userId === userId) return true;
	const role = await roleOf(db, userId);
	return role !== null && !(await involvedInBill(db, bill.id, userId, role));
}

/** 法案の中身を出す画面の入口で呼ぶ。見られない人は、理由だけを出すページへ送る（レイアウトと子の load は並んで走るので、それぞれで呼ぶ） */
export async function requireViewableBill(db: Db, bill: BillLike, userId: string | null) {
	if (!(await canViewBill(db, bill, userId))) redirect(303, `/houan/${bill.id}/hihyoji`);
}
