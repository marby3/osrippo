// Issue #228 基準5：公開月（2027年1月）だけの参加の決まりの説明。判定は src/lib/domain/launch.test.ts と DB のテスト
import { expect, test } from '@playwright/test';
import { billRequest, newUser } from './helpers';

const NOTE = '1月は、登録してすぐに法案を書けます';

test('基準5：1月は、待たずに書けることと、1月21日までの登録で投票できることを出す。2月はふだんの文に戻る', async ({ browser }, info) => {
	const ip = `10.${info.project.name === 'sp' ? 228 : 229}.0.1`;
	// 投稿も賛同もしていないので、どちらの月も投票資格がない
	const u = await newUser(browser, { name: `koukai-${info.project.name}-${Date.now() % 1e8}`, ip, days: 8 });
	const setNow = (now: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': ip, 'x-test-now': now });
	try {
		const main = u.page.getByRole('main');
		for (const { now, january } of [
			{ now: '2027-01-22T09:00:00+09:00', january: true },
			{ now: '2027-02-22T09:00:00+09:00', january: false }
		]) {
			await setNow(now);
			await u.page.goto('/houan/kakikata');
			await expect(main.getByText('登録から7日たってから')).toBeVisible();
			await expect(main.getByText(NOTE)).toHaveCount(january ? 1 : 0);

			await u.page.goto('/saiketsu');
			await expect(main.getByText('このアカウントの票は参考の票として数えます')).toContainText(january ? '1月21日までに登録し' : '会期が始まる前日までに登録し');

			const res = await billRequest(u.page, '/iinkai?/vote', { candidate: '1', 'cf-turnstile-response': 'test-pass' });
			expect(await res.text()).toContain(january ? '1月21日までに登録し' : '会期が始まる前に登録し');
		}
	} finally {
		await u.context.close();
	}
});
