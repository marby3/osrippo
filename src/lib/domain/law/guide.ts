// 法律のあらましと疑問（Issue #256。設計書 docs/spec/256.md）。手で書いた文を、いまの版の条と突き合わせて、
// 合わなくなったものを隠すか、印を付ける。文は src/lib/copy/laws/。DB にも画面にも触れない
import { compareNum } from './display';
import { articleLabel } from './parse';

/** 文と、根拠の条（e-Gov の番号。`22_8`） */
type Text = { text: string; refs: string[] };
export type LawGuide = {
	/** 条文と突き合わせた版の施行日 */
	checkedOn: string;
	/** その版（e-Gov の law_revision_id）。同じ施行日の版が2つ以上あるので、日付だけでは決まらない */
	revision: string;
	purpose: Text;
	people: Text;
	/** title は、いまの版の章の名前と同じ文字（「第一章　総則」） */
	chapters: { title: string; text: string }[];
	questions: { q: string; a: string; refs: string[] }[];
};

/** 書いた版よりあとに、変わったか、増えたか、番号が動いた条（いまの番号 → 施行日）と、空いた番号（なくなった条と、動いた条の元の番号） */
export type GuideChanges = { changed: Map<string, string>; removed: { num: string; date: string }[] };

type Page = {
	current: { enforcementDate: string };
	/** いまの版の条（番号の順） */
	articles: { num: string; label: string; caption: string }[];
	toc: { title: string; first: string | null }[];
};

/**
 * 章ごとの、変わった条となくなった条。条は、最初の条の番号がそれ以下の、最後の章に入る。
 * なくなった条が章の境目にあると、どちらの章だったかは分からないので、前後の両方に入れる
 */
function changesByChapter(page: Page, { changed, removed }: GuideChanges) {
	const starts = page.toc.flatMap((h) => (h.first ? [{ title: h.title, first: h.first }] : []));
	const chapterOf = (num: string | undefined) => (num === undefined ? undefined : starts.findLast((h) => compareNum(h.first, num) <= 0)?.title);
	const out = new Map<string, { changed: { num: string; date: string }[]; removed: { num: string; date: string }[] }>();
	const at = (title: string) => out.get(title) ?? out.set(title, { changed: [], removed: [] }).get(title)!;
	for (const { num } of page.articles) {
		const [date, title] = [changed.get(num), chapterOf(num)];
		if (date && title) at(title).changed.push({ num, date });
	}
	for (const r of removed) {
		const next = page.articles.findIndex((a) => compareNum(a.num, r.num) > 0);
		const around = next < 0 ? [page.articles.at(-1)] : [page.articles[next - 1], page.articles[next]];
		for (const title of new Set(around.map((a) => chapterOf(a?.num)))) if (title) at(title).removed.push(r);
	}
	return out;
}

/** 画面に出すもの。出すものがなければ null。changes が null なら、書いた版がまだいまの版になっていない */
export function guideView(guide: LawGuide, page: Page, changes: GuideChanges | null) {
	if (!changes) return null;
	const byNum = new Map(page.articles.map((a) => [a.num, a]));
	const has = (refs: string[]) => refs.every((r) => byNum.has(r));
	const stale = (refs: string[]) => refs.some((r) => changes.changed.has(r));
	const firsts = new Map(page.toc.map((h) => [h.title, h.first]));
	const inChapter = changesByChapter(page, changes);
	const view = {
		checkedOn: guide.checkedOn,
		about: (['purpose', 'people'] as const).filter((key) => has(guide[key].refs)).map((key) => ({ key, text: guide[key].text, stale: stale(guide[key].refs) })),
		chapters: guide.chapters.flatMap((c) => {
			const first = firsts.get(c.title);
			return first ? [{ title: c.title, first, text: c.text, stale: inChapter.has(c.title) }] : [];
		}),
		questions: guide.questions
			.filter((q) => has(q.refs))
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
export function guideProblems(guide: LawGuide, page: Page, changes: GuideChanges | null): string[] {
	if (!changes) return [`説明は${guide.checkedOn}施行の版で書いてありますが、いまの版は${page.current.enforcementDate}施行です`];
	const nums = new Set(page.articles.map((a) => a.num));
	const moved = (num: string, date: string) => `${articleLabel(num)}が変わりました（${date}）`;
	const texts = [
		{ name: '目的', refs: guide.purpose.refs },
		{ name: '関わる人', refs: guide.people.refs },
		...guide.questions.map((q) => ({ name: `疑問「${q.q}」`, refs: q.refs }))
	];
	const now = page.toc.map((h) => h.title);
	const written = guide.chapters.map((c) => c.title);
	return [
		...texts.flatMap(({ name, refs }) =>
			refs.flatMap((r) => {
				if (!nums.has(r)) return [`${name}：${articleLabel(r)}がありません`];
				const date = changes.changed.get(r);
				return date ? [`${name}：${moved(r, date)}`] : [];
			})
		),
		...[...changesByChapter(page, changes)].flatMap(([title, c]) =>
			written.includes(title) ? [`章「${title}」：${[...c.changed.map((x) => moved(x.num, x.date)), ...c.removed.map((x) => `${articleLabel(x.num)}がなくなりました（${x.date}）`)].join('、')}`] : []
		),
		...written.filter((t) => !now.includes(t)).map((t) => `章「${t}」がありません`),
		...now.filter((t) => !written.includes(t)).map((t) => `章「${t}」の説明がありません`)
	];
}
