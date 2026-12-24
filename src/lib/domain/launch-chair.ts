// 2027年1月だけ、委員長を1月のはじめに選ぶ（Issue #278。設計書 docs/spec/278.md）。DB にも画面にも触れない。
//
// 消し方（2027年2月の会期が終わったら。1月の委員長の記録と、選挙の記録は、DB にそのまま残してよい）：
//   1. このファイルと launch-chair.test.ts（domain と db）、e2e/iinkai-1gatsu.spec.ts を消す
//   2. 型チェックで落ちた所から、LAUNCH_ELECTION・launchElectionOn・electionSkipped・chairStartsAt（→ session.startsAt）・settleLaunchElection を除く
//   3. `noJoin`・`lateJoin`・`vacancy`・`launch_candidacy_open`・`launch_voting_open`・`ja.chair.launch`・`ja.watashi.candidacy.launch` を消す
import type { Election } from './chairs';
import { isLaunchSession, LAUNCH_START } from './launch';
import { DAY } from './limits';
import type { Session } from './session';

/**
 * 1月の委員長を決める選挙。1月には、2月の委員長を決めるいつもの選挙（鍵は "2027-01"）もあるので、鍵を分ける。
 * 任期は1月の会期（chair_terms の鍵は "2027-01"）
 */
export const LAUNCH_ELECTION: Election = {
	key: '2027-01-first',
	launch: true,
	candidacyFrom: LAUNCH_START,
	/** 2027-01-08 0:00 JST */
	candidacyEnd: LAUNCH_START + 7 * DAY,
	votingFrom: LAUNCH_START + 7 * DAY,
	/** 2027-01-15 0:00 JST */
	endsAt: LAUNCH_START + 14 * DAY,
	cutoff: LAUNCH_START + 7 * DAY
};

/** 入った票の合計がこれに届かなければ、委員長も理事も置かない */
export const LAUNCH_MIN_VOTES = 10;

/** いまの選挙が1月の選挙か。15日の0時からは、いつもの選挙（22日に始まる）になる */
export const launchElectionOn = (session: Session, now: number) => isLaunchSession(session) && now < LAUNCH_ELECTION.endsAt;

/** 委員長の仕事の始まり。理事の代行（7日の不在）は、ここから数える。1月だけ15日で、ほかは会期の始まり */
export const chairStartsAt = (session: Session) => (isLaunchSession(session) ? LAUNCH_ELECTION.endsAt : session.startsAt);

/** 選挙をしない会期か：2026年12月だけ。1月の委員長は1月の選挙で決めるので、12月には立候補も投票も受け付けない */
export const electionSkipped = (session: Session) => session.key === '2026-12';
