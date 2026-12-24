// 2027年1月だけ、委員長を1月のはじめに選ぶ（Issue #278。設計書 docs/spec/278.md）。DB にも画面にも触れない。
//
// 消し方（2027年2月の会期が終わったら。1月の委員長の記録と、選挙の記録は、DB にそのまま残してよい）：
//   1. このファイルと launch-chair.test.ts（domain と db）、e2e/iinkai-1gatsu.spec.ts を消す
//   2. 型チェックで落ちた所を直す
//      - chairs.ts（domain）：electionOf の1月の分岐と、electionSkipped の条件
//      - chairs.ts（server）：settleLaunchElection、launchVacancy と `vacancy`、LAUNCH_MIN_VOTES、electionSkipped、15日より前を断る chairStartsAt の比べ（代行の7日は session.startsAt に戻す）
//      - results.ts・notification-page.ts・watashi.ts（server）と、iinkai・watashi の画面
//   3. 型チェックでは落ちないので、名前で探して消す
//      - Election の `launch` と、それで分かれる所（candidacyChecks の参加の条件、standBlock、voteBlock、画面）
//      - settleElection の `Infinity`（12月の結果を使わない分岐）と `minVotes`
//      - 断る理由の `noJoin`・`lateJoin`、TimedKind の `launch_candidacy_open`・`launch_voting_open`（hrefOf も）、画面のデータの `skipped`
//      - 文言：ja.chair.launch、ja.chair.blocks の noJoin・lateJoin・launchRecallIneligible、ja.watashi.candidacy.launch、お知らせの launch_* の2つ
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
