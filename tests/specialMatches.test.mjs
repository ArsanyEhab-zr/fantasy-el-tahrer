import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BONUS_ROUND,
  BONUS_SLOT_ID,
  THIRD_PLACE_ROUND,
  THIRD_PLACE_SLOT_ID,
  computePlayerStatsFromMatches,
  isBonusMatch,
  isStandingsEligibleMatch,
  isThirdPlaceMatch,
  normalizeTeam,
  resolveSemiFinalLosers,
  resolveTournamentChampion,
} from '../src/utils/specialMatches.js';

test('normalizeTeam defaults isExhibition to false for backward compatibility', () => {
  assert.equal(normalizeTeam({ nameAr: 'الفراعنة' }, 't1').isExhibition, false);
  assert.equal(normalizeTeam({ nameAr: 'الخدام المنظمين', isExhibition: true }, 'org').isExhibition, true);
});

test('third-place and bonus match classifiers detect stage, type, slot ID, and Arabic round labels', () => {
  assert.equal(isThirdPlaceMatch({ stage: 'third_place' }), true);
  assert.equal(isThirdPlaceMatch({ id: THIRD_PLACE_SLOT_ID }), true);
  assert.equal(isThirdPlaceMatch({ round: THIRD_PLACE_ROUND }), true);
  assert.equal(isThirdPlaceMatch({ stage: 'group', round: 'دور المجموعات' }), false);

  assert.equal(isBonusMatch({ stage: 'bonus' }), true);
  assert.equal(isBonusMatch({ isExhibitionMatch: true }), true);
  assert.equal(isBonusMatch({ id: BONUS_SLOT_ID }), true);
  assert.equal(isBonusMatch({ round: BONUS_ROUND }), true);
  assert.equal(isBonusMatch({ stage: 'third_place' }), false);
});

test('resolveSemiFinalLosers and resolveTournamentChampion work retroactively for finished matches', () => {
  const scheduled = [
    { id: 'SF1', homeTeamId: 't1', awayTeamId: 't2', status: 'مجدولة', homeScore: 0, awayScore: 0 },
    { id: 'SF2', homeTeamId: 't3', awayTeamId: 't4', status: 'مباشر', homeScore: 1, awayScore: 0 },
    { id: 'FINAL', homeTeamId: '', awayTeamId: '', status: 'مجدولة', homeScore: 0, awayScore: 0 },
  ];
  assert.deepEqual(resolveSemiFinalLosers(scheduled), { sf1Loser: '', sf2Loser: '' });
  assert.equal(resolveTournamentChampion(scheduled), '');

  const finished = [
    { id: 'SF1', homeTeamId: 't1', awayTeamId: 't2', status: 'منتهية', homeScore: 3, awayScore: 1 },
    // SF2 tied 2-2, t4 won via tiebreak winnerTeamId -> t3 is loser
    { id: 'SF2', homeTeamId: 't3', awayTeamId: 't4', status: 'منتهية', homeScore: 2, awayScore: 2, winnerTeamId: 't4' },
    // FINAL won by t1
    { id: 'FINAL', homeTeamId: 't1', awayTeamId: 't4', status: 'منتهية', homeScore: 2, awayScore: 1, winnerTeamId: 't1' },
  ];
  assert.deepEqual(resolveSemiFinalLosers(finished), { sf1Loser: 't2', sf2Loser: 't3' });
  assert.equal(resolveTournamentChampion(finished), 't1');
});

