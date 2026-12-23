// /kanri で断った理由の出る所（Issue #231）。扱えない法案は一覧に出ないので、理由は上に出す。操作の流れは e2e/houan-tsuho.spec.ts
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import Page from './+page.svelte';

const MESSAGE = '断った理由';
const row = { id: 7, title: '法案', summary: null, status: 'visible', proposed: false, total: 1, counted: 1, attack: 1, spam: 0, other: 0, none: 0, afterRestore: 0, notes: [], later: [], copies: [] };
const empty = { rows: [], reviews: [], solutions: [], posts: [], amendments: [], commentaries: [], toben: [], merge: null, focus: null, suspensions: null };
const alerts = (bills: object[] | null) => {
	// 画面に要るデータだけを渡す
	const props = { data: { ...empty, bills }, form: { message: MESSAGE, billId: 7 }, params: {} } as never;
	return render(Page, { props }).body.split(MESSAGE).length - 1;
};

test.each([
	['一覧にある', [row]],
	['一覧にない（自分の法案、関わった法案）', [{ ...row, id: 8 }]],
	['一覧が空', []]
])('法案の操作を断った理由は、1回だけ出る：%s', (_, bills) => {
	expect(alerts(bills)).toBe(1);
});
