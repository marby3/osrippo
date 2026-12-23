// 法律のあらましと疑問（Issue #256。設計書 docs/spec/256.md）。手で書いた文を、いまの版の条と突き合わせて、
// 合わなくなったものを隠すか、印を付ける。文は src/lib/copy/laws/。DB にも画面にも触れない
import { articleLabel } from './parse';

/** 文と、根拠の条（e-Gov の番号。`22_8`） */
type Text = { text: string; refs: string[] };
export type LawGuide = {
	/** 条文と突き合わせた版の施行日 */
	checkedOn: string;
	purpose: Text;
	people: Text;
	/** title は、いまの版の章の名前と同じ文字（「第一章　総則」） */
	chapters: { title: string; text: string }[];
	questions: { q: string; a: string; refs: string[] }[];
};

type Page = {
	current: { enforcementDate: string };
	articles: { num: string; label: string; caption: string; lastAmended: string | null }[];
	toc: { title: string; first: string | null }[];
};

/** 突き合わせの道具。missing：いまの版にない条。changed：書いたあとに変わった条 */
function matcher(guide: LawGuide, page: Page) {
	const byNum = new Map(page.articles.map((a) => [a.num, a]));
	return {
		byNum,
		missing: (refs: string[]) => refs.filter((r) => !byNum.has(r)),
		changed: (refs: string[]) => refs.flatMap((r) => byNum.get(r) ?? []).filter((a) => a.lastAmended !== null && a.lastAmended > guide.checkedOn)
	};
}

/** 書いた版が、まだいまの版になっていない */
const notYet = (guide: LawGuide, page: Page) => page.current.enforcementDate < guide.checkedOn;

/** 画面に出すもの。出すものがなければ null */
export function guideView(guide: LawGuide, page: Page) {
	if (notYet(guide, page)) return null;
	const { byNum, missing, changed } = matcher(guide, page);
	const stale = (refs: string[]) => changed(refs).length > 0;
	const firsts = new Map(page.toc.map((h) => [h.title, h.first]));
	const view = {
		checkedOn: guide.checkedOn,
		about: (['purpose', 'people'] as const).filter((key) => !missing(guide[key].refs).length).map((key) => ({ key, text: guide[key].text, stale: stale(guide[key].refs) })),
		chapters: guide.chapters.flatMap((c) => {
			const first = firsts.get(c.title);
			return first ? [{ title: c.title, first, text: c.text }] : [];
		}),
		questions: guide.questions
			.filter((q) => !missing(q.refs).length)
			.map((q) => ({
				q: q.q,
				a: q.a,
				stale: stale(q.refs),
				articles: q.refs.map((r) => {
					const { num, label, caption } = byNum.get(r)!;
					return { num, label, caption };
				})
			}))
	};
	return view.about.length || view.chapters.length || view.questions.length ? view : null;
}
export type GuideView = NonNullable<ReturnType<typeof guideView>>;

/** 直しが要る所（毎日の同期のあとに知らせる）。なければ空 */
export function guideProblems(guide: LawGuide, page: Page): string[] {
	if (notYet(guide, page)) return [`説明は${guide.checkedOn}施行の版で書いてありますが、いまの版は${page.current.enforcementDate}施行です`];
	const { missing, changed } = matcher(guide, page);
	const texts = [
		{ name: '目的', refs: guide.purpose.refs },
		{ name: '関わる人', refs: guide.people.refs },
		...guide.questions.map((q) => ({ name: `疑問「${q.q}」`, refs: q.refs }))
	];
	const now = page.toc.map((h) => h.title);
	const written = guide.chapters.map((c) => c.title);
	return [
		...texts.flatMap(({ name, refs }) => [
			...missing(refs).map((r) => `${name}：${articleLabel(r)}がありません`),
			...changed(refs).map((a) => `${name}：${articleLabel(a.num)}が変わりました（${a.lastAmended}）`)
		]),
		...written.filter((t) => !now.includes(t)).map((t) => `章「${t}」がありません`),
		...now.filter((t) => !written.includes(t)).map((t) => `章「${t}」の説明がありません`)
	];
}
