// 公開月（2027年1月）だけの参加の特例（Issue #228。設計書 docs/spec/228.md）。DB にも画面にも触れない。
// 2027年2月の会期が終わったら、voterCutoff のほかは消す（voterCutoff は1月の票の数え直しに要る）
import { sessionAt, type Session } from './session';

/** 特例の会期。開発用の分の会期（"m8-…"）は当たらない */
export const LAUNCH_SESSION = '2027-01';

export const isLaunchSession = (session: Pick<Session, 'key'>) => session.key === LAUNCH_SESSION;

/** now が特例の会期の中か */
export const isLaunchAt = (now: number) => isLaunchSession(sessionAt(now, null));

/** 特例の会期の始まり（2027-01-01 0:00 JST） */
export const LAUNCH_START = Date.parse(`${LAUNCH_SESSION}-01T00:00:00+09:00`);
/** 特例の会期の終わり（2027-02-01 0:00 JST） */
export const LAUNCH_END = sessionAt(LAUNCH_START, null).endsAt;

/** 投票資格の区切り。登録と行動がこの時刻より前の人の票を数える。特例の会期は採決の始まり、ほかは会期の始まり */
export const voterCutoff = (session: Session) => (isLaunchSession(session) ? session.voteAt : session.startsAt);
