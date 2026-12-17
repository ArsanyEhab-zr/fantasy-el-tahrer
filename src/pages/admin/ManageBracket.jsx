import { useMemo, useState } from 'react';
import { doc, setDoc, deleteDoc, runTransaction, Timestamp } from 'firebase/firestore';
import { GitBranch, AlertTriangle, Save, CheckCircle2, Medal, Star, Trash2, Sparkles } from 'lucide-react';
import { db } from '../../utils/firebase';
import {
  BONUS_ROUND,
  BONUS_SLOT_ID,
  THIRD_PLACE_ROUND,
  THIRD_PLACE_SLOT_ID,
  publishSnapshotSections,
  resolveSemiFinalLosers,
  resolveTournamentChampion,
  saveTournamentSettings,
} from '../../utils/tournamentSchema';
import { useTournament } from '../../hooks/TournamentContext';
import { fromCairoLocal, toDateTimeLocalValue } from '../../utils/formatters';
import { dayLabel, matchdays } from '../../utils/matchdays';

const BRACKET_SLOTS = {
  16: [
    'R16_1', 'R16_2', 'R16_3', 'R16_4', 'R16_5', 'R16_6', 'R16_7', 'R16_8',
    'QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'FINAL',
  ],
  8: ['QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'FINAL'],
  4: ['SF1', 'SF2', 'FINAL'],
};

const SLOT_NAMES = {
  R16_1: 'دور الـ 16 — مباراة 1', R16_2: 'دور الـ 16 — مباراة 2',
  R16_3: 'دور الـ 16 — مباراة 3', R16_4: 'دور الـ 16 — مباراة 4',
  R16_5: 'دور الـ 16 — مباراة 5', R16_6: 'دور الـ 16 — مباراة 6',
  R16_7: 'دور الـ 16 — مباراة 7', R16_8: 'دور الـ 16 — مباراة 8',
  QF1: 'ربع النهائي 1', QF2: 'ربع النهائي 2', QF3: 'ربع النهائي 3', QF4: 'ربع النهائي 4',
  SF1: 'نصف النهائي الأول', SF2: 'نصف النهائي الثاني', FINAL: 'المباراة النهائية',
};

const getRoundName = (slotId) => {
  if (slotId.startsWith('R16')) return 'دور الـ 16';
  if (slotId.startsWith('QF')) return 'ربع النهائي';
  if (slotId.startsWith('SF')) return 'نصف النهائي';
  return 'النهائي';
};

export default function ManageBracket() {
  const {
    teams = [],
    officialTeams = [],
    exhibitionTeams = [],
    matches = [],
    thirdPlaceMatch,
    bonusMatch,
    bracketConfig,
    settings,
    getTeam,
  } = useTournament();

  const enableKnockout = Boolean(settings?.enableKnockout);

  const [draftSize, setSize] = useState(null);
  const size = draftSize ?? bracketConfig?.size ?? 4;
  const [bracketState, setBracketState] = useState({});
  const [tpDraft, setTpDraft] = useState(null);
  const [bonusDraft, setBonusDraft] = useState(null);
  const [savingSpecial, setSavingSpecial] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const { sf1Loser, sf2Loser } = useMemo(() => resolveSemiFinalLosers(matches), [matches]);
  const championId = useMemo(() => resolveTournamentChampion(matches), [matches]);
  const defaultExhibitionId = exhibitionTeams[0]?.id || '';
  const allDays = useMemo(() => matchdays(matches), [matches]);

  const resolveDayMeta = (scheduledLocal) => {
    const matchDate = scheduledLocal ? scheduledLocal.slice(0, 10) : '';
    if (!matchDate) return {};
    const known = allDays.find(d => d.date === matchDate && d.number);
    const matchDay = known?.number || Math.max(0, ...allDays.map(d => d.number)) + 1;
    return {
      matchDate,
      matchDay,
      matchDayLabel: known?.label || dayLabel(matchDay),
    };
  };

  // Retroactively pre-fill Third-Place Playoff with Semi-Final losers if SF1/SF2 already finished.
  const thirdPlaceForm = useMemo(() => {
    const base = {
      home: thirdPlaceMatch?.homeTeamId || sf1Loser || '',
      away: thirdPlaceMatch?.awayTeamId || sf2Loser || '',
      scheduledLocal: toDateTimeLocalValue(thirdPlaceMatch?.scheduledAt || thirdPlaceMatch?.date),
      pitch: thirdPlaceMatch?.pitch || 'الملعب الرئيسي',
    };
    return tpDraft ? { ...base, ...tpDraft } : base;
  }, [thirdPlaceMatch, sf1Loser, sf2Loser, tpDraft]);

  // Retroactively pre-fill Bonus Match with Final Champion vs Exhibition Team (e.g., الخدام المنظمين).
  const bonusForm = useMemo(() => {
    const base = {
      home: bonusMatch?.homeTeamId || championId || '',
      away: bonusMatch?.awayTeamId || defaultExhibitionId || '',
      scheduledLocal: toDateTimeLocalValue(bonusMatch?.scheduledAt || bonusMatch?.date),
      pitch: bonusMatch?.pitch || 'الملعب الرئيسي',
    };
    return bonusDraft ? { ...base, ...bonusDraft } : base;
  }, [bonusMatch, championId, defaultExhibitionId, bonusDraft]);

  const slotTeams = slotId => {
    const match = matches.find(item => item.id === slotId || item.bracketSlotId === slotId);
    return { home: match?.homeTeamId || '', away: match?.awayTeamId || '', ...bracketState[slotId] };
  };

  const handleEnableKnockoutNow = async () => {
    try {
      await saveTournamentSettings({ enableKnockout: true });
      setFeedback({ type: 'success', text: 'تم تفعيل دور الإقصائيات في تطبيق الجمهور.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleSaveSize = async () => {
    try {
      await setDoc(doc(db, 'config', 'bracket'), { size: Number(size) }, { merge: true });
      await publishSnapshotSections(['bracket']);
      setSize(null);
      setFeedback({ type: 'success', text: `تم ضبط حجم شجرة الإقصائيات على ${size} فرق.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleSaveSlot = async (slotId) => {
    const edits = bracketState[slotId];
    if (!edits) return;
    try {
      await runTransaction(db, async tx => {
        const ref = doc(db, 'matches', slotId);
        const bound = (await tx.get(doc(db, 'config', 'bracket'))).data()?.slotMatches?.[slotId];
        if (bound && bound !== slotId) throw new Error('الخانة مرتبطة بمباراة مسجلة.');
        const snap = await tx.get(ref);
        const current = snap.data();
        if (current?.status && !['مجدولة', 'قادمة', 'scheduled'].includes(current.status)) {
          throw new Error('لا يمكن تغيير طرفي مواجهة بدأت بالفعل.');
        }
        const update = { type: 'knockout', stage: 'knockout', round: getRoundName(slotId) };
        for (const [side, id] of Object.entries(edits)) {
          update[side + 'Team'] = id;
          update[side + 'TeamId'] = id;
        }
        if (!snap.exists()) Object.assign(update, { homeScore: 0, awayScore: 0, status: 'مجدولة', timerStatus: 'idle' });
        tx.set(ref, update, { merge: true });
      });
      await publishSnapshotSections(['matches']);
      setBracketState(prev => {
        const remaining = { ...prev };
        delete remaining[slotId];
        return remaining;
      });
      setFeedback({ type: 'success', text: `تم حفظ ${SLOT_NAMES[slotId]} بنجاح.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleSaveThirdPlace = async () => {
    if (thirdPlaceForm.home && thirdPlaceForm.home === thirdPlaceForm.away) {
      setFeedback({ type: 'error', text: 'اختر فريقين مختلفين لمباراة تحديد المركز الثالث والرابع.' });
      return;
    }
    setSavingSpecial(true);
    setFeedback(null);
    try {
      const targetId = thirdPlaceMatch?.id || THIRD_PLACE_SLOT_ID;
      const scheduledAt = thirdPlaceForm.scheduledLocal
        ? Timestamp.fromDate(fromCairoLocal(thirdPlaceForm.scheduledLocal))
        : thirdPlaceMatch?.scheduledAt || null;
      const dayMeta = resolveDayMeta(thirdPlaceForm.scheduledLocal);

      await runTransaction(db, async tx => {
        const ref = doc(db, 'matches', targetId);
        const snap = await tx.get(ref);
        const current = snap.data();
        const started = current?.status && !['مجدولة', 'قادمة', 'scheduled'].includes(current.status);
        const payload = {
          stage: 'third_place',
          type: 'third_place',
          bracketSlotId: THIRD_PLACE_SLOT_ID,
          round: THIRD_PLACE_ROUND,
          groupId: null,
          pitch: thirdPlaceForm.pitch.trim() || 'الملعب الرئيسي',
          scheduledAt,
          homePlaceholder: 'خاسر نصف النهائي 1',
          awayPlaceholder: 'خاسر نصف النهائي 2',
          ...dayMeta,
        };
        if (!started) {
          payload.homeTeamId = thirdPlaceForm.home || '';
          payload.homeTeam = thirdPlaceForm.home || '';
          payload.awayTeamId = thirdPlaceForm.away || '';
          payload.awayTeam = thirdPlaceForm.away || '';
        }
        if (!snap.exists()) {
          Object.assign(payload, {
            status: 'مجدولة',
            timerStatus: 'idle',
            accumulatedSeconds: 0,
            homeScore: 0,
            awayScore: 0,
            events: [],
          });
        }
        tx.set(ref, payload, { merge: true });
      });
      await publishSnapshotSections(['matches']);
      setTpDraft(null);
      setFeedback({ type: 'success', text: 'تم حفظ ومزامنة مباراة تحديد المركز الثالث والرابع بنجاح.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'تعذّر حفظ مباراة تحديد المركز الثالث والرابع.' });
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleDeleteThirdPlace = async () => {
    if (!thirdPlaceMatch) return;
    if (!window.confirm('هل أنت متأكد من إزالة مباراة تحديد المركز الثالث والرابع؟')) return;
    setSavingSpecial(true);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'matches', String(thirdPlaceMatch.id)));
      await publishSnapshotSections(['matches']);
      setTpDraft(null);
      setFeedback({ type: 'success', text: 'تمت إزالة مباراة تحديد المركز الثالث والرابع.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'تعذّر إزالة المباراة.' });
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleSaveBonusMatch = async () => {
    if (bonusForm.home && bonusForm.home === bonusForm.away) {
      setFeedback({ type: 'error', text: 'اختر فريقين مختلفين لمباراة البونص الاستعراضية.' });
      return;
    }
    setSavingSpecial(true);
    setFeedback(null);
    try {
      const targetId = bonusMatch?.id || BONUS_SLOT_ID;
      const scheduledAt = bonusForm.scheduledLocal
        ? Timestamp.fromDate(fromCairoLocal(bonusForm.scheduledLocal))
        : bonusMatch?.scheduledAt || null;
      const dayMeta = resolveDayMeta(bonusForm.scheduledLocal);

      await runTransaction(db, async tx => {
        const ref = doc(db, 'matches', targetId);
        const snap = await tx.get(ref);
        const current = snap.data();
        const started = current?.status && !['مجدولة', 'قادمة', 'scheduled'].includes(current.status);
        const payload = {
          stage: 'bonus',
          type: 'bonus',
          isExhibitionMatch: true,
          round: BONUS_ROUND,
          groupId: null,
          pitch: bonusForm.pitch.trim() || 'الملعب الرئيسي',
          scheduledAt,
          homePlaceholder: 'بطل الدوري',
          awayPlaceholder: exhibitionTeams[0]?.nameAr || 'الخدام المنظمين',
          ...dayMeta,
        };
        if (!started) {
          payload.homeTeamId = bonusForm.home || '';
          payload.homeTeam = bonusForm.home || '';
          payload.awayTeamId = bonusForm.away || '';
          payload.awayTeam = bonusForm.away || '';
        }
        if (!snap.exists()) {
          Object.assign(payload, {
            status: 'مجدولة',
            timerStatus: 'idle',
            accumulatedSeconds: 0,
            homeScore: 0,
            awayScore: 0,
            events: [],
          });
        }
        tx.set(ref, payload, { merge: true });
      });
      await publishSnapshotSections(['matches']);
      setBonusDraft(null);
      setFeedback({ type: 'success', text: 'تم حفظ ومزامنة مباراة البونص الاستعراضية بنجاح.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'تعذّر حفظ مباراة البونص الاستعراضية.' });
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleDeleteBonusMatch = async () => {
    if (!bonusMatch) return;
    if (!window.confirm('هل أنت متأكد من إزالة مباراة البونص الاستعراضية؟')) return;
    setSavingSpecial(true);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'matches', String(bonusMatch.id)));
      await publishSnapshotSections(['matches']);
      setBonusDraft(null);
      setFeedback({ type: 'success', text: 'تمت إزالة مباراة البونص الاستعراضية.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'تعذّر إزالة مباراة البونص.' });
    } finally {
      setSavingSpecial(false);
    }
  };

  const tpStarted = Boolean(
    thirdPlaceMatch?.status && !['مجدولة', 'قادمة', 'scheduled'].includes(thirdPlaceMatch.status)
  );
  const bonusStarted = Boolean(
    bonusMatch?.status && !['مجدولة', 'قادمة', 'scheduled'].includes(bonusMatch.status)
  );

  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-display font-extrabold tracking-widest uppercase text-fanta-orange">
          KNOCKOUT TREE
        </span>
        <h1 className="font-display font-extrabold text-3xl text-ops-ink leading-tight">
          إدارة دور الإقصائيات
        </h1>
      </div>

      {/* Warning Banner if Knockout Mode is OFF */}
      {!enableKnockout && (
        <div className="glass-card glass-alert-amber rounded-2xl bg-amber-50 border-2 border-amber-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-amber-900">
            <AlertTriangle size={20} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
            <div>
              <div className="font-display font-extrabold text-sm">
                دور الإقصائيات مُعطّل حالياً للجمهور
              </div>
              <p className="text-xs font-semibold text-amber-800 mt-0.5">
                لن يرى المشجعون تبويب الإقصائيات حتى تقوم بتفعيله من لوحة العمليات أو بالضغط هنا.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEnableKnockoutNow}
            className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-display font-bold text-xs shrink-0 cursor-pointer"
          >
            تفعيل الإقصائيات الآن
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
              : 'bg-red-50 border border-red-300 text-red-700'
          }`}
        >
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Size Config */}
      <section className="glass-card rounded-3xl bg-ops-surface border-2 border-ops-border p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex-1">
          <label htmlFor="bracket-size" className="block text-xs font-bold text-ops-ink mb-1.5">
            حجم الشجرة (عدد الفرق المتأهلة)
          </label>
          <select
            id="bracket-size"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="w-full h-12 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-bold text-ops-ink"
          >
            <option value={4}>4 فرق (نصف النهائي + النهائي)</option>
            <option value={8}>8 فرق (من ربع النهائي)</option>
            <option value={16}>16 فريقاً (من دور الـ 16)</option>
          </select>
        </div>
        <button
          type="button"
          onClick={handleSaveSize}
          className="min-h-[48px] px-6 rounded-xl bg-fanta-orange hover:bg-fanta-orange-deep text-arena-bg font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <GitBranch size={17} aria-hidden="true" />
          <span>حفظ حجم الشجرة</span>
        </button>
      </section>

      {/* Main Knockout Matchup Slots (Official Teams Only) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {BRACKET_SLOTS[size].map((slotId) => (
          <div
            key={slotId}
            className="glass-card rounded-2xl bg-ops-surface border-2 border-ops-border p-4 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-ops-border">
              <h2 className="font-display font-extrabold text-base text-ops-ink">
                {SLOT_NAMES[slotId]}
              </h2>
              <span className="text-xs font-bold text-ops-muted num-tabular">{slotId}</span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-bold text-ops-muted mb-1">المستضيف</label>
                <select
                  value={slotTeams(slotId).home}
                  onChange={(e) =>
                    setBracketState((prev) => ({
                      ...prev,
                      [slotId]: { ...prev[slotId], home: e.target.value },
                    }))
                  }
                  className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink"
                >
                  <option value="">يُحدد لاحقاً</option>
                  {officialTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.nameAr}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-ops-muted mb-1">الضيف</label>
                <select
                  value={slotTeams(slotId).away}
                  onChange={(e) =>
                    setBracketState((prev) => ({
                      ...prev,
                      [slotId]: { ...prev[slotId], away: e.target.value },
                    }))
                  }
                  className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink"
                >
                  <option value="">يُحدد لاحقاً</option>
                  {officialTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.nameAr}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => handleSaveSlot(slotId)}
                className="w-full min-h-[44px] rounded-xl bg-ops-ink hover:bg-ops-ink/90 text-arena-bg font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save size={15} aria-hidden="true" />
                <span>حفظ المواجهة</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Special Matches: Third-Place Playoff & Bonus Exhibition Match */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
        {/* 1. Third-Place Playoff Card */}
        <section className="glass-card rounded-3xl bg-ops-surface border-2 border-fanta-amber/50 p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-ops-border">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-fanta-amber/15 text-fanta-amber flex items-center justify-center shrink-0">
                <Medal size={20} strokeWidth={2.4} aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-lg text-ops-ink">
                  مباراة تحديد المركز الثالث والرابع
                </h2>
                <p className="text-xs font-semibold text-ops-muted">
                  تُربط تلقائياً بخاسري نصف النهائي 1 و2 مع إمكانية التعديل اليدوي. تُحتسب أهدافها في الهدافين.
                </p>
              </div>
            </div>
            {thirdPlaceMatch && (
              <button
                type="button"
                disabled={savingSpecial}
                onClick={handleDeleteThirdPlace}
                aria-label="إزالة مباراة المركز الثالث والرابع"
                className="w-10 h-10 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 flex items-center justify-center text-red-700 cursor-pointer shrink-0"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>

          {(sf1Loser || sf2Loser) && (
            <div className="rounded-xl bg-ops-bg border border-ops-border px-3 py-2 text-xs font-semibold text-ops-muted flex flex-wrap items-center justify-between gap-2">
              <span>
                خاسرا نصف النهائي المرصودان:{' '}
                <strong className="text-ops-ink">{getTeam(sf1Loser)?.nameAr || 'خاسر 1 (لم ينتهِ)'}</strong>
                {' × '}
                <strong className="text-ops-ink">{getTeam(sf2Loser)?.nameAr || 'خاسر 2 (لم ينتهِ)'}</strong>
              </span>
              {!tpStarted && (
                <button
                  type="button"
                  onClick={() => setTpDraft({ ...thirdPlaceForm, home: sf1Loser || '', away: sf2Loser || '' })}
                  className="text-fanta-orange font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>تعبئة تلقائية</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tp-home" className="block text-xs font-bold text-ops-muted mb-1">
                الطرف الأول (خاسر نصف النهائي 1)
              </label>
              <select
                id="tp-home"
                disabled={tpStarted}
                value={thirdPlaceForm.home}
                onChange={(e) => setTpDraft({ ...thirdPlaceForm, home: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink disabled:opacity-60"
              >
                <option value="">خاسر نصف النهائي 1 (تلقائي)</option>
                {officialTeams.map((t) => (
                  <option key={t.id} value={t.id}>{t.nameAr}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tp-away" className="block text-xs font-bold text-ops-muted mb-1">
                الطرف الثاني (خاسر نصف النهائي 2)
              </label>
              <select
                id="tp-away"
                disabled={tpStarted}
                value={thirdPlaceForm.away}
                onChange={(e) => setTpDraft({ ...thirdPlaceForm, away: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink disabled:opacity-60"
              >
                <option value="">خاسر نصف النهائي 2 (تلقائي)</option>
                {officialTeams.map((t) => (
                  <option key={t.id} value={t.id}>{t.nameAr}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tp-datetime" className="block text-xs font-bold text-ops-muted mb-1">
                تاريخ ووقت الانطلاق (القاهرة)
              </label>
              <input
                id="tp-datetime"
                type="datetime-local"
                value={thirdPlaceForm.scheduledLocal}
                onChange={(e) => setTpDraft({ ...thirdPlaceForm, scheduledLocal: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink num-tabular"
              />
            </div>

            <div>
              <label htmlFor="tp-pitch" className="block text-xs font-bold text-ops-muted mb-1">
                الملعب
              </label>
              <input
                id="tp-pitch"
                value={thirdPlaceForm.pitch}
                onChange={(e) => setTpDraft({ ...thirdPlaceForm, pitch: e.target.value })}
                placeholder="الملعب الرئيسي"
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={savingSpecial}
            onClick={handleSaveThirdPlace}
            className="w-full min-h-[46px] rounded-xl bg-fanta-amber hover:brightness-105 text-arena-bg font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save size={16} aria-hidden="true" />
            <span>{thirdPlaceMatch ? 'تحديث مباراة المركز الثالث والرابع' : 'إنشاء وجدولة مباراة المركز الثالث والرابع'}</span>
          </button>
        </section>

        {/* 2. Bonus Exhibition Match Card */}
        <section className="glass-card rounded-3xl bg-ops-surface border-2 border-fanta-orange/60 p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-ops-border">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-fanta-orange/15 text-fanta-orange flex items-center justify-center shrink-0">
                <Star size={20} strokeWidth={2.4} aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-lg text-ops-ink">
                  مباراة البونص الاستعراضية
                </h2>
                <p className="text-xs font-semibold text-ops-muted">
                  بطل الدوري × الخدام المنظمين — معزولة تماماً عن الترتيب والهدافين والعقوبات، وتعمل بالكامل في شاشة الحكم والبث.
                </p>
              </div>
            </div>
            {bonusMatch && (
              <button
                type="button"
                disabled={savingSpecial}
                onClick={handleDeleteBonusMatch}
                aria-label="إزالة مباراة البونص الاستعراضية"
                className="w-10 h-10 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 flex items-center justify-center text-red-700 cursor-pointer shrink-0"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>

          {(championId || defaultExhibitionId) && (
            <div className="rounded-xl bg-ops-bg border border-ops-border px-3 py-2 text-xs font-semibold text-ops-muted flex flex-wrap items-center justify-between gap-2">
              <span>
                الاقتراح التلقائي:{' '}
                <strong className="text-ops-ink">{getTeam(championId)?.nameAr || 'بطل الدوري (لم يُحسم)'}</strong>
                {' × '}
                <strong className="text-ops-ink">{getTeam(defaultExhibitionId)?.nameAr || 'أضف فريقاً شرفياً من الفرق'}</strong>
              </span>
              {!bonusStarted && (
                <button
                  type="button"
                  onClick={() => setBonusDraft({ ...bonusForm, home: championId || '', away: defaultExhibitionId || '' })}
                  className="text-fanta-orange font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>تعبئة تلقائية</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bonus-home" className="block text-xs font-bold text-ops-muted mb-1">
                الطرف الأول (بطل الدوري)
              </label>
              <select
                id="bonus-home"
                disabled={bonusStarted}
                value={bonusForm.home}
                onChange={(e) => setBonusDraft({ ...bonusForm, home: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink disabled:opacity-60"
              >
                <option value="">بطل الدوري (تلقائي بعد النهائي)</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nameAr}{t.isExhibition ? ' (فريق شرفي)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bonus-away" className="block text-xs font-bold text-ops-muted mb-1">
                الطرف الثاني (الخدام المنظمين)
              </label>
              <select
                id="bonus-away"
                disabled={bonusStarted}
                value={bonusForm.away}
                onChange={(e) => setBonusDraft({ ...bonusForm, away: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink disabled:opacity-60"
              >
                <option value="">اختر الفريق الشرفي (أو أي فريق)</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nameAr}{t.isExhibition ? ' ⭐ فريق شرفي' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bonus-datetime" className="block text-xs font-bold text-ops-muted mb-1">
                تاريخ ووقت الانطلاق (القاهرة)
              </label>
              <input
                id="bonus-datetime"
                type="datetime-local"
                value={bonusForm.scheduledLocal}
                onChange={(e) => setBonusDraft({ ...bonusForm, scheduledLocal: e.target.value })}
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink num-tabular"
              />
            </div>

            <div>
              <label htmlFor="bonus-pitch" className="block text-xs font-bold text-ops-muted mb-1">
                الملعب
              </label>
              <input
                id="bonus-pitch"
                value={bonusForm.pitch}
                onChange={(e) => setBonusDraft({ ...bonusForm, pitch: e.target.value })}
                placeholder="الملعب الرئيسي"
                className="w-full h-11 px-3 rounded-xl border-2 border-ops-border bg-ops-bg font-semibold text-sm text-ops-ink"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={savingSpecial}
            onClick={handleSaveBonusMatch}
            className="w-full min-h-[46px] rounded-xl bg-fanta-orange hover:bg-fanta-orange-deep text-arena-bg font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save size={16} aria-hidden="true" />
            <span>{bonusMatch ? 'تحديث مباراة البونص الاستعراضية' : 'إنشاء وجدولة مباراة البونص الاستعراضية'}</span>
          </button>
        </section>
      </div>
    </div>
  );
}
