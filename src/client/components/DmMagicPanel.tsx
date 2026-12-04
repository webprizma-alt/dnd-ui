import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Moon,
  PackagePlus,
  Plus,
  Search,
  Sparkles,
  Sun,
  Unlock,
  Wand2,
  X,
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

interface DmMagicPanelProps {
  player: PlayerCharacter;
  catalogs: GameCatalogs;
  isInCombat: boolean;
  send: (msg: ClientMessage) => void;
  onSelectSpellOverlay?: (spellId: string) => void;
}

export function DmMagicPanel({
  player,
  catalogs,
  isInCombat,
  send,
  onSelectSpellOverlay,
}: DmMagicPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [slotChoiceBySpell, setSlotChoiceBySpell] = useState<Record<string, string>>({});
  const [advanceClockOnRest, setAdvanceClockOnRest] = useState(true);
  const [advanceClockOnRitual, setAdvanceClockOnRitual] = useState(true);
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [search, setSearch] = useState('');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryDraft, setRecoveryDraft] = useState<Record<number, number>>({});
  const [bonusPickerOpen, setBonusPickerOpen] = useState(false);
  const [bonusSearch, setBonusSearch] = useState('');

  const profile = useMemo(() => getHeroSpellcastingProfile(player), [player]);
  const sc = useMemo(() => normalizePlayerSpellcasting(player.spellcasting), [player.spellcasting]);
  const spells = catalogs.spells ?? [];
  const spellMap = useMemo(() => new Map(spells.map((s) => [s.id, s])), [spells]);
  const abilityMap = useMemo(
    () => new Map(catalogs.abilities.map((a) => [a.id, a])),
    [catalogs.abilities]
  );

  const profBonus =
    DEFAULT_PROFICIENCY_BONUS_BY_LEVEL[Math.max(1, Math.min(20, player.level || 1))] ?? 2;
  const abilityScore = player.abilities?.[profile.abilityId] ?? 10;
  const abilityMod = getAbilityModifier(abilityScore, catalogs.abilityModifiers);
  const spellSaveDc = 8 + profBonus + abilityMod;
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

  const heroSpellList = useMemo(() => {
    if (showAllCatalog) {
      const q = search.trim().toLowerCase();
      return spells
        .filter((s) => !q || `${s.name} ${s.nameEn || ''}`.toLowerCase().includes(q))
        .slice(0, 40);
    }
    const ids = new Set<string>();
    for (const id of sc.cantripIds) ids.add(id);
    for (const e of alwaysPreparedEntries) ids.add(e.spellId);
    for (const id of sc.preparedSpellIds) ids.add(id);
    if (profile.requiresSpellbook) {
      for (const id of sc.spellbookIds) {
        const sp = spellMap.get(id);
        if (sp?.ritual) ids.add(id);
      }
    }
    const q = search.trim().toLowerCase();
    const list: SpellRef[] = [];
    for (const id of ids) {
      const sp = spellMap.get(id);
      if (sp && (!q || `${sp.name} ${sp.nameEn || ''}`.toLowerCase().includes(q))) {
        list.push(sp);
      }
    }
    return list.sort((a, b) =>
      a.level !== b.level ? a.level - b.level : a.name.localeCompare(b.name, 'ru')
    );
  }, [showAllCatalog, search, spells, sc, alwaysPreparedEntries, profile.requiresSpellbook, spellMap]);

  const slotCircles = Object.keys(profile.maxSlotsByLevel)
    .map(Number)
    .filter((k) => (profile.maxSlotsByLevel[k] ?? 0) > 0)
    .sort((a, b) => a - b);

  const recoverySum = Object.entries(recoveryDraft).reduce(
    (sum, [lvl, cnt]) => sum + Number(lvl) * (cnt || 0),
    0
  );

  const handleCast = (sp: SpellRef, ev: ReturnType<typeof evaluateSpellCast>, force = false) => {
    const rawChoice = slotChoiceBySpell[sp.id];
    if (rawChoice === 'ritual') {
      send({
        type: 'dm:castSpell',
        playerId: player.id,
        spellId: sp.id,
        asRitual: true,
        advanceClockForRitual: advanceClockOnRitual,
        force,
      });
      return;
    }
    if (rawChoice === 'pact') {
      send({
        type: 'dm:castSpell',
        playerId: player.id,
        spellId: sp.id,
        usePactSlot: true,
        force,
      });
      return;
    }
    const slotLevel = rawChoice
      ? Number(rawChoice)
      : ev.availableSlotLevels[0] ?? sp.level;
    send({
      type: 'dm:castSpell',
      playerId: player.id,
      spellId: sp.id,
      slotLevel: sp.level === 0 ? 0 : slotLevel,
      usePactSlot:
        !rawChoice && ev.availableSlotLevels.length === 0 && ev.canUsePactSlot ? true : undefined,
      force,
    });
  };

  return (
    <div className="space-y-3">
      {/* Concentration Alert */}
      {(sc.activeConcentration || sc.pendingConcentrationCheck) && (
        <div
          className={`p-3 rounded-xl border space-y-2 ${
            sc.pendingConcentrationCheck
              ? 'bg-rose-950/50 border-rose-500/60'
              : 'bg-amber-950/25 border-amber-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" />
              Концентрация: «{sc.activeConcentration?.spellName || sc.pendingConcentrationCheck?.spellName}»
            </div>
            {!sc.pendingConcentrationCheck && (
              <button
                type="button"
                onClick={() =>
                  send({ type: 'dm:resolveConcentration', playerId: player.id, outcome: 'drop' })
                }
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-600 text-[11px] text-slate-200"
              >
                Снять
              </button>
            )}
          </div>
          {sc.pendingConcentrationCheck && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-rose-200">
                Урон {sc.pendingConcentrationCheck.damage} → Спас. Телосложения{' '}
                <strong className="font-mono text-white">
                  СЛ {sc.pendingConcentrationCheck.dc}
                </strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    send({
                      type: 'dm:resolveConcentration',
                      playerId: player.id,
                      outcome: 'maintain',
                    })
                  }
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium"
                >
                  Удержал
                </button>
                <button
                  type="button"
                  onClick={() =>
                    send({
                      type: 'dm:resolveConcentration',
                      playerId: player.id,
                      outcome: 'drop',
                    })
                  }
                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium"
                >
                  Потерял
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stats & Rest Bar */}
      <div className="p-3 rounded-xl bg-[#0B0F17] border border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            {profile.isSpellcaster ? (
              <span className="text-slate-200">
                <strong className="text-amber-300">{profile.sourceLabel}</strong> ·{' '}
                {profile.abilityShort} ({formatModifier(abilityMod)}) · СЛ{' '}
                <strong className="font-mono text-rose-300">{spellSaveDc}</strong> · Атака{' '}
                <strong className="font-mono text-sky-300">{formatModifier(spellAttackBonus)}</strong>
              </span>
            ) : (
              <span className="text-slate-400">Класс не владеет базовым сотворением заклинаний</span>
            )}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(sc.dmUnlockedPreparation)}
              onChange={(e) =>
                send({
                  type: 'dm:updatePlayerSpellcasting',
                  playerId: player.id,
                  patch: { dmUnlockedPreparation: e.target.checked },
                })
              }
              className="accent-amber-500"
            />
            <Unlock className="w-3 h-3 text-amber-400" />
            Свободная подготовка (ДМ)
          </label>
        </div>

        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Своб. рук: {freeHands}/2</span>
          <span className={focusInfo.owned ? 'text-emerald-400' : 'text-slate-500'}>
            Фокусировка ({profile.focusLabel}): {focusInfo.equipped ? 'в руке' : focusInfo.owned ? 'в рюкзаке' : 'нет'}
          </span>
          {profile.requiresSpellbook && (
            <span className={hasSpellbook ? 'text-sky-300' : 'text-rose-400'}>
              Книга: {hasSpellbook ? `${sc.spellbookIds.length} зап.` : 'ОТСУТСТВУЕТ'}
            </span>
          )}
          {unprofArmor && (
            <span className="text-rose-400">Доспех без владения: {unprofArmor.name}</span>
          )}
          {sc.slotSpellCastThisTurn && (
            <span className="text-amber-300">Ячейка в этот ход уже потрачена</span>
          )}
        </div>

        {/* Rest Actions */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() =>
              send({
                type: 'dm:triggerRest',
                restType: 'short',
                playerId: player.id,
                advanceClock: advanceClockOnRest,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
          >
            <Sun className="w-3 h-3 text-amber-300" />
            Короткий отдых
          </button>
          <button
            type="button"
            onClick={() =>
              send({
                type: 'dm:triggerRest',
                restType: 'long',
                playerId: player.id,
                advanceClock: advanceClockOnRest,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
          >
            <Moon className="w-3 h-3 text-indigo-300" />
            Долгий отдых
          </button>
          <button
            type="button"
            onClick={() =>
              send({
                type: 'dm:triggerRest',
                restType: 'long',
                playerId: 'all',
                advanceClock: advanceClockOnRest,
              })
            }
            className="px-2 py-1 rounded-lg bg-indigo-950/60 border border-indigo-500/30 hover:bg-indigo-900/60 text-[11px] text-indigo-200"
          >
            Долгий (вся группа)
          </button>
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 ml-auto cursor-pointer">
            <input
              type="checkbox"
              checked={advanceClockOnRest}
              onChange={(e) => setAdvanceClockOnRest(e.target.checked)}
              className="accent-amber-500"
            />
            +часы (+1ч/+8ч)
          </label>
        </div>
      </div>

      {/* Interactive Slot Tracker */}
      {(slotCircles.length > 0 || profile.isPactMagic) && (
        <div className="p-3 rounded-xl bg-[#0B0F17] border border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
              Ячейки (клик — потратить/вернуть)
            </span>
            {profile.hasArcaneRecovery && (
              <button
                type="button"
                disabled={Boolean(sc.arcaneRecoveryUsed)}
                onClick={() => {
                  setRecoveryDraft({});
                  setRecoveryOpen((v) => !v);
                }}
                className="text-[11px] text-sky-300 hover:text-sky-200 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                {sc.arcaneRecoveryUsed
                  ? 'Маг. восст. использовано'
                  : `Маг. восстановление (бюджет ${profile.arcaneRecoveryBudget})`}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {slotCircles.map((lvl) => {
              const max = profile.maxSlotsByLevel[lvl] ?? 0;
              const spent = Math.min(max, sc.spentSlotsByLevel[lvl] ?? 0);
              const avail = max - spent;
              return (
                <div
                  key={lvl}
                  className="px-2.5 py-1.5 rounded-lg bg-[#131A26] border border-slate-800 flex items-center gap-2"
                >
                  <span className="text-[11px] text-slate-400">{lvl} кр.</span>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: max }).map((_, idx) => {
                      const isAvailable = idx < avail;
                      return (
                        <button
                          key={idx}
                          type="button"
                          title={isAvailable ? 'Потратить ячейку' : 'Восстановить ячейку'}
                          onClick={() =>
                            send({
                              type: 'dm:setSpellSlotSpent',
                              playerId: player.id,
                              level: lvl,
                              spent: isAvailable ? spent + 1 : Math.max(0, spent - 1),
                            })
                          }
                          className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                            isAvailable
                              ? 'bg-amber-400 border-amber-300 hover:bg-amber-300'
                              : 'bg-transparent border-slate-600 hover:border-amber-400'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-mono text-slate-300">
                    {avail}/{max}
                  </span>
                </div>
              );
            })}

            {profile.isPactMagic && profile.pactSlotsMax > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[#131A26] border border-violet-500/40 flex items-center gap-2">
                <span className="text-[11px] text-violet-300">
                  Договор ({profile.pactSlotLevel} кр.)
                </span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: profile.pactSlotsMax }).map((_, idx) => {
                    const spent = sc.spentPactSlots ?? 0;
                    const avail = profile.pactSlotsMax - spent;
                    const isAvailable = idx < avail;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          send({
                            type: 'dm:setSpellSlotSpent',
                            playerId: player.id,
                            level: profile.pactSlotLevel,
                            spent: isAvailable ? spent + 1 : Math.max(0, spent - 1),
                            isPact: true,
                          })
                        }
                        className={`w-3.5 h-3.5 rounded-full border ${
                          isAvailable
                            ? 'bg-violet-400 border-violet-300'
                            : 'bg-transparent border-slate-600'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Wizard Arcane Recovery panel */}
          {recoveryOpen && profile.hasArcaneRecovery && !sc.arcaneRecoveryUsed && (
            <div className="p-2.5 rounded-lg bg-[#131A26] border border-sky-500/40 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-sky-200 font-medium">
                  Магическое восстановление (1–5 круги): {recoverySum} / {profile.arcaneRecoveryBudget} ур.
                </span>
                <button
                  type="button"
                  onClick={() => setRecoveryOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map((lvl) => {
                  const spent = sc.spentSlotsByLevel[lvl] ?? 0;
                  if (spent <= 0) return null;
                  const picked = recoveryDraft[lvl] ?? 0;
                  return (
                    <div
                      key={lvl}
                      className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#0B0F17] border border-slate-800"
                    >
                      <span className="text-slate-300">{lvl} кр.</span>
                      <button
                        type="button"
                        onClick={() =>
                          setRecoveryDraft((p) => ({ ...p, [lvl]: Math.max(0, (p[lvl] ?? 0) - 1) }))
                        }
                        className="px-1.5 rounded bg-slate-800 text-slate-200"
                      >
                        −
                      </button>
                      <span className="font-mono text-sky-300">{picked}/{spent}</span>
                      <button
                        type="button"
                        disabled={picked >= spent || recoverySum + lvl > profile.arcaneRecoveryBudget}
                        onClick={() =>
                          setRecoveryDraft((p) => ({ ...p, [lvl]: (p[lvl] ?? 0) + 1 }))
                        }
                        className="px-1.5 rounded bg-slate-800 text-slate-200 disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={recoverySum <= 0 || recoverySum > profile.arcaneRecoveryBudget}
                onClick={() => {
                  send({
                    type: 'dm:applyArcaneRecovery',
                    playerId: player.id,
                    recoverByLevel: recoveryDraft,
                  });
                  setRecoveryOpen(false);
                }}
                className="px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-40"
              >
                Восстановить выбранные
              </button>
            </div>
          )}
        </div>
      )}

      {/* Extra always-prepared spells (feats/items/DM) */}
      <div className="p-2.5 rounded-xl bg-[#0B0F17] border border-slate-800 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">
            Всегда подготовленные: {alwaysPreparedEntries.length}
          </span>
          <button
            type="button"
            onClick={() => setBonusPickerOpen((v) => !v)}
            className="text-[11px] text-amber-400 hover:text-amber-300 inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Бонусное заклинание (ДМ)
          </button>
        </div>
        {(sc.extraAlwaysPreparedIds ?? []).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(sc.extraAlwaysPreparedIds ?? []).map((id) => {
              const sp = spellMap.get(id);
              if (!sp) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/30 text-[11px] text-emerald-200"
                >
                  {sp.name}
                  <button
                    type="button"
                    onClick={() =>
                      send({
                        type: 'dm:updatePlayerSpellcasting',
                        playerId: player.id,
                        patch: {
                          extraAlwaysPreparedIds: (sc.extraAlwaysPreparedIds ?? []).filter(
                            (x) => x !== id
                          ),
                        },
                      })
                    }
                    className="text-emerald-400 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
        {bonusPickerOpen && (
          <div className="space-y-1.5 pt-1">
            <input
              type="text"
              value={bonusSearch}
              onChange={(e) => setBonusSearch(e.target.value)}
              placeholder="Найти заклинание для выдачи..."
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#131A26] border border-slate-800 text-xs text-slate-100"
            />
            {bonusSearch.trim().length >= 2 && (
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#131A26]">
                {spells
                  .filter((s) =>
                    `${s.name} ${s.nameEn || ''}`.toLowerCase().includes(bonusSearch.trim().toLowerCase())
                  )
                  .slice(0, 12)
                  .map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        const next = Array.from(
                          new Set([...(sc.extraAlwaysPreparedIds ?? []), s.id])
                        );
                        send({
                          type: 'dm:updatePlayerSpellcasting',
                          playerId: player.id,
                          patch: { extraAlwaysPreparedIds: next },
                        });
                        setBonusSearch('');
                      }}
                      className="w-full px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>{s.name}</span>
                      <span className="text-[11px] text-slate-500">
                        {s.level === 0 ? 'Заговор' : `${s.level} кр.`}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Spell List Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={showAllCatalog ? 'Поиск по всем 501 заклинаниям...' : 'Фильтр заклинаний героя...'}
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowAllCatalog((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
            showAllCatalog
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
              : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {showAllCatalog ? 'Все (справочник)' : 'Только героя'}
        </button>
      </div>

      {/* Spells Cards */}
      <div className="space-y-2">
        {heroSpellList.length === 0 ? (
          <div className="p-5 rounded-xl bg-[#0B0F17] border border-slate-800 text-center text-xs text-slate-500">
            <BookOpen className="w-5 h-5 mx-auto mb-1.5 opacity-50" />
            У героя пока нет выбранных заклинаний. Игрок может выбрать их на своём телефоне во вкладке «Магия».
          </div>
        ) : (
          heroSpellList.map((sp) => {
            const ev = evaluateSpellCast(player, sp, catalogs, {
              freeHands,
              wearingUnproficientArmor: Boolean(unprofArmor),
              unproficientArmorName: unprofArmor?.name ?? null,
              isInCombat,
            });
            const isExpanded = expandedId === sp.id;
            const saveAb = sp.saveAbilityId ? abilityMap.get(sp.saveAbilityId)?.shortName : null;
            const rawChoice = slotChoiceBySpell[sp.id];
            const effectiveSlotLevel =
              rawChoice === 'ritual'
                ? sp.level
                : rawChoice === 'pact'
                  ? profile.pactSlotLevel
                  : rawChoice
                    ? Number(rawChoice)
                    : ev.availableSlotLevels[0] ?? (ev.canUsePactSlot ? profile.pactSlotLevel : sp.level);
            const scaledDice = computeScaledSpellDice(sp, effectiveSlotLevel, player.level);
            const aoeShort = formatSpellAoeShort(sp);
            const metaParts = [
              sp.level === 0 ? 'Заговор' : `${sp.level}-й круг`,
              sp.school,
              sp.castingTimeText,
              sp.rangeText,
              aoeShort || null,
              formatSpellComponentsShort(sp),
              sp.concentration ? 'Конц.' : null,
              sp.ritual ? 'Ритуал' : null,
            ].filter(Boolean);

            const isRitualMode = rawChoice === 'ritual';
            const canCastSelected = isRitualMode ? ev.canCastAsRitual : ev.canCastWithSlotOrFree;

            return (
              <div
                key={sp.id}
                className={`rounded-xl bg-[#0B0F17] border overflow-hidden ${
                  ev.canCastAnyWay ? 'border-slate-800' : 'border-rose-500/35'
                }`}
              >
                <div className="p-2.5 flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : sp.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ev.canCastAnyWay ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-slate-100">{sp.name}</span>
                      {scaledDice.dice && (
                        <span className="text-[11px] font-mono text-amber-300">
                          {scaledDice.dice}
                          {sp.isHealing ? ' исц.' : sp.damageType ? ` ${sp.damageType.toLowerCase()}` : ''}
                        </span>
                      )}
                      {saveAb && (
                        <span className="text-[11px] font-mono text-rose-300">
                          Спас. {saveAb} СЛ {spellSaveDc}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {metaParts.join(' · ')}
                    </div>
                    {ev.blockers.length > 0 && (
                      <div className="text-[11px] text-rose-300 mt-0.5">
                        {ev.blockers[0]}
                      </div>
                    )}
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {onSelectSpellOverlay && (sp.rangeFt !== null || sp.aoeShape) && (
                      <button
                        type="button"
                        onClick={() => onSelectSpellOverlay(`spell:${sp.id}`)}
                        title="Показать дистанцию / AoE на тактической карте"
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300"
                      >
                        Карта
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : sp.id)}
                      className="p-1 text-slate-500 hover:text-slate-200"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5 text-xs">
                    {/* Eligibility details */}
                    {ev.blockers.length > 0 && (
                      <div className="p-2 rounded-lg bg-rose-950/35 border border-rose-500/30 text-rose-200 space-y-0.5 text-[11px]">
                        {ev.blockers.map((b, i) => (
                          <div key={i} className="flex items-start gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{b}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {ev.warnings.length > 0 && (
                      <div className="p-2 rounded-lg bg-amber-950/25 border border-amber-500/30 text-amber-200 space-y-0.5 text-[11px]">
                        {ev.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}

                    {/* Strict M components + 1-click grant */}
                    {sp.componentM && ev.materialChecks.length > 0 && (
                      <div className="p-2 rounded-lg bg-[#131A26] border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400 font-medium">
                            М-компоненты (строгая проверка):
                          </span>
                          {ev.missingMaterials.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                send({
                                  type: 'dm:grantMissingSpellComponents',
                                  playerId: player.id,
                                  spellId: sp.id,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 hover:bg-amber-500/30 text-[11px] text-amber-200"
                            >
                              <PackagePlus className="w-3 h-3" />
                              Выдать недостающие ({ev.missingMaterials.length})
                            </button>
                          )}
                        </div>
                        {ev.materialChecks.map((mc, i) => (
                          <div
                            key={i}
                            className={`text-[11px] flex items-center gap-1.5 ${
                              mc.satisfied ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {mc.satisfied ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : (
                              <XCircle className="w-3 h-3 shrink-0" />
                            )}
                            <span>
                              {mc.component.name}
                              {mc.component.costGp ? ` (${mc.component.costGp} зм)` : ''}
                              {mc.component.consumed ? ' [расходуется]' : ''}
                              {mc.matchedItemName ? ` → «${mc.matchedItemName}»` : ' — отсутствует'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Cast controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {sp.level > 0 && (
                        <select
                          value={
                            rawChoice ??
                            (ev.availableSlotLevels[0]
                              ? String(ev.availableSlotLevels[0])
                              : ev.canUsePactSlot
                                ? 'pact'
                                : ev.canCastAsRitual
                                  ? 'ritual'
                                  : String(sp.level))
                          }
                          onChange={(e) =>
                            setSlotChoiceBySpell((prev) => ({ ...prev, [sp.id]: e.target.value }))
                          }
                          className="px-2 py-1.5 rounded-lg bg-[#131A26] border border-slate-700 text-xs text-slate-200"
                        >
                          {ev.availableSlotLevels.map((lvl) => (
                            <option key={lvl} value={String(lvl)}>
                              Ячейка {lvl}-го круга{lvl > sp.level ? ' (усиление)' : ''}
                            </option>
                          ))}
                          {ev.availableSlotLevels.length === 0 && (
                            <option value={String(sp.level)}>
                              {sp.level}-й круг (нет свободных)
                            </option>
                          )}
                          {ev.canUsePactSlot && (
                            <option value="pact">
                              Ячейка договора ({profile.pactSlotLevel}-й кр.)
                            </option>
                          )}
                          {sp.ritual && (
                            <option value="ritual">Ритуал (+10 мин, без ячейки)</option>
                          )}
                        </select>
                      )}

                      {isRitualMode && (
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={advanceClockOnRitual}
                            onChange={(e) => setAdvanceClockOnRitual(e.target.checked)}
                            className="accent-amber-500"
                          />
                          +10 мин часам
                        </label>
                      )}

                      <button
                        type="button"
                        disabled={!canCastSelected}
                        onClick={() => handleCast(sp, ev, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-semibold"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        Сотворить
                      </button>

                      {!canCastSelected && (
                        <button
                          type="button"
                          onClick={() => handleCast(sp, ev, true)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/40 hover:bg-rose-900/60 text-rose-200 text-[11px] font-medium"
                        >
                          Принудительно (ДМ)
                        </button>
                      )}
                    </div>

                    {/* Full DM Description */}
                    <p className="text-slate-200 whitespace-pre-line leading-relaxed pt-1">
                      {sp.dmDescription}
                    </p>
                    {(sp.upcastText || sp.cantripScalingText) && (
                      <div className="text-slate-400 text-[11px]">
                        <span className="text-amber-300">
                          {sp.level === 0 ? 'Улучшение: ' : 'На более высоких кругах: '}
                        </span>
                        {sp.level === 0 ? sp.cantripScalingText : sp.upcastText}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