test('standings eligibility excludes knockout, third-place, bonus matches, and exhibition teams', () => {
  const teamMap = new Map([
    ['t1', normalizeTeam({ nameAr: 'الفراعنة' }, 't1')],
    ['t2', normalizeTeam({ nameAr: 'الشواكيش' }, 't2')],
    ['org', normalizeTeam({ nameAr: 'الخدام المنظمين', isExhibition: true }, 'org')],
  ]);

  assert.equal(
    isStandingsEligibleMatch({ homeTeamId: 't1', awayTeamId: 't2', status: 'منتهية', type: 'group', round: 'دور المجموعات' }, teamMap),
    true
  );
  assert.equal(
    isStandingsEligibleMatch({ id: 'THIRD_PLACE', homeTeamId: 't1', awayTeamId: 't2', status: 'منتهية', stage: 'third_place' }, teamMap),
    false
  );
  assert.equal(
    isStandingsEligibleMatch({ id: 'BONUS', homeTeamId: 't1', awayTeamId: 'org', status: 'منتهية', stage: 'bonus', isExhibitionMatch: true }, teamMap),
    false
  );
  assert.equal(
    isStandingsEligibleMatch({ homeTeamId: 't1', awayTeamId: 'org', status: 'منتهية', type: 'group', round: 'دور المجموعات' }, teamMap),
    false
  );
});

test('stats isolation counts Third-Place events normally while excluding Bonus match events and exhibition players', () => {
  const teamMap = new Map([
    ['t1', normalizeTeam({ nameAr: 'الفراعنة' }, 't1')],
    ['t2', normalizeTeam({ nameAr: 'الشواكيش' }, 't2')],
    ['org', normalizeTeam({ nameAr: 'الخدام المنظمين', isExhibition: true }, 'org')],
  ]);

  const rawPlayers = [
    { id: 'p1', nameAr: 'يوسف', teamId: 't1', manualGoalOffset: 0, manualYellowOffset: 0, manualRedOffset: 0 },
    { id: 'p2', nameAr: 'عمر', teamId: 't2', manualGoalOffset: 0, manualYellowOffset: 0, manualRedOffset: 0 },
    { id: 'pOrg', nameAr: 'أرساني', teamId: 'org', manualGoalOffset: 2, manualYellowOffset: 0, manualRedOffset: 0 },
  ];

  const matches = [
    // Group match: p1 scores 1
    {
      id: 'g1', stage: 'group', type: 'group', status: 'منتهية',
      events: [{ id: 'e1', type: 'goal', playerId: 'p1' }],
    },
    // Third-place match: p2 scores 2 and gets 1 yellow (MUST COUNT!)
    {
      id: 'THIRD_PLACE', stage: 'third_place', type: 'third_place', status: 'منتهية',
      events: [
        { id: 'e2', type: 'goal', playerId: 'p2' },
        { id: 'e3', type: 'goal', playerId: 'p2' },
        { id: 'e4', type: 'yellow', playerId: 'p2' },
      ],
    },
    // Bonus exhibition match: p1 scores 5 + red card, pOrg scores 3 (MUST BE EXCLUDED!)
    {
      id: 'BONUS', stage: 'bonus', type: 'bonus', isExhibitionMatch: true, status: 'منتهية',
      events: [
        { id: 'b1', type: 'goal', playerId: 'p1' },
        { id: 'b2', type: 'goal', playerId: 'p1' },
        { id: 'b3', type: 'red', playerId: 'p1' },
        { id: 'b4', type: 'goal', playerId: 'pOrg' },
      ],
    },
  ];

  const { computedPlayers, topScorers } = computePlayerStatsFromMatches({ rawPlayers, matches, teamMap });
  const p1 = computedPlayers.find(p => p.id === 'p1');
  const p2 = computedPlayers.find(p => p.id === 'p2');
  const pOrg = computedPlayers.find(p => p.id === 'pOrg');

  assert.equal(p1.goals, 1); // Bonus goals excluded!
  assert.equal(p1.redCards, 0); // Bonus red card excluded!
  assert.equal(p2.goals, 2); // Third-place goals counted!
  assert.equal(p2.yellowCards, 1); // Third-place yellow counted!
  assert.equal(pOrg.goals, 2); // Only manual offset, bonus event excluded!

  // Top scorers leaderboard strictly excludes exhibition team players (pOrg)
  assert.deepEqual(topScorers.map(p => p.id), ['p2', 'p1']);
});
