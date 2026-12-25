// Issue #329 基準4：送る本文の大きさの上限（設計書 docs/spec/329.md の6〜8）。境目と 411 は src/hooks.server.test.ts
import { expect, test } from '@playwright/test';
import { ja } from '../src/lib/copy/ja';
import { BILL_MAX } from '../src/lib/domain/bills';
import { billPath, billRequest, issueWithSolutions, newUser, ORIGIN } from './helpers';

const MIB = 1024 * 1024;
test.use({ actionTimeout: 15_000 });
test.beforeEach(() => test.setTimeout(120_000));

const setup = async (browser: Parameters<typeof newUser>[0], w: string, n: number) => {
	const label = `ookisa-${n}-${w}-${Date.now() % 1e8}`;
	return { label, ...(await newUser(browser, { name: label, ip: `10.${w === 'sp' ? 206 : 207}.${n}.1`, days: 8 })) };
};

test('#329 基準4：上限いっぱいの法案（4バイト文字の条文1万字 × 50か所）は通る', async ({ browser }, info) => {
	const { context, page, label } = await setup(browser, info.project.name, 1);
	const { ids } = await issueWithSolutions(page, label, [`解決策 ${label}`]);
	const body = '𠮷'.repeat(BILL_MAX.body);
	const rows = Object.fromEntries(
		Array.from({ length: BILL_MAX.changes }, (_, i) => [
			[`op.${i}`, 'add'],
			[`num.${i}`, String(i + 1)],
			[`caption.${i}`, i === 0 ? '（目的）' : ''],
			[`body.${i}`, body]
		]).flat()
	);
	const form = { kind: 'enact', title: `大きい法案 ${info.project.name}`, newTitle: `大きい${label}法`, affected: '困っている人', sideEffects: '副作用', solution: ids[0], 'cf-turnstile-response': 'test-pass', ...rows };
	const size = new URLSearchParams(form).toString().length;
	expect(size).toBeGreaterThan(5.5 * MIB);
	expect(size).toBeLessThan(8 * MIB);
	billPath(await billRequest(page, '/houan/kaku', form));
	await context.close();
});

test('#329 基準4：大きすぎる送信は断り、理由を出し、書いた文を残す。短くすれば送れる', async ({ browser }, info) => {
	const { context, page, label } = await setup(browser, info.project.name, 2);
	const { ids } = await issueWithSolutions(page, label, [`解決策 ${label}`]);
	const long = 'あ'.repeat(130_000);
	const notice = page.getByRole('alert').filter({ hasText: ja.guard.tooLarge });

	await test.step('お問い合わせ（1MiB）', async () => {
		await page.goto('/toiawase');
		await expect(page.locator('body[data-hydrated]')).toBeAttached();
		await page.locator('#body').evaluate((el: HTMLTextAreaElement, text) => {
			el.removeAttribute('maxlength');
			el.value = text;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		}, long);
		await page.locator('form').filter({ has: page.locator('#body') }).evaluate((form: HTMLFormElement) => {
			form.noValidate = true;
			form.requestSubmit();
		});
		await expect(notice).toBeVisible();
		await expect(notice).toBeFocused();
		expect((await page.locator('#body').inputValue()).length).toBe(long.length);
		await expect(page).toHaveURL(/\/toiawase$/);
	});

	await test.step('スクリプトのない送信には、エラーの画面を返す', async () => {
		const res = await page.request.post('/toiawase', { form: { body: long }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
		expect(res.status()).toBe(413);
		expect(await res.text()).toContain('<h1>ページを表示できませんでした</h1>');
	});

	await test.step('法案（8MiB）', async () => {
		await page.goto(`/houan/kaku?kaiketsu=${ids[0]}`);
		await expect(page.locator('body[data-hydrated]')).toBeAttached();
		const affected = page.locator('[name="affected"]');
		await affected.evaluate((el: HTMLTextAreaElement) => {
			el.removeAttribute('maxlength');
			el.value = 'あ'.repeat(950_000);
			el.dispatchEvent(new Event('input', { bubbles: true }));
			el.form!.noValidate = true;
			el.form!.requestSubmit();
		});
		await expect(notice).toBeVisible();
		expect(await affected.evaluate((el: HTMLTextAreaElement) => el.value.length)).toBe(950_000);
		// 短くして送ると、ふつうの確かめまで届き、上の知らせは消える
		await affected.fill('短い文');
		await affected.evaluate((el: HTMLTextAreaElement) => el.form!.requestSubmit());
		await expect(page.getByText(ja.bill.fixErrors)).toBeVisible();
		await expect(notice).toHaveCount(0);
		await expect(affected).toHaveValue('短い文');
	});
	await context.close();
});
