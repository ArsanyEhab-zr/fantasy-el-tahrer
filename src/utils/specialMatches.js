export const THIRD_PLACE_SLOT_ID = 'THIRD_PLACE';
export const BONUS_SLOT_ID = 'BONUS';
export const THIRD_PLACE_ROUND = 'تحديد المركز الثالث والرابع';
export const BONUS_ROUND = 'مباراة البونص الاستعراضية';

export const KNOCKOUT_ROUNDS = new Set([
  'دور الـ 16',
  'ربع النهائي',
  'نصف النهائي',
  'النهائي',
]);

export const STANDINGS_MATCH_STATUSES = new Set(['منتهية', 'انتهت', 'انسحاب', 'مباشر']);
const ENDED_STATUSES = new Set(['منتهية', 'انتهت', 'انسحاب']);

export function normalizeTeam(raw, id) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    ...data,
    id: String(id ?? data.id ?? ''),
    isExhibition: Boolean(data.isExhibition),
  };
}

export function isThirdPlaceMatch(match) {
  if (!match || typeof match !== 'object') return false;
  return (
    match.stage === 'third_place' ||
    match.type === 'third_place' ||
    match.id === THIRD_PLACE_SLOT_ID ||
    match.bracketSlotId === THIRD_PLACE_SLOT_ID ||
    match.round === THIRD_PLACE_ROUND
  );
}

export function isBonusMatch(match) {
  if (!match || typeof match !== 'object') return false;
  return (
    match.stage === 'bonus' ||
    match.type === 'bonus' ||
    match.isExhibitionMatch === true ||
    match.id === BONUS_SLOT_ID ||
    match.round === BONUS_ROUND
  );
}

export function isEndedMatch(match) {
  return Boolean(match && ENDED_STATUSES.has(match.status));
}

export function resolveMatchWinnerId(match) {
  if (!isEndedMatch(match)) return '';
  const homeId = String(match.homeTeamId || match.homeTeam || '');
  const awayId = String(match.awayTeamId || match.awayTeam || '');
  if (match.winnerTeamId) return String(match.winnerTeamId);
  if (match.status === 'انسحاب' && match.forfeitTeamId) {
    const forfeited = String(match.forfeitTeamId);
    if (forfeited === homeId) return awayId;
    if (forfeited === awayId) return homeId;
  }
  const h = Number(match.homeScore ?? 0);
  const a = Number(match.awayScore ?? 0);
  if (h > a) return homeId;
  if (a > h) return awayId;
  return '';
}

export function resolveMatchLoserId(match) {
  if (!isEndedMatch(match)) return '';
  const homeId = String(match.homeTeamId || match.homeTeam || '');
  const awayId = String(match.awayTeamId || match.awayTeam || '');
  if (!homeId || !awayId) return '';
  const winnerId = resolveMatchWinnerId(match);
  if (!winnerId) return '';
  if (winnerId === homeId) return awayId;
  if (winnerId === awayId) return homeId;
  return '';
}

export function resolveSemiFinalLosers(matches = []) {
  const sf1 = matches.find(m => m && (m.id === 'SF1' || m.bracketSlotId === 'SF1'));
  const sf2 = matches.find(m => m && (m.id === 'SF2' || m.bracketSlotId === 'SF2'));
  return {
    sf1Loser: resolveMatchLoserId(sf1),
    sf2Loser: resolveMatchLoserId(sf2),
  };
}

export function resolveTournamentChampion(matches = []) {
  const finalMatch = matches.find(m => m && (m.id === 'FINAL' || m.bracketSlotId === 'FINAL'));
  return resolveMatchWinnerId(finalMatch);
}

export function isStandingsEligibleMatch(match, teamMap = null) {
  if (!match || !STANDINGS_MATCH_STATUSES.has(match.status)) return false;
  if (isThirdPlaceMatch(match) || isBonusMatch(match)) return false;
  if (match.type === 'knockout' || match.stage === 'knockout' || KNOCKOUT_ROUNDS.has(match.round)) {
    return false;
  }
  const homeId = String(match.homeTeamId || match.homeTeam || '');
  const awayId = String(match.awayTeamId || match.awayTeam || '');
  if (!homeId || !awayId) return false;
  if (teamMap) {
    if (teamMap.get(homeId)?.isExhibition || teamMap.get(awayId)?.isExhibition) return false;
  }
  return true;
}

/**
 * Derive player stats (Goals, Yellow Cards, Red Cards) from official matches only.
 * - Third-Place Playoff matches COUNT normally.
 * - Bonus / Exhibition matches are STRICTLY EXCLUDED.
 */
export function computePlayerStatsFromMatches({ rawPlayers = [], matches = [], teamMap = null }) {
  const goalCounts = new Map();
  const yellowCounts = new Map();
  const redCounts = new Map();

  for (const m of matches) {
    if (!m || isBonusMatch(m)) continue;
    for (const ev of m.events || []) {
      if (!ev || !ev.playerId) continue;
      const pid = String(ev.playerId);
      if (ev.type === 'goal') {
        goalCounts.set(pid, (goalCounts.get(pid) || 0) + 1);
      } else if (ev.type === 'yellow') {
        yellowCounts.set(pid, (yellowCounts.get(pid) || 0) + 1);
      } else if (ev.type === 'red') {
        redCounts.set(pid, (redCounts.get(pid) || 0) + 1);
      }
    }
  }

  const computedPlayers = rawPlayers.map(player => {
    const pid = String(player.id);
    const goals = Math.max(0, (goalCounts.get(pid) || 0) + (player.manualGoalOffset || 0));
    const yellowCards = Math.max(0, (yellowCounts.get(pid) || 0) + (player.manualYellowOffset || 0));
    const redCards = Math.max(0, (redCounts.get(pid) || 0) + (player.manualRedOffset || 0));
    return {
      ...player,
      goals,
      yellowCards,
      redCards,
    };
  });

  const topScorers = computedPlayers
    .filter(p => {
      if ((p.goals || 0) <= 0) return false;
      const tid = String(p.teamId || p.team || '');
      if (tid && teamMap?.get(tid)?.isExhibition) return false;
      return true;
    })
    .sort(
      (a, b) =>
        (b.goals || 0) - (a.goals || 0) ||
        (a.nameAr || '').localeCompare(b.nameAr || '', 'ar')
    )
    .slice(0, 20);

  return { computedPlayers, topScorers };
}
