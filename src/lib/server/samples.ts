// サンプルへの入口を出すか（Issue #295）。サンプルは DB に入れないので、本物の数だけを見る。SAMPLE_HIDE_AT 件に届いたら出さない
import { and, inArray } from 'drizzle-orm';
import { bills, issues } from '../db/schema';
import { billShown } from './bill-visibility';
import { savedBill } from './bills';
import type { Db } from './law';

export const SAMPLE_HIDE_AT = 5;

/** 課題の一覧の入口。非表示の課題は数えない */
export async function issueSampleShown(db: Db): Promise<boolean> {
	const rows = await db.select({ id: issues.id }).from(issues).where(inArray(issues.status, ['visible', 'restored'])).limit(SAMPLE_HIDE_AT);
	return rows.length < SAMPLE_HIDE_AT;
}

/** 法案の一覧と採決のタブの入口。非表示の法案と、まだ保存していない下書きは数えない */
export async function billSampleShown(db: Db): Promise<boolean> {
	const rows = await db.select({ id: bills.id }).from(bills).where(and(savedBill, billShown)).limit(SAMPLE_HIDE_AT);
	return rows.length < SAMPLE_HIDE_AT;
}
