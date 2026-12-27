// Issue #385：訪問者の数を見る（Cloudflare Web Analytics）。ポリシーの文と、同意の版
import { expect, test } from 'vitest';
import { AGREEMENT_VERSION, isCurrentAgreement } from '../domain/agreement';
import type { LegalDocument } from './legal';
import { privacy } from './privacy';

const section = (doc: LegalDocument, heading: RegExp) => JSON.stringify(doc.sections.find((s) => heading.test(s.heading)));

test('基準4：外部のサービスの表に Cloudflare Web Analytics の行があり、Cookie の文は変わらない', () => {
	expect(section(privacy, /外部のサービス/)).toContain(
		JSON.stringify(['Cloudflare Web Analytics（米国）', '訪問の数と表示の速さを調べる（全部のページ）', '見たページのアドレス、参照元、ブラウザや端末の情報、表示にかかった時間'])
	);
	expect(section(privacy, /Cookie/)).toContain('広告やアクセス解析のCookieは使いません。');
});

test('基準5：同意の版は beta-7。beta-6 の同意は、いまの版の同意にならない', () => {
	expect(AGREEMENT_VERSION).toBe('beta-7');
	expect(isCurrentAgreement('beta-6')).toBe(false);
});
