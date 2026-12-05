import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Lock,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  computeEquippedHandsUsage,
  DEFAULT_PROFICIENCY_BONUS_BY_LEVEL,
  findUnproficientEquippedArmor,
  formatModifier,
  getAbilityModifier,
} from '../../shared/catalogDefaults';
import {
  computeScaledSpellDice,
  evaluateSpellCast,
  findHeroSpellcastingFocus,
  formatSpellAoeShort,
  formatSpellComponentsShort,
  getHeroSpellcastingProfile,
  hasHeroSpellbookInInventory,
  normalizePlayerSpellcasting,
  resolveAlwaysPreparedSpells,
} from '../../shared/spellcastingRules';
import type {
  ClientMessage,
  GameCatalogs,
  PlayerCharacter,
  SpellRef,
} from '../../shared/types';

interface PlayerMagicTabProps {
  player: PlayerCharacter;
  catalogs: GameCatalogs;
  isInCombat: boolean;
  send: (msg: ClientMessage) => void;
}

type MagicSubView = 'combat' | 'prepare' | 'spellbook';

export function PlayerMagicTab({
  player,
  catalogs,
  isInCombat,
  send,
}: PlayerMagicTabProps) {
  const [subView, setSubView] = useState<MagicSubView>('combat');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedPickerId, setExpandedPickerId] = useState<string | null>(null);
  const [bookSort, setBookSort] = useState<'school' | 'level' | 'name'>('school');
  const [previewSlotBySpell, setPreviewSlotBySpell] = useState<Record<string, number>>({});
  const [prepSearch, setPrepSearch] = useState('');
  const [prepLevelFilter, setPrepLevelFilter] = useState<string>('all');

  const profile = useMemo(() => getHeroSpellcastingProfile(player), [player]);
  const sc = useMemo(() => normalizePlayerSpellcasting(player.spellcasting), [player.spellcasting]);
  const spells = catalogs.spells ?? [];
  const spellMap = useMemo(() => new Map(spells.map((s) => [s.id, s])), [spells]);

  const profBonus =
    DEFAULT_PROFICIENCY_BONUS_BY_LEVEL[Math.max(1, Math.min(20, player.level || 1))] ?? 2;
  const abilityScore = player.abilities?.[profile.abilityId] ?? 10;
  const abilityMod = getAbilityModifier(abilityScore, catalogs.abilityModifiers);
  const spellAttackBonus = profBonus + abilityMod;

  const hasSpellbook = useMemo(
    () => hasHeroSpellbookInInventory(player.inventory),
    [player.inventory]
  );
  const focusInfo = useMemo(
    () => findHeroSpellcastingFocus(player.inventory, profile.focusType, catalogs.gearItems),
    [player.inventory, profile.focusType, catalogs.gearItems]
  );
  const handsUsage = useMemo(
    () => computeEquippedHandsUsage(player.inventory, catalogs),
    [player.inventory, catalogs]
  );
  const freeHands = Math.max(0, 2 - handsUsage.usedHands);
  const unprofArmor = useMemo(
    () => findUnproficientEquippedArmor(player, catalogs),
    [player, catalogs]
  );

  const alwaysPreparedEntries = useMemo(
    () => resolveAlwaysPreparedSpells(player, catalogs),
    [player, catalogs]
  );
  const alwaysPreparedSet = useMemo(
    () => new Set(alwaysPreparedEntries.map((e) => e.spellId)),
    [alwaysPreparedEntries]
  );

  const maxAccessibleCircle = Math.max(
    profile.maxSlotCircle,
    profile.mysticArcanumCircles.length > 0 ? Math.max(...profile.mysticArcanumCircles) : 0
  );

  // Active combat spells (cantrips + always-prepared + prepared + wizard book rituals)
  const combatSpells = useMemo(() => {
    const ids = new Set<string>();
    for (const id of sc.cantripIds) ids.add(id);
    for (const e of alwaysPreparedEntries) ids.add(e.spellId);
    for (const id of sc.preparedSpellIds) ids.add(id);
    if (profile.canCastBookRituals && hasSpellbook) {
      for (const id of sc.spellbookIds) {
        const sp = spellMap.get(id);
        if (sp?.ritual) ids.add(id);
      }
    }
    const list: SpellRef[] = [];
    for (const id of ids) {
      const sp = spellMap.get(id);
      if (sp) list.push(sp);
    }
    return list.sort((a, b) =>
      a.level !== b.level ? a.level - b.level : a.name.localeCompare(b.name, 'ru')
    );
  }, [sc, alwaysPreparedEntries, profile.canCastBookRituals, hasSpellbook, spellMap]);

  // Eligible class spells for preparation / spellbook
  const allowedLists = useMemo(
    () => new Set(profile.allowedListClassIds),
    [profile.allowedListClassIds]
  );

  const classCantrips = useMemo(
    () =>
      spells
        .filter((s) => s.level === 0 && (sc.dmUnlockedPreparation || s.classIds.some((c) => allowedLists.has(c))))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [spells, allowedLists, sc.dmUnlockedPreparation]
  );

  const classLeveledSpells = useMemo(
    () =>
      spells
        .filter((s) => {
          if (s.level < 1 || s.level > 9) return false;
          if (sc.dmUnlockedPreparation) return true;
          if (s.level > Math.max(1, maxAccessibleCircle)) return false;
          return s.classIds.some((c) => allowedLists.has(c));
        })
        .sort((a, b) => (a.level !== b.level ? a.level - b.level : a.name.localeCompare(b.name, 'ru'))),
    [spells, allowedLists, maxAccessibleCircle, sc.dmUnlockedPreparation]
  );

  const preparableLeveledSpells = useMemo(() => {
    if (profile.requiresSpellbook && !sc.dmUnlockedPreparation) {
      const bookSet = new Set(sc.spellbookIds);
      return classLeveledSpells.filter((s) => bookSet.has(s.id));
    }
    return classLeveledSpells;
  }, [profile.requiresSpellbook, sc.dmUnlockedPreparation, sc.spellbookIds, classLeveledSpells]);

  const toggleCantrip = (id: string) => {
    const has = sc.cantripIds.includes(id);
    const next = has ? sc.cantripIds.filter((x) => x !== id) : [...sc.cantripIds, id];
    send({ type: 'player:updateSpellSelections', playerId: player.id, cantripIds: next });
  };

  const toggleBookSpell = (id: string) => {
    const has = sc.spellbookIds.includes(id);
    if (
      !has &&
      !sc.dmUnlockedPreparation &&
      profile.minSpellbookExpected > 0 &&
      sc.spellbookIds.length >= profile.minSpellbookExpected
    ) {
      return;
    }
    const next = has ? sc.spellbookIds.filter((x) => x !== id) : [...sc.spellbookIds, id];
    send({ type: 'player:updateSpellSelections', playerId: player.id, spellbookIds: next });
  };

  const togglePreparedSpell = (id: string) => {
    if (alwaysPreparedSet.has(id)) return;
    const has = sc.preparedSpellIds.includes(id);
    const next = has
      ? sc.preparedSpellIds.filter((x) => x !== id)
      : [...sc.preparedSpellIds, id];
    send({ type: 'player:updateSpellSelections', playerId: player.id, preparedSpellIds: next });
  };

  const filterList = (list: SpellRef[]) => {
    const q = prepSearch.trim().toLowerCase();
    return list.filter((sp) => {
      if (prepLevelFilter !== 'all' && sp.level !== Number(prepLevelFilter)) return false;
      if (q && !`${sp.name} ${sp.nameEn || ''} ${sp.school}`.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  const renderPickerDetails = (sp: SpellRef) => {
    const aoeShort = formatSpellAoeShort(sp);
    const safeDesc = (sp.playerDescription || '').trim();
    return (
      <div className="px-3.5 pb-3 pt-1 border-t border-slate-800/60 bg-[#0B0F17]/50 space-y-1.5 text-xs text-slate-300">
        <div className="text-[11px] text-slate-400">
          {[
            sp.level === 0 ? 'Заговор' : `${sp.level}-й круг`,
            sp.school,
            sp.castingTimeText,
            sp.rangeText,
            aoeShort,
            sp.durationText,
            `Комп.: ${formatSpellComponentsShort(sp)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {sp.damageDice && (
          <div className="text-[11px] font-mono text-amber-300">
            {sp.isHealing ? 'Исцеление: ' : 'Урон: '}
            {sp.damageDice}
            {!sp.isHealing && sp.damageType ? ` (${sp.damageType.toLowerCase()})` : ''}
          </div>
        )}
        {sp.componentM && sp.materialText && (
          <div className="text-[11px] text-amber-200/85">Материалы: {sp.materialText}</div>
        )}
        {safeDesc ? (
          <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">{safeDesc}</p>
        ) : (
          <p className="text-[11px] text-slate-500">Описание отсутствует.</p>
        )}
        {sp.level === 0 && sp.cantripScalingText && (
          <div className="text-[11px] text-slate-400">
            Усиление с уровнем: {sp.cantripScalingText}
          </div>
        )}
        {sp.level > 0 && sp.upcastText && (
          <div className="text-[11px] text-slate-400">На высоких кругах: {sp.upcastText}</div>
        )}
      </div>
    );
  };

  const slotCircles = Object.keys(profile.maxSlotsByLevel)
    .map(Number)
    .filter((k) => (profile.maxSlotsByLevel[k] ?? 0) > 0)
    .sort((a, b) => a - b);

  const swapMode = sc.preparationSwapMode ?? 'full';
  const swapLabel = sc.dmUnlockedPreparation
    ? 'Свободный выбор (разрешено ДМ)'
    : swapMode === 'full'
      ? 'Можно свободно менять подготовленные'
      : swapMode === 'one'
        ? `Можно заменить ${sc.preparationSwapsRemaining ?? 1} закл.`
        : 'Замена закрыта до отдыха/уровня (добавлять до лимита можно)';

  return (
    <div className="space-y-4 pb-6">
      {/* Header Summary */}
      <div className="p-4 rounded-2xl bg-[#131A26] border border-slate-800 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Магия
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {profile.isSpellcaster ? (
                <>
                  {profile.sourceLabel} · {profile.abilityName} ({formatModifier(abilityMod)}) · Атака{' '}
                  <span className="font-mono text-amber-300">1к20 {formatModifier(spellAttackBonus)}</span>
                </>
              ) : (
                'Дополнительные заклинания персонажа'
              )}
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-400">
            <div>Своб. рук: <span className="font-mono text-slate-200">{freeHands}/2</span></div>
            <div className={focusInfo.owned ? 'text-emerald-400' : 'text-slate-500'}>
              {focusInfo.equipped
                ? 'Фокус в руке'
                : focusInfo.owned
                  ? 'Фокус в рюкзаке'
                  : 'Нет фокусировки'}
            </div>
          </div>
        </div>

        {/* Wizard Spellbook status */}
        {profile.requiresSpellbook && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
              hasSpellbook
                ? 'bg-[#0B0F17] border-slate-800 text-slate-300'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0 text-amber-400" />
            {hasSpellbook ? (
              <span>
                Книга заклинаний в инвентаре · записей:{' '}
                <strong className="font-mono text-slate-100">{sc.spellbookIds.length}</strong>{' '}
                (базово {profile.minSpellbookExpected})
              </span>
            ) : (
              <span>
                Нет Книги заклинаний (3 фнт.)! Подготовка и ритуалы из книги заблокированы.
              </span>
            )}
          </div>
        )}

        {/* Unproficient armor warning */}
        {unprofArmor && (
          <div className="px-3 py-2 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Надет доспех без владения («{unprofArmor.name}») — сотворение заклинаний невозможно.
          </div>
        )}

        {/* 1-slot-per-turn warning */}
        {sc.slotSpellCastThisTurn && isInCombat && (
          <div className="px-3 py-2 rounded-xl bg-amber-950/30 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0" />
            В этот ход уже потрачена ячейка заклинания (правило D&amp;D 2024: 1 ячейка за ход).
          </div>
        )}

        {/* Spell Slots Grid */}
        {(slotCircles.length > 0 || profile.isPactMagic || profile.mysticArcanumCircles.length > 0) && (
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
              Ячейки заклинаний
            </div>
            {slotCircles.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {slotCircles.map((lvl) => {
                  const max = profile.maxSlotsByLevel[lvl] ?? 0;
                  const spent = Math.min(max, sc.spentSlotsByLevel[lvl] ?? 0);
                  const avail = max - spent;
                  return (
                    <div
                      key={lvl}
                      className="px-2.5 py-2 rounded-xl bg-[#0B0F17] border border-slate-800"
                    >
                      <div className="flex items-center justify-between text-[11px] mb-1.5">
                        <span className="text-slate-400">{lvl} круг</span>
                        <span
                          className={`font-mono font-semibold ${
                            avail > 0 ? 'text-amber-300' : 'text-slate-600'
                          }`}
                        >
                          {avail}/{max}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {Array.from({ length: max }).map((_, idx) => {
                          const isAvailable = idx < avail;
                          return (
                            <span
                              key={idx}
                              className={`w-2.5 h-2.5 rounded-full border ${
                                isAvailable
                                  ? 'bg-amber-400 border-amber-300'
                                  : 'bg-transparent border-slate-700'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {profile.isPactMagic && profile.pactSlotsMax > 0 && (
              <div className="px-3 py-2 rounded-xl bg-[#0B0F17] border border-violet-500/30 flex items-center justify-between">
                <div className="text-xs text-violet-200">
                  Магия договора ({profile.pactSlotLevel}-й круг)
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex gap-1">
                    {Array.from({ length: profile.pactSlotsMax }).map((_, idx) => {
                      const avail = profile.pactSlotsMax - (sc.spentPactSlots ?? 0);
                      return (
                        <span
                          key={idx}
                          className={`w-3 h-3 rounded-full border ${
                            idx < avail
                              ? 'bg-violet-400 border-violet-300'
                              : 'bg-transparent border-slate-700'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="text-xs font-mono text-violet-300">
                    {profile.pactSlotsMax - (sc.spentPactSlots ?? 0)}/{profile.pactSlotsMax}
                  </span>
                </div>
              </div>
            )}

            {profile.mysticArcanumCircles.length > 0 && (
              <div className="text-xs text-slate-400">
                Таинственный арканум:{' '}
                {profile.mysticArcanumCircles.map((c, i) => {
                  const spent = (sc.spentArcanumLevels ?? []).includes(c);
                  return (
                    <span key={c}>
                      {i > 0 && ' · '}
                      <span className={spent ? 'line-through text-slate-600' : 'text-violet-300 font-medium'}>
                        {c}-й круг
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Concentration Banner */}
      {sc.activeConcentration && (
        <div
          className={`p-3.5 rounded-2xl border space-y-1 ${
            sc.pendingConcentrationCheck
              ? 'bg-rose-950/50 border-rose-500/60'
              : 'bg-amber-950/30 border-amber-500/40'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            <Eye className="w-4 h-4 shrink-0" />
            Концентрация: «{sc.activeConcentration.spellName}»
            {sc.activeConcentration.durationText && (
              <span className="font-normal text-slate-400">
                · {sc.activeConcentration.durationText}
              </span>
            )}
          </div>
          {sc.pendingConcentrationCheck && (
            <div className="text-xs text-rose-200 font-medium">
              Получен урон {sc.pendingConcentrationCheck.damage} — нужен спасбросок Телосложения (ДМ отметит результат).
            </div>
          )}
        </div>
      )}

      {/* Sub-view Switcher */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#131A26] border border-slate-800">
        <button
          type="button"
          onClick={() => setSubView('combat')}
          className={`min-h-[44px] rounded-lg text-xs font-medium transition-colors ${
            subView === 'combat'
              ? 'bg-amber-500 text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          В бою ({combatSpells.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('prepare')}
          disabled={!profile.isSpellcaster && !sc.dmUnlockedPreparation}
          className={`min-h-[44px] rounded-lg text-xs font-medium transition-colors disabled:opacity-40 ${
            subView === 'prepare'
              ? 'bg-amber-500 text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          Подготовка ({sc.preparedSpellIds.length}/{profile.preparedLimit})
        </button>
        {profile.requiresSpellbook ? (
          <button
            type="button"
            onClick={() => setSubView('spellbook')}
            className={`min-h-[44px] rounded-lg text-xs font-medium transition-colors ${
              subView === 'spellbook'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Книга ({sc.spellbookIds.length}/{profile.minSpellbookExpected})
          </button>
        ) : (
          <div className="min-h-[44px] rounded-lg text-[11px] text-slate-500 flex items-center justify-center">
            Заговоры {sc.cantripIds.length}/{profile.cantripsLimit}
          </div>
        )}
      </div>

      {/* COMBAT SUB-VIEW */}
      {subView === 'combat' && (
        <div className="space-y-2.5">
          {combatSpells.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#131A26] border border-slate-800 text-center space-y-2">
              <Sparkles className="w-6 h-6 mx-auto text-slate-600" />
              <div className="text-sm text-slate-300">Нет подготовленных заклинаний</div>
              <div className="text-xs text-slate-500">
                {profile.requiresSpellbook
                  ? 'Сначала добавьте заклинания во вкладке «Книга», затем выберите их во вкладке «Подготовка».'
                  : 'Откройте вкладку «Подготовка», чтобы выбрать заговоры и заклинания.'}
              </div>
            </div>
          ) : (
            combatSpells.map((sp) => {
              const ev = evaluateSpellCast(player, sp, catalogs, {
                freeHands,
                wearingUnproficientArmor: Boolean(unprofArmor),
                unproficientArmorName: unprofArmor?.name ?? null,
                isInCombat,
              });
              const isExpanded = expandedId === sp.id;
              const previewSlot =
                previewSlotBySpell[sp.id] ??
                (ev.canUsePactSlot && ev.pactSlotLevel
                  ? ev.pactSlotLevel
                  : ev.availableSlotLevels[0] ?? sp.level);
              const scaledDice = computeScaledSpellDice(sp, previewSlot, player.level);
              const aoeShort = formatSpellAoeShort(sp);
              const alwaysEntry = alwaysPreparedEntries.find((e) => e.spellId === sp.id);

              const metaParts = [
                sp.level === 0 ? 'Заговор' : `${sp.level}-й круг`,
                sp.school,
                sp.castingTimeText,
                sp.rangeText,
                aoeShort || null,
                formatSpellComponentsShort(sp),
                sp.durationText,
              ].filter(Boolean);

              const upcastOptions = Array.from(
                new Set([
                  sp.level,
                  ...ev.availableSlotLevels,
                  ...(ev.canUsePactSlot && ev.pactSlotLevel ? [ev.pactSlotLevel] : []),
                ])
              )
                .filter((lvl) => lvl >= sp.level && lvl > 0)
                .sort((a, b) => a - b);

              return (
                <div
                  key={sp.id}
                  className={`rounded-2xl bg-[#131A26] border overflow-hidden ${
                    ev.canCastAnyWay ? 'border-slate-800' : 'border-rose-500/30 opacity-85'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : sp.id)}
                    className="w-full min-h-[56px] p-3.5 text-left flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {ev.canCastAnyWay ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <span className="text-sm font-semibold text-slate-100">{sp.name}</span>
                        {scaledDice.dice && (
                          <span className="text-xs font-mono text-amber-300">
                            {scaledDice.dice}
                            {sp.isHealing ? ' исц.' : sp.damageType ? ` ${sp.damageType.toLowerCase()}` : ''}
                          </span>
                        )}
                        {sp.resolutionKind === 'melee_attack' || sp.resolutionKind === 'ranged_attack' ? (
                          <span className="text-xs font-mono text-sky-300">
                            1к20 {formatModifier(spellAttackBonus)}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-400 mt-1 leading-snug">
                        {metaParts.join(' · ')}
                        {sp.concentration && ' · Концентрация'}
                        {sp.ritual && ' · Ритуал'}
                        {alwaysEntry && ` · Всегда (${alwaysEntry.source})`}
                        {ev.isBookRitualOnly && ' · Только ритуал из книги'}
                      </div>
                      {!ev.canCastAnyWay && ev.blockers.length > 0 && (
                        <div className="text-[11px] text-rose-300 mt-1">
                          Нельзя: {ev.blockers[0]}
                        </div>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/80 space-y-2.5 text-xs">
                      {/* Eligibility blockers & warnings */}
                      {ev.blockers.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-rose-950/35 border border-rose-500/30 space-y-1 text-rose-200">
                          {ev.blockers.map((b, i) => (
                            <div key={i}>• {b}</div>
                          ))}
                        </div>
                      )}
                      {ev.warnings.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30 space-y-1 text-amber-200">
                          {ev.warnings.map((w, i) => (
                            <div key={i}>• {w}</div>
                          ))}
                        </div>
                      )}

                      {/* Strict M components checklist */}
                      {sp.componentM && ev.materialChecks.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-[#0B0F17] border border-slate-800 space-y-1">
                          <div className="text-[11px] text-slate-400 font-medium">
                            Материальные компоненты (М):
                          </div>
                          {ev.materialChecks.map((mc, i) => (
                            <div
                              key={i}
                              className={`flex items-center gap-1.5 ${
                                mc.satisfied ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {mc.satisfied ? (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {mc.component.name}
                                {mc.component.costGp ? ` (${mc.component.costGp} зм)` : ''}
                                {mc.component.consumed ? ' [расходуется]' : ''}
                                {!mc.satisfied ? ' — нет в инвентаре' : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Upcast preview selector */}
                      {sp.level > 0 && upcastOptions.length > 1 && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] text-slate-400">Расчёт костей для круга:</span>
                          {upcastOptions.map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                setPreviewSlotBySpell((prev) => ({ ...prev, [sp.id]: lvl }))
                              }
                              className={`min-h-[34px] px-2.5 rounded-lg text-xs font-mono border ${
                                previewSlot === lvl
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Player-safe description ONLY (enemy saving throws stripped server-side) */}
                      <p className="text-slate-200 whitespace-pre-line leading-relaxed">
                        {sp.playerDescription}
                      </p>

                      {(sp.upcastText || sp.cantripScalingText) && (
                        <div className="text-slate-400 pt-1">
                          <span className="text-amber-300">
                            {sp.level === 0 ? 'Улучшение: ' : 'Усиление: '}
                          </span>
                          {sp.level === 0 ? sp.cantripScalingText : sp.upcastText}
                        </div>
                      )}

                      <div className="text-[11px] text-slate-500 pt-1">
                        Назовите заклинание Мастеру вслух — ДМ подтвердит сотворение и спишет ячейку.
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* PREPARE SUB-VIEW */}
      {subView === 'prepare' && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-[#131A26] border border-slate-800 text-xs text-slate-300 space-y-1">
            <div className="flex items-center justify-between">
              <span>
                Заговоры:{' '}
                <strong className="font-mono text-amber-300">
                  {sc.cantripIds.length}/{profile.cantripsLimit}
                </strong>
              </span>
              <span>
                Подготовлено:{' '}
                <strong className="font-mono text-amber-300">
                  {sc.preparedSpellIds.length}/{profile.preparedLimit}
                </strong>
              </span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              {swapMode === 'none' && !sc.dmUnlockedPreparation && (
                <Lock className="w-3 h-3 text-slate-500 shrink-0" />
              )}
              {swapLabel}
            </div>
          </div>

          {alwaysPreparedEntries.length > 0 && (
            <div className="p-3 rounded-xl bg-[#131A26] border border-slate-800 space-y-1.5">
              <div className="text-[11px] font-medium text-emerald-300">
                Всегда подготовлены (не занимают лимит):
              </div>
              <div className="text-xs text-slate-300 leading-relaxed">
                {alwaysPreparedEntries
                  .map((e) => {
                    const sp = spellMap.get(e.spellId);
                    return sp ? `${sp.name} (${e.source})` : null;
                  })
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          )}

          {/* Search & Level filter */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={prepSearch}
                onChange={(e) => setPrepSearch(e.target.value)}
                placeholder="Поиск заклинания..."
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#131A26] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <select
              value={prepLevelFilter}
              onChange={(e) => setPrepLevelFilter(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-[#131A26] border border-slate-800 text-xs text-slate-200"
            >
              <option value="all">Все</option>
              <option value="0">0</option>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9]
                .filter((l) => sc.dmUnlockedPreparation || l <= Math.max(1, maxAccessibleCircle))
                .map((l) => (
                  <option key={l} value={String(l)}>
                    {l} кр.
                  </option>
                ))}
            </select>
          </div>

          {/* Cantrips section */}
          {profile.cantripsLimit > 0 && (prepLevelFilter === 'all' || prepLevelFilter === '0') && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 px-1">
                Заговоры ({sc.cantripIds.length}/{profile.cantripsLimit})
              </div>
              <div className="divide-y divide-slate-800/80 rounded-2xl bg-[#131A26] border border-slate-800 overflow-hidden">
                {filterList(classCantrips).map((sp) => {
                  const selected = sc.cantripIds.includes(sp.id);
                  const blockedAdd =
                    !selected && !sc.dmUnlockedPreparation && sc.cantripIds.length >= profile.cantripsLimit;
                  const isExpanded = expandedPickerId === `cantrip:${sp.id}`;
                  return (
                    <div key={sp.id}>
                      <div className="flex items-stretch">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPickerId(isExpanded ? null : `cantrip:${sp.id}`)
                          }
                          className="flex-1 min-h-[48px] pl-3.5 pr-2 py-2.5 flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-100">{sp.name}</div>
                            <div className="text-[11px] text-slate-400">
                              {sp.school} · {sp.castingTimeText} · {sp.rangeText}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={blockedAdd}
                          onClick={() => toggleCantrip(sp.id)}
                          aria-label={selected ? 'Убрать заговор' : 'Выбрать заговор'}
                          className="min-w-[48px] min-h-[48px] px-3 flex items-center justify-center shrink-0 disabled:opacity-35"
                        >
                          <span
                            className={`w-6 h-6 rounded-md border flex items-center justify-center ${
                              selected
                                ? 'bg-amber-500 border-amber-400 text-slate-950'
                                : 'border-slate-700'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      </div>
                      {isExpanded && renderPickerDetails(sp)}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Leveled spells section */}
          {prepLevelFilter !== '0' && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 px-1">
                {profile.requiresSpellbook
                  ? `Заклинания из книги (${sc.preparedSpellIds.length}/${profile.preparedLimit})`
                  : `Заклинания класса (${sc.preparedSpellIds.length}/${profile.preparedLimit})`}
              </div>
              {profile.requiresSpellbook && !hasSpellbook && !sc.dmUnlockedPreparation ? (
                <div className="p-4 rounded-2xl bg-rose-950/30 border border-rose-500/40 text-xs text-rose-200">
                  Для подготовки заклинаний нужна Книга заклинаний (3 фнт.) в инвентаре.
                </div>
              ) : preparableLeveledSpells.length === 0 ? (
                <div className="p-4 rounded-2xl bg-[#131A26] border border-slate-800 text-xs text-slate-500 text-center">
                  {profile.requiresSpellbook
                    ? 'Книга заклинаний пуста. Сначала запишите заклинания во вкладке «Книга».'
                    : 'Нет доступных заклинаний на этом уровне.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 rounded-2xl bg-[#131A26] border border-slate-800 overflow-hidden">
                  {filterList(preparableLeveledSpells).map((sp) => {
                    const isAlways = alwaysPreparedSet.has(sp.id);
                    const selected = isAlways || sc.preparedSpellIds.includes(sp.id);
                    const blockedAdd =
                      !selected &&
                      !sc.dmUnlockedPreparation &&
                      sc.preparedSpellIds.length >= profile.preparedLimit;
                    const blockedRemove =
                      selected && !isAlways && !sc.dmUnlockedPreparation && swapMode === 'none';
                    const isExpanded = expandedPickerId === `prep:${sp.id}`;
                    return (
                      <div key={sp.id}>
                        <div className="flex items-stretch">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPickerId(isExpanded ? null : `prep:${sp.id}`)
                            }
                            className="flex-1 min-h-[48px] pl-3.5 pr-2 py-2.5 flex items-center justify-between gap-2 text-left"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-100">
                                {sp.name}
                                {isAlways && (
                                  <span className="text-[11px] text-emerald-400 ml-1.5">Всегда</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {sp.level}-й круг · {sp.school} · {formatSpellComponentsShort(sp)}
                                {sp.ritual ? ' · Ритуал' : ''}
                                {sp.concentration ? ' · Конц.' : ''}
                              </div>
                            </div>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isAlways || blockedAdd || blockedRemove}
                            onClick={() => togglePreparedSpell(sp.id)}
                            aria-label={selected ? 'Убрать из подготовленных' : 'Подготовить'}
                            className="min-w-[48px] min-h-[48px] px-3 flex items-center justify-center shrink-0 disabled:opacity-35"
                          >
                            <span
                              className={`w-6 h-6 rounded-md border flex items-center justify-center ${
                                isAlways
                                  ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                                  : selected
                                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                                    : 'border-slate-700'
                              }`}
                            >
                              {selected && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        </div>
                        {isExpanded && renderPickerDetails(sp)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* WIZARD SPELLBOOK SUB-VIEW */}
      {subView === 'spellbook' && profile.requiresSpellbook && (() => {
        const bookLimit = profile.minSpellbookExpected;
        const bookCount = sc.spellbookIds.length;
        const bookAtLimit = !sc.dmUnlockedPreparation && bookLimit > 0 && bookCount >= bookLimit;
        const bookFiltered = filterList(classLeveledSpells);

        const renderBookRow = (sp: SpellRef) => {
          const inBook = sc.spellbookIds.includes(sp.id);
          const blockedAdd = !inBook && bookAtLimit;
          const isExpanded = expandedPickerId === `book:${sp.id}`;
          return (
            <div key={sp.id}>
              <div className="flex items-stretch">
                <button
                  type="button"
                  onClick={() => setExpandedPickerId(isExpanded ? null : `book:${sp.id}`)}
                  className="flex-1 min-h-[48px] pl-3.5 pr-2 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100">{sp.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {sp.level}-й круг · {sp.school} · {formatSpellComponentsShort(sp)}
                      {sp.ritual ? ' · Ритуал' : ''}
                      {sp.concentration ? ' · Конц.' : ''}
                    </div>
                  </div>
                  {isExpanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={blockedAdd}
                  onClick={() => toggleBookSpell(sp.id)}
                  aria-label={inBook ? 'Убрать из книги' : 'Записать в книгу'}
                  className="min-w-[48px] min-h-[48px] px-3 flex items-center justify-center shrink-0 disabled:opacity-35"
                >
                  <span
                    className={`w-6 h-6 rounded-md border flex items-center justify-center ${
                      inBook
                        ? 'bg-sky-500 border-sky-400 text-slate-950'
                        : 'border-slate-700'
                    }`}
                  >
                    {inBook && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>
              </div>
              {isExpanded && renderPickerDetails(sp)}
            </div>
          );
        };

        const groupedBySchool: Array<{ school: string; items: SpellRef[] }> = [];
        if (bookSort === 'school') {
          const map = new Map<string, SpellRef[]>();
          for (const sp of bookFiltered) {
            const key = sp.school || 'Прочее';
            const arr = map.get(key) ?? [];
            arr.push(sp);
            map.set(key, arr);
          }
          for (const [school, items] of Array.from(map.entries()).sort((a, b) =>
            a[0].localeCompare(b[0], 'ru')
          )) {
            items.sort((a, b) =>
              a.level !== b.level ? a.level - b.level : a.name.localeCompare(b.name, 'ru')
            );
            groupedBySchool.push({ school, items });
          }
        }

        const flatSorted =
          bookSort === 'level'
            ? [...bookFiltered].sort((a, b) =>
                a.level !== b.level
                  ? a.level - b.level
                  : a.school !== b.school
                    ? a.school.localeCompare(b.school, 'ru')
                    : a.name.localeCompare(b.name, 'ru')
              )
            : [...bookFiltered].sort((a, b) => a.name.localeCompare(b.name, 'ru'));

        return (
          <div className="space-y-3">
            <div
              className={`p-3 rounded-xl border text-xs ${
                bookCount < bookLimit
                  ? 'bg-amber-950/20 border-amber-500/40 text-amber-100'
                  : 'bg-[#131A26] border-slate-800 text-slate-300'
              }`}
            >
              Записано в книге:{' '}
              <strong className="font-mono text-amber-300">
                {bookCount}/{bookLimit}
              </strong>{' '}
              для {player.level} ур. (6 на 1 ур., +2 за каждый новый уровень).{' '}
              {bookAtLimit && !sc.dmUnlockedPreparation ? (
                <span className="text-slate-400">
                  Лимит достигнут — свитки сверх лимита добавляет ДМ.
                </span>
              ) : bookCount < bookLimit ? (
                <span className="text-amber-300">
                  Осталось выбрать: {bookLimit - bookCount}.
                </span>
              ) : null}
              <div className="text-[11px] text-slate-400 mt-1">
                Нажмите на название, чтобы открыть описание; на галочку справа — чтобы записать в книгу.
              </div>
            </div>

            {!hasSpellbook && !sc.dmUnlockedPreparation ? (
              <div className="p-4 rounded-2xl bg-rose-950/30 border border-rose-500/40 text-xs text-rose-200">
                Книга заклинаний отсутствует в инвентаре.
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={prepSearch}
                      onChange={(e) => setPrepSearch(e.target.value)}
                      placeholder="Поиск заклинаний Волшебника..."
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#131A26] border border-slate-800 text-xs text-slate-100"
                    />
                  </div>
                  <select
                    value={prepLevelFilter}
                    onChange={(e) => setPrepLevelFilter(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-[#131A26] border border-slate-800 text-xs text-slate-200"
                  >
                    <option value="all">Все</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9]
                      .filter((l) => sc.dmUnlockedPreparation || l <= Math.max(1, maxAccessibleCircle))
                      .map((l) => (
                        <option key={l} value={String(l)}>
                          {l} кр.
                        </option>
                      ))}
                  </select>
                </div>

                {/* Sort switcher */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131A26] border border-slate-800 text-[11px]">
                  {(
                    [
                      ['school', 'По типу (школе)'],
                      ['level', 'По кругу'],
                      ['name', 'По алфавиту'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBookSort(key)}
                      className={`min-h-[36px] rounded-lg font-medium transition-colors ${
                        bookSort === key
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {bookFiltered.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#131A26] border border-slate-800 text-xs text-slate-500 text-center">
                    Заклинания не найдены.
                  </div>
                ) : bookSort === 'school' ? (
                  <div className="space-y-3">
                    {groupedBySchool.map(({ school, items }) => {
                      const inGroupCount = items.filter((s) => sc.spellbookIds.includes(s.id)).length;
                      return (
                        <div key={school} className="space-y-1">
                          <div className="text-[11px] uppercase tracking-wider text-slate-400 px-1 flex items-center justify-between">
                            <span>{school}</span>
                            <span className="font-mono text-slate-500">
                              {inGroupCount > 0 ? `${inGroupCount} в книге · ` : ''}
                              {items.length}
                            </span>
                          </div>
                          <div className="divide-y divide-slate-800/80 rounded-2xl bg-[#131A26] border border-slate-800 overflow-hidden">
                            {items.map(renderBookRow)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80 rounded-2xl bg-[#131A26] border border-slate-800 overflow-hidden">
                    {flatSorted.map(renderBookRow)}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
}
