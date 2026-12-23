// Issue #232 基準2：どのページのフッターからも、サイトのプログラムの公開先へ行ける（AGPL-3.0 の13条）。外のサイトは開かない
import { expect, test } from '@playwright/test';

test('基準2：フッターに、プログラムの公開先へのリンクがある', async ({ page }) => {
	for (const path of ['/', '/hourei', '/login', '/yakusoku']) {
		await page.goto(path);
		await expect(page.getByRole('contentinfo').getByRole('link', { name: 'このサイトのプログラム（GitHub）' }), path).toHaveAttribute('href', 'https://github.com/marby3/osrippo');
	}
});
