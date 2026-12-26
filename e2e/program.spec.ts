// Issue #232 基準2：どのページのフッターからも、サイトのプログラムの公開先へ行ける（AGPL-3.0 の13条）。外のサイトは開かない
import { expect, test } from '@playwright/test';

test('基準2：フッターに、プログラムの公開先へのリンクがある。スマホは、フッターの「きまり」で開くメニューの画面にある（Issue #365）', async ({ page }, info) => {
	const sp = info.project.name === 'sp';
	for (const path of ['/', '/hourei', '/login', '/yakusoku']) {
		await page.goto(path);
		if (sp) await page.getByRole('contentinfo').getByRole('link', { name: 'きまり', exact: true }).click();
		await expect(page.getByRole(sp ? 'main' : 'contentinfo').getByRole('link', { name: 'このサイトのプログラム（GitHub）' }), path).toHaveAttribute('href', 'https://github.com/marby3/osrippo');
	}
});
