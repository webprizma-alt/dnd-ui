import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Flame,
  Lock,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  computeHeroCombatModifiers,
  computeWeaponAttackBreakdown,
  evaluateFeatureUsage,
  FEATURE_ACTION_TYPE_LABELS,
  FEATURE_RECHARGE_LABELS,
  getHeroFeatureChoiceRequirements,
  getHeroTrackedResources,
  normalizePlayerFeatureState,
} from '../../shared/featureRules';
import type {
  ClassFeatureRef,
  ClientMessage,
  GameCatalogs,
  PlayerCharacter,
  SubclassFeatureRef,
} from '../../shared/types';

interface DmFeaturesPanelProps {
  player: PlayerCharacter;
  catalogs: GameCatalogs;
  send: (msg: ClientMessage) => void;
}

type FeatureFilter = 'all' | 'active' | 'passive';

function getAbMod(score: number | undefined): number {
  return Math.floor(((score ?? 10) - 10) / 2);
}

function getPb(level: number): number {
  return Math.ceil(Math.max(1, Math.min(20, level)) / 4) + 1;
}

export const DmFeaturesPanel: React.FC<DmFeaturesPanelProps> = ({
  player,
  catalogs,
  send,
}) => {
  const [filter, setFilter] = useState<FeatureFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [poolStep, setPoolStep] = useState<number>(5);

  const fs = useMemo(() => normalizePlayerFeatureState(player.featureState), [player.featureState]);
  const resources = useMemo(() => getHeroTrackedResources(player), [player]);
  const choiceGroups = useMemo(() => getHeroFeatureChoiceRequirements(player), [player]);
  const combatMods = useMemo(
    () => computeHeroCombatModifiers(player, catalogs),
    [player, catalogs]
  );

  const abilityById = useMemo(
    () => new Map(catalogs.abilities.map((a) => [a.id, a])),
    [catalogs.abilities]
  );
  const featById = useMemo(
    () => new Map((catalogs.feats ?? []).map((f) => [f.id, f])),
    [catalogs.feats]
  );
  const weaponById = useMemo(
    () => new Map((catalogs.weapons ?? []).map((w) => [w.id, w])),
    [catalogs.weapons]
  );
  const optionById = useMemo(
    () => new Map((catalogs.featureOptions ?? []).map((o) => [o.id, o])),
    [catalogs.featureOptions]
  );

  const equippedWeapons = useMemo(
    () => (player.inventory ?? []).filter((i) => i.equipped && i.category === 'weapon'),
    [player.inventory]
  );

  const heroFeatures = useMemo(() => {
    const classList: Array<{ item: ClassFeatureRef | SubclassFeatureRef; isSubclass: boolean }> =
      (catalogs.classFeatures ?? [])
        .filter((f) => f.classId === player.classId && f.level <= player.level)
        .map((item) => ({ item, isSubclass: false }));
    const subList: Array<{ item: ClassFeatureRef | SubclassFeatureRef; isSubclass: boolean }> =
      player.subclassId
        ? (catalogs.subclassFeatures ?? [])
            .filter((f) => f.subclassId === player.subclassId && f.level <= player.level)
            .map((item) => ({ item, isSubclass: true }))
        : [];
    return [...classList, ...subList].sort((a, b) => {
      if (a.item.level !== b.item.level) return a.item.level - b.item.level;
      if (a.isSubclass !== b.isSubclass) return a.isSubclass ? 1 : -1;
      return a.item.name.localeCompare(b.item.name, 'ru');
    });
  }, [catalogs.classFeatures, catalogs.subclassFeatures, player.classId, player.subclassId, player.level]);

  const evaluatedFeatures = useMemo(() => {
    return heroFeatures
      .map((entry) => ({
        ...entry,
        eval: evaluateFeatureUsage(player, entry.item, catalogs),
      }))
      .filter(({ eval: ev }) => {
        if (filter === 'all') return true;
        const isPassive = ev.meta.actionType === 'passive' && !ev.meta.resourceKey && !ev.meta.toggleKey;
        return filter === 'passive' ? isPassive : !isPassive;
      });
  }, [heroFeatures, player, catalogs, filter]);

  // Quick-reference options for Rogue Cunning Strikes, Barbarian Brutal Strikes, Battle Master Maneuvers, Sorcerer Metamagic
  const quickStrikes = useMemo(() => {
    const pb = getPb(player.level);
    const list: Array<{
      id: string;
      name: string;
      groupLabel: string;
      costText?: string;
      saveText?: string;
      resourceKey?: string;
      description: string;
    }> = [];

    if (player.classId === 'rogue' && player.level >= 5) {
      const dc = 8 + pb + getAbMod(player.abilities?.dex);
      for (const o of catalogs.featureOptions ?? []) {
        if (o.kind === 'cunning_strike' && (o.minLevel ?? 1) <= player.level) {
          const ab = o.saveAbilityId ? abilityById.get(o.saveAbilityId)?.shortName : undefined;
          list.push({
            id: o.id,
            name: o.name,
            groupLabel: 'Хитрый удар',
            costText: o.resourceCostLabel,
            saveText: ab ? `Спасбросок ${ab} СЛ ${dc} (8 + БМ + ЛОВ)` : undefined,
            description: o.dmDescription || o.description,
          });
        }
      }
    }

    if (player.classId === 'barbarian' && player.level >= 9) {
      for (const o of catalogs.featureOptions ?? []) {
        if (o.kind === 'brutal_strike' && (o.minLevel ?? 1) <= player.level) {
          list.push({
            id: o.id,
            name: o.name,
            groupLabel: 'Жестокий удар',
            costText: o.resourceCostLabel,
            description: o.dmDescription || o.description,
          });
        }
      }
    }

    const chosenManeuvers = fs.selectedOptionsByGroup['maneuvers'] ?? [];
    if (chosenManeuvers.length > 0) {
      const bestMod = Math.max(getAbMod(player.abilities?.str), getAbMod(player.abilities?.dex));
      const dc = 8 + pb + bestMod;
      for (const id of chosenManeuvers) {
        const o = optionById.get(id);
        if (!o) continue;
        const ab = o.saveAbilityId ? abilityById.get(o.saveAbilityId)?.shortName : undefined;
        list.push({
          id: o.id,
          name: o.name,
          groupLabel: 'Приём',
          costText: '1 кость превосходства',
          saveText: ab ? `Спасбросок ${ab} СЛ ${dc} (8 + БМ + СИЛ/ЛОВ)` : undefined,
          resourceKey: 'superiority_dice',
          description: o.dmDescription || o.description,
        });
      }
    }

    const chosenMetamagic = fs.selectedOptionsByGroup['metamagic'] ?? [];
    for (const id of chosenMetamagic) {
      const o = optionById.get(id);
      if (!o) continue;
      list.push({
        id: o.id,
        name: o.name,
        groupLabel: 'Метамагия',
        costText: o.resourceCostLabel,
        resourceKey: 'sorcery_points',
        description: o.dmDescription || o.description,
      });
    }

    return list;
  }, [player, catalogs.featureOptions, abilityById, fs.selectedOptionsByGroup, optionById]);

  const setSpent = (resourceKey: string, spent: number) => {
    send({
      type: 'dm:setFeatureResourceSpent',
      playerId: player.id,
      resourceKey,
      spent: Math.max(0, spent),
    });
  };

  const toggleUnlockedChoices = () => {
    send({
      type: 'dm:updatePlayerFeatureState',
      playerId: player.id,
      patch: { dmUnlockedChoices: !fs.dmUnlockedChoices },
    });
  };

  const toggleStance = (toggleKey: string, active: boolean) => {
    send({
      type: 'dm:toggleFeatureState',
      playerId: player.id,
      toggleKey,
      active,
    });
  };

  const stanceResources = resources.filter((r) => Boolean(r.toggleKey));

  return (
    <div className="space-y-4">
      {/* Top DM Controls & Stances */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B0F17] border border-slate-800 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {stanceResources.map((r) => (
            <button
              key={r.toggleKey}
              type="button"
              onClick={() => toggleStance(r.toggleKey!, !r.isActive)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                r.isActive
                  ? 'bg-red-500/20 border-red-500/50 text-red-200'
                  : 'bg-[#131A26] border-slate-700 text-slate-300 hover:border-slate-600'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>
                {r.toggleLabel || r.name}: {r.isActive ? 'ВКЛ' : 'выкл'}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={toggleUnlockedChoices}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
            fs.dmUnlockedChoices
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
              : 'bg-[#131A26] border-slate-700 text-slate-300 hover:border-slate-600'
          }`}
        >
          {fs.dmUnlockedChoices ? (
            <Unlock className="w-3.5 h-3.5" />
          ) : (
            <Lock className="w-3.5 h-3.5" />
          )}
          <span>Свободный выбор опций (ДМ)</span>
        </button>
      </div>

      {/* Interactive Class Resource Tracker */}
      {resources.length > 0 && (
        <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ресурсы класса (управление ДМ)
            </h4>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  send({
                    type: 'dm:triggerRest',
                    playerId: player.id,
                    restType: 'short',
                    advanceClock: false,
                  })
                }
                className="px-2 py-1 rounded bg-[#131A26] border border-slate-700 hover:border-amber-500/50 text-[11px] text-slate-200"
              >
                Короткий отдых
              </button>
              <button
                type="button"
                onClick={() =>
                  send({
                    type: 'dm:triggerRest',
                    playerId: player.id,
                    restType: 'long',
                    advanceClock: false,
                  })
                }
                className="px-2 py-1 rounded bg-[#131A26] border border-slate-700 hover:border-amber-500/50 text-[11px] text-slate-200"
              >
                Долгий отдых
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {resources.map((res) => (
              <div
                key={res.key}
                className={`rounded-lg border px-3 py-2.5 space-y-2 ${
                  res.isActive
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-[#131A26] border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {res.name}
                      {res.dieLabel ? ` (${res.dieLabel})` : ''}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {FEATURE_RECHARGE_LABELS[res.recharge]}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-bold tabular-nums text-amber-300">
                      {res.remaining}/{res.max}
                    </span>
                    {res.spent > 0 && (
                      <button
                        type="button"
                        onClick={() => setSpent(res.key, 0)}
                        title="Восстановить полностью"
                        className="p-1 rounded text-slate-400 hover:text-emerald-300 hover:bg-slate-800"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {!res.isPool && res.max <= 12 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: res.max }).map((_, i) => {
                      const isAvailable = i < res.remaining;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            setSpent(res.key, isAvailable ? res.max - i : res.max - (i + 1))
                          }
                          title={isAvailable ? 'Потратить' : 'Восстановить'}
                          className={`w-5 h-5 rounded-full border transition-colors ${
                            isAvailable
                              ? 'bg-amber-400 border-amber-300 hover:bg-amber-300'
                              : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                          }`}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={res.remaining <= 0}
                      onClick={() => setSpent(res.key, Math.min(res.max, res.spent + 1))}
                      className="px-2 py-1 rounded bg-[#0B0F17] border border-slate-700 text-xs text-slate-200 disabled:opacity-40 inline-flex items-center gap-0.5"
                    >
                      <Minus className="w-3 h-3" />1
                    </button>
                    {res.isPool && (
                      <>
                        <button
                          type="button"
                          disabled={res.remaining <= 0}
                          onClick={() =>
                            setSpent(res.key, Math.min(res.max, res.spent + poolStep))
                          }
                          className="px-2 py-1 rounded bg-[#0B0F17] border border-slate-700 text-xs text-slate-200 disabled:opacity-40"
                        >
                          −{poolStep}
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={res.max}
                          value={poolStep}
                          onChange={(e) =>
                            setPoolStep(Math.max(1, Math.floor(Number(e.target.value) || 1)))
                          }
                          className="w-12 px-1.5 py-1 rounded bg-[#0B0F17] border border-slate-700 text-xs text-center text-slate-100 tabular-nums"
                          aria-label="Шаг списания"
                        />
                      </>
                    )}
                    <button
                      type="button"
                      disabled={res.spent <= 0}
                      onClick={() => setSpent(res.key, Math.max(0, res.spent - 1))}
                      className="px-2 py-1 rounded bg-[#0B0F17] border border-slate-700 text-xs text-slate-200 disabled:opacity-40 inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />1
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Selected Build Options Summary */}
      {choiceGroups.length > 0 && (
        <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3.5 space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Выбранные опции героя
          </h4>
          <div className="space-y-1.5 text-xs">
            {choiceGroups.map((spec) => {
              const ids =
                spec.kind === 'fighting_style'
                  ? fs.fightingStyleIds
                  : spec.kind === 'weapon_mastery'
                    ? fs.weaponMasteryIds
                    : fs.selectedOptionsByGroup[spec.groupKey] ?? [];
              const names = ids.map((id) => {
                if (spec.kind === 'fighting_style') return featById.get(id)?.name ?? id;
                if (spec.kind === 'weapon_mastery') return weaponById.get(id)?.name ?? id;
                const nm = optionById.get(id)?.name ?? id;
                return spec.groupKey === 'artificer_plans' && (fs.activeReplicaIds ?? []).includes(id)
                  ? `${nm} (акт.)`
                  : nm;
              });
              const missing = spec.limit - spec.selectedCount;
              return (
                <div key={spec.groupKey} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-slate-300 font-medium">
                    {spec.label} ({spec.selectedCount}/{spec.limit}):
                  </span>
                  <span className={missing > 0 ? 'text-amber-300' : 'text-slate-400'}>
                    {names.length > 0 ? names.join(' · ') : 'не выбрано'}
                    {missing > 0 ? ` · осталось выбрать: ${missing}` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Automated Combat Formulas & Enemy DCs */}
      <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-1.5 text-slate-300 font-semibold uppercase tracking-wider text-[11px]">
          <Swords className="w-3.5 h-3.5 text-amber-400" />
          <span>Авторасчёт боя и СЛ (ДМ)</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="rounded-lg bg-[#131A26] border border-slate-800 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-100">Безоружный удар</span>
              <span className="tabular-nums text-amber-300 font-semibold">
                {combatMods.unarmedStrike.attackBonus >= 0 ? '+' : ''}
                {combatMods.unarmedStrike.attackBonus} · {combatMods.unarmedStrike.damageFormula}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {combatMods.unarmedStrike.attackFormula}
            </div>
          </div>

          {combatMods.martialArts.hasFeature && (
            <div className="rounded-lg bg-[#131A26] border border-slate-800 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-100">Захват / Толчок (Монах)</span>
                <span className="tabular-nums text-amber-300 font-semibold">
                  СЛ {combatMods.martialArts.grappleShoveDc}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {combatMods.martialArts.grappleShoveDcFormula}
                {!combatMods.martialArts.active && combatMods.martialArts.inactiveReason
                  ? ` · ${combatMods.martialArts.inactiveReason}`
                  : ''}
              </div>
            </div>
          )}

          {combatMods.sneakAttack.hasFeature && (
            <div className="rounded-lg bg-[#131A26] border border-slate-800 px-3 py-2 flex items-center justify-between">
              <span className="font-medium text-slate-100">Коварная атака</span>
              <span className="tabular-nums text-amber-300 font-semibold">
                +{combatMods.sneakAttack.dice}
              </span>
            </div>
          )}

          {equippedWeapons.map((item) => {
            const bd = computeWeaponAttackBreakdown(item, player, catalogs);
            return (
              <div
                key={item.id}
                className="rounded-lg bg-[#131A26] border border-slate-800 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-100 truncate">{item.name}</span>
                  <span className="tabular-nums text-amber-300 font-semibold shrink-0">
                    {bd.attackBonus >= 0 ? '+' : ''}
                    {bd.attackBonus} · {bd.damageFormula}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {bd.attackFormula}
                  {bd.notes.length > 0 ? ` · ${bd.notes.join(' · ')}` : ''}
                </div>
              </div>
            );
          })}
        </div>

        {(combatMods.acBonusParts.length > 0 ||
          combatMods.speedBonusParts.length > 0 ||
          combatMods.saveBonusParts.length > 0) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300 pt-1">
            {combatMods.acBonusParts.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Shield className="w-3 h-3 text-emerald-400" />
                КЗ: {combatMods.acBonusParts.join(' · ')}
              </span>
            )}
            {combatMods.speedBonusParts.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Zap className="w-3 h-3 text-sky-400" />
                Скорость: {combatMods.speedBonusParts.join(' · ')}
              </span>
            )}
            {combatMods.saveBonusParts.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                Спасброски: {combatMods.saveBonusParts.join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Quick Strikes / Maneuvers / Metamagic */}
      {quickStrikes.length > 0 && (
        <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3.5 space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Быстрые приёмы / опции ({quickStrikes.length})
          </h4>
          <div className="divide-y divide-slate-800/70">
            {quickStrikes.map((q) => (
              <div key={q.id} className="py-2 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-slate-100">{q.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {[q.groupLabel, q.costText].filter(Boolean).join(' · ')}
                  </div>
                  {q.saveText && (
                    <div className="text-[11px] text-amber-300 font-medium">{q.saveText}</div>
                  )}
                  <div className="text-[11px] text-slate-300 line-clamp-2 whitespace-pre-line">
                    {q.description}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    send({
                      type: 'dm:useFeature',
                      playerId: player.id,
                      featureId: q.id,
                      featureName: `${q.groupLabel}: ${q.name}`,
                      resourceKey: q.resourceKey,
                      cost: 1,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold shrink-0 inline-flex items-center gap-1"
                >
                  <Play className="w-3 h-3" />
                  <span>Применить</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Class & Subclass Features List with DM Apply / Force & Enemy DCs */}
      <div className="rounded-xl bg-[#0B0F17] border border-slate-800 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Умения класса и подкласса ({evaluatedFeatures.length})
          </h4>
          <div className="flex gap-1">
            {(
              [
                ['all', 'Все'],
                ['active', 'Активные'],
                ['passive', 'Пассивные'],
              ] as Array<[FeatureFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  filter === key
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-[#131A26] text-slate-300 border border-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800/80">
          {evaluatedFeatures.map(({ item, isSubclass, eval: ev }) => {
            const expanded = expandedId === item.id;
            const isActionable =
              ev.meta.actionType !== 'passive' || Boolean(ev.meta.resourceKey) || Boolean(ev.meta.toggleKey);
            const saveAb = ev.meta.saveAbilityId
              ? abilityById.get(ev.meta.saveAbilityId)?.shortName
              : undefined;
            const metaParts = [
              `ур. ${item.level}`,
              isSubclass ? 'подкласс' : 'класс',
              FEATURE_ACTION_TYPE_LABELS[ev.meta.actionType],
              ev.resource ? `${ev.resource.name}: ${ev.resource.remaining}/${ev.resource.max}` : null,
              ev.meta.recharge !== 'none' ? FEATURE_RECHARGE_LABELS[ev.meta.recharge] : null,
            ].filter(Boolean);

            return (
              <div key={item.id} className="px-3.5 py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="flex-1 text-left min-w-0 space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-100">{item.name}</span>
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{metaParts.join(' · ')}</div>
                    {saveAb && (
                      <div className="text-[11px] text-amber-300 font-medium">
                        Спасбросок цели (ДМ): {saveAb}
                        {ev.saveDc ? ` · СЛ ${ev.saveDc}` : ''}
                        {ev.saveDcFormula ? ` (${ev.saveDcFormula})` : ''}
                      </div>
                    )}
                    {ev.blockers.length > 0 && (
                      <div className="text-[11px] text-red-400 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>{ev.blockers.join(' · ')}</span>
                      </div>
                    )}
                    {ev.warnings.length > 0 && (
                      <div className="text-[11px] text-amber-300/90">{ev.warnings.join(' · ')}</div>
                    )}
                  </button>

                  {isActionable && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {ev.canUse ? (
                        <button
                          type="button"
                          onClick={() =>
                            send({
                              type: 'dm:useFeature',
                              playerId: player.id,
                              featureId: item.id,
                              featureName: item.name,
                              resourceKey: ev.meta.resourceKey ?? undefined,
                              cost: ev.meta.resourceCost,
                              toggleKey: ev.meta.toggleKey ?? undefined,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" />
                          <span>Применить</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            send({
                              type: 'dm:useFeature',
                              playerId: player.id,
                              featureId: item.id,
                              featureName: item.name,
                              resourceKey: ev.meta.resourceKey ?? undefined,
                              cost: ev.meta.resourceCost,
                              toggleKey: ev.meta.toggleKey ?? undefined,
                              force: true,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 text-[11px] font-medium"
                        >
                          Принудительно (ДМ)
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {expanded && (
                  <div className="mt-2 pt-2 border-t border-slate-800/70 text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {item.dmDescription || item.description || 'Описание отсутствует.'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
