// e-Gov の版の行の形と、版の状態の対応（seed と同期で共有する）。Worker からも届くので、e-Gov を呼ぶコードはここに置かない（client.ts）

export type EgovRevision = {
	law_revision_id: string;
	law_title: string;
	law_title_kana: string | null;
	amendment_enforcement_date: string;
	amendment_law_title: string | null;
	amendment_law_num: string | null;
	amendment_promulgate_date: string | null;
	current_revision_status: string;
};

const REVISION_STATUS = {
	CurrentEnforced: 'enforced',
	PreviousEnforced: 'enforced',
	UnEnforced: 'scheduled'
} as const;

/**
 * e-Gov の一覧（新しい順）を、版の古い順にする。同じ施行日の順も一覧の位置で決まるので、日付で並べ直さない。
 * ただし、同じ施行日の施行済みの版が複数あるとき、「現行」の版が一覧の先頭とは限らないので、その施行日の施行済みの最後に移す（設計書 docs/spec/251.md。政治資金規正法の 2026-01-01）
 */
export function oldestFirst<T extends { amendment_enforcement_date?: unknown; current_revision_status?: unknown }>(listed: readonly T[]): T[] {
	const rows = [...listed].reverse();
	const from = rows.findIndex((r) => r.current_revision_status === 'CurrentEnforced');
	if (from < 0) return rows;
	const [current] = rows.splice(from, 1);
	const last = rows.findLastIndex((r) => r.amendment_enforcement_date === current.amendment_enforcement_date && revisionStatus(r.current_revision_status) === 'enforced');
	rows.splice(Math.max(from, last + 1), 0, current);
	return rows;
}

/** e-Gov の版の状態を DB の状態にする。知らない状態は undefined（constructor などの値を通さない） */
export function revisionStatus(value: unknown): 'enforced' | 'scheduled' | undefined {
	return typeof value === 'string' && Object.hasOwn(REVISION_STATUS, value) ? REVISION_STATUS[value as keyof typeof REVISION_STATUS] : undefined;
}
