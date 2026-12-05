import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Lock,
  Search,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import {
  computeHeroCombatModifiers,
  computeWeaponAttackBreakdown,
  FEATURE_ACTION_TYPE_LABELS,
  FEATURE_RECHARGE_LABELS,
  getHeroFeatureChoiceRequirements,
  getHeroTrackedResources,
  inferFeatureMetadata,
  normalizePlayerFeatureState,
  type HeroChoiceGroupSpec,
} from '../../shared/featureRules';
import type {
  ClassFeatureRef,
  ClientMessage,
  FeatureOptionRef,
  GameCatalogs,
  PlayerCharacter,
  SubclassFeatureRef,
} from '../../shared/types';

interface PlayerFeaturesPanelProps {
  player: PlayerCharacter;
  catalogs: GameCatalogs;
  send: (msg: ClientMessage) => void;
}

type FeatureFilter = 'all' | 'active' | 'passive';

function filterOptionsForGroup(
  spec: HeroChoiceGroupSpec,
  player: PlayerCharacter,
  allOptions: FeatureOptionRef[]
): FeatureOptionRef[] {
  return allOptions
    .filter((o) => {
      if (spec.optionKind && o.kind !== spec.optionKind) return false;
      if (o.groupKey && spec.optionKind === 'class_choice' && o.groupKey !== spec.groupKey) {
        return false;
      }
      if (o.classId && o.classId !== player.classId) return false;
      if (o.subclassId && o.subclassId !== player.subclassId) return false;
      return true;
    })
    .sort((a, b) => {
      const la = a.minLevel ?? 0;
      const lb = b.minLevel ?? 0;
      if (la !== lb) return la - lb;
      return a.name.localeCompare(b.name, 'ru');
    });
}

export const PlayerFeaturesPanel: React.FC<PlayerFeaturesPanelProps> = ({
  player,
  catalogs,
  send,
}) => {
  const [featureFilter, setFeatureFilter] = useState<FeatureFilter>('all');
  const [expandedFeatureId, setExpandedFeatureId] = useState<string | null>(null);
  const [expandedWeaponId, setExpandedWeaponId] = useState<string | null>(null);
  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  const fs = useMemo(() => normalizePlayerFeatureState(player.featureState), [player.featureState]);
  const resources = useMemo(() => getHeroTrackedResources(player), [player]);
  const choiceGroups = useMemo(() => getHeroFeatureChoiceRequirements(player), [player]);
  const combatMods = useMemo(
    () => computeHeroCombatModifiers(player, catalogs),
    [player, catalogs]
  );

  const fightingStyles = useMemo(
    () =>
      (catalogs.feats ?? [])
        .filter((f) => f.category === 'fighting_style')
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [catalogs.feats]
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

  const filteredFeatures = useMemo(() => {
    return heroFeatures.filter(({ item }) => {
      if (featureFilter === 'all') return true;
      const meta = inferFeatureMetadata(item);
      const isPassive = meta.actionType === 'passive' && !meta.resourceKey;
      return featureFilter === 'passive' ? isPassive : !isPassive;
    });
  }, [heroFeatures, featureFilter]);

  const pendingChoicesCount = useMemo(
    () => choiceGroups.reduce((sum, g) => sum + Math.max(0, g.limit - g.selectedCount), 0),
    [choiceGroups]
  );

  const canRemoveFromGroup = (groupKey: string): boolean => {
    if (fs.dmUnlockedChoices) return true;
    const allow = fs.swapAllowance?.[groupKey] ?? 'none';
    return allow === 'one' || allow === 'full';
  };

  const toggleFightingStyle = (styleId: string, limit: number) => {
    const current = fs.fightingStyleIds;
    if (current.includes(styleId)) {
      if (!canRemoveFromGroup('fighting_style')) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        fightingStyleIds: current.filter((id) => id !== styleId),
      });
    } else {
      if (current.length >= limit) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        fightingStyleIds: [...current, styleId],
      });
    }
  };

  const toggleWeaponMastery = (weaponId: string, limit: number) => {
    const current = fs.weaponMasteryIds;
    if (current.includes(weaponId)) {
      if (!canRemoveFromGroup('weapon_mastery')) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        weaponMasteryIds: current.filter((id) => id !== weaponId),
      });
    } else {
      if (current.length >= limit) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        weaponMasteryIds: [...current, weaponId],
      });
    }
  };

  const toggleCatalogOption = (spec: HeroChoiceGroupSpec, optionId: string) => {
    const current = fs.selectedOptionsByGroup[spec.groupKey] ?? [];
    if (current.includes(optionId)) {
      if (!canRemoveFromGroup(spec.groupKey)) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        groupKey: spec.groupKey,
        optionIds: current.filter((id) => id !== optionId),
      });
    } else {
      if (current.length >= spec.limit) return;
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        groupKey: spec.groupKey,
        optionIds: [...current, optionId],
      });
    }
  };

  const activeReplicas = fs.activeReplicaIds ?? [];

  const toggleActiveReplica = (optionId: string, activeLimit: number) => {
    const current = fs.activeReplicaIds ?? [];
    if (current.includes(optionId)) {
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        activeReplicaIds: current.filter((id) => id !== optionId),
      });
    } else if (current.length < activeLimit) {
      send({
        type: 'player:updateFeatureChoices',
        playerId: player.id,
        activeReplicaIds: [...current, optionId],
      });
    }
  };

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

  return (
    <div className="space-y-4">
      {/* Tracked Resources (read-only for player — DM spends) */}
      {resources.length > 0 && (
        <div className="rounded-2xl bg-[#131A26] border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ресурсы класса
            </h3>
            <span className="text-[11px] text-slate-500">Списывает ДМ</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {resources.map((res) => (
              <div
                key={res.key}
                className={`rounded-xl border px-3 py-2.5 ${
                  res.isActive
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-[#0B0F17] border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {res.name}
                      {res.dieLabel ? ` (${res.dieLabel})` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {FEATURE_RECHARGE_LABELS[res.recharge]}
                      {res.isActive ? ' · активно' : ''}
                    </div>
                  </div>
                  <div className="text-sm font-bold tabular-nums text-amber-300 shrink-0">
                    {res.remaining}/{res.max}
                  </div>
                </div>
                {!res.isPool && res.max <= 10 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Array.from({ length: res.max }).map((_, i) => (
                      <span
                        key={i}
                        className={`w-2.5 h-2.5 rounded-full border ${
                          i < res.remaining
                            ? 'bg-amber-400 border-amber-300'
                            : 'bg-slate-800 border-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Combat Formulas & Styles Summary */}
      <div className="rounded-2xl bg-[#131A26] border border-slate-800 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Swords className="w-4 h-4 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Боевые расчёты и модификаторы
          </h3>
        </div>

        <div className="space-y-2 text-xs">
          {combatMods.rage.hasFeature && (
            <div
              className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                combatMods.rage.active
                  ? 'bg-red-950/35 border-red-500/40 text-red-200'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Flame className="w-3.5 h-3.5 text-red-400" />
                Ярость {combatMods.rage.active ? 'активна' : 'не активна'}
              </span>
              <span className="tabular-nums text-[11px]">
                +{combatMods.rage.damageBonus} к урону СИЛ
                {combatMods.rage.blockedByHeavyArmor ? ' · забл. тяж. доспехом' : ''}
              </span>
            </div>
          )}

          {combatMods.martialArts.hasFeature && (
            <div
              className={`rounded-xl px-3 py-2 border space-y-0.5 ${
                combatMods.martialArts.active
                  ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200'
                  : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  Боевые искусства: {combatMods.martialArts.active ? 'активны' : 'отключены'}
                </span>
                <span className="tabular-nums text-[11px]">
                  кость {combatMods.martialArts.die} · {combatMods.martialArts.usesDex ? 'ЛОВ' : 'СИЛ'}
                </span>
              </div>
              {combatMods.martialArts.inactiveReason && (
                <div className="text-[11px] text-amber-300/90">
                  {combatMods.martialArts.inactiveReason}
                </div>
              )}
            </div>
          )}

          {/* Unarmed Strike */}
          <div className="rounded-xl bg-[#0B0F17] border border-slate-800 px-3 py-2 space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-100">Безоружный удар</span>
              <span className="tabular-nums text-amber-300 font-semibold">
                {combatMods.unarmedStrike.attackBonus >= 0 ? '+' : ''}
                {combatMods.unarmedStrike.attackBonus} · {combatMods.unarmedStrike.damageFormula}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              Атака: {combatMods.unarmedStrike.attackFormula}
              {combatMods.unarmedStrike.bonusActionAvailable ? ' · доступен бонусным действием' : ''}
            </div>
          </div>

          {combatMods.sneakAttack.hasFeature && (
            <div className="rounded-xl bg-[#0B0F17] border border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-medium text-slate-100">Коварная атака</span>
              <span className="tabular-nums text-amber-300 font-semibold">
                +{combatMods.sneakAttack.dice}
              </span>
            </div>
          )}

          {(combatMods.acBonusParts.length > 0 ||
            combatMods.speedBonusParts.length > 0 ||
            combatMods.saveBonusParts.length > 0) && (
            <div className="rounded-xl bg-[#0B0F17] border border-slate-800 px-3 py-2 space-y-1 text-[11px] text-slate-300">
              {combatMods.acBonusParts.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>КЗ: {combatMods.acBonusParts.join(' · ')}</span>
                </div>
              )}
              {combatMods.speedBonusParts.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>Скорость: {combatMods.speedBonusParts.join(' · ')}</span>
                </div>
              )}
              {combatMods.saveBonusParts.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Спасброски: {combatMods.saveBonusParts.join(' · ')}</span>
                </div>
              )}
            </div>
          )}

          {/* Equipped Weapons Auto-Formula */}
          {equippedWeapons.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] text-slate-400 font-medium">
                Надетое оружие (с учётом стилей и умений):
              </div>
              {equippedWeapons.map((item) => {
                const bd = computeWeaponAttackBreakdown(item, player, catalogs);
                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[#0B0F17] border border-slate-800 px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-100 truncate">{item.name}</span>
                      <span className="tabular-nums text-amber-300 font-semibold shrink-0">
                        {bd.attackBonus >= 0 ? '+' : ''}
                        {bd.attackBonus} · {bd.damageFormula}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Атака: {bd.attackFormula}
                      {bd.sneakAttackDice ? ` · Коварная +${bd.sneakAttackDice}` : ''}
                      {bd.hasMasterySelected ? ' · Мастерство активно' : ''}
                    </div>
                    {bd.notes.length > 0 && (
                      <div className="text-[11px] text-emerald-300/90">{bd.notes.join(' · ')}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Build Choices (Fighting Styles, Weapon Mastery, Invocations, Metamagic, Maneuvers, Artificer Plans, Branch choices) */}
      {choiceGroups.length > 0 && (
        <div className="rounded-2xl bg-[#131A26] border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Выбор опций класса
            </h3>
            {pendingChoicesCount > 0 ? (
              <span className="text-[11px] font-medium text-amber-300 inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Не выбрано: {pendingChoicesCount}
              </span>
            ) : (
              <span className="text-[11px] text-emerald-400">Всё выбрано</span>
            )}
          </div>

          {fs.dmUnlockedChoices && (
            <div className="text-[11px] text-emerald-300 bg-emerald-950/25 border border-emerald-500/30 rounded-lg px-3 py-1.5">
              ДМ разрешил свободную замену выбранных опций.
            </div>
          )}

          <div className="space-y-2.5">
            {choiceGroups.map((spec) => {
              const isOpen = openPickerKey === spec.groupKey;
              const isIncomplete = spec.selectedCount < spec.limit;
              const canRemove = canRemoveFromGroup(spec.groupKey);
              const selectedIds =
                spec.kind === 'fighting_style'
                  ? fs.fightingStyleIds
                  : spec.kind === 'weapon_mastery'
                    ? fs.weaponMasteryIds
                    : fs.selectedOptionsByGroup[spec.groupKey] ?? [];

              const q = isOpen ? pickerSearch.trim().toLowerCase() : '';

              return (
                <div
                  key={spec.groupKey}
                  className={`rounded-xl border overflow-hidden ${
                    isIncomplete
                      ? 'bg-[#0B0F17] border-amber-500/45'
                      : 'bg-[#0B0F17] border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPickerKey(isOpen ? null : spec.groupKey);
                      setPickerSearch('');
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100">
                        {spec.label}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {spec.sourceFeatureName} · выбрано {spec.selectedCount}/{spec.limit}
                        {spec.activeSubLimit
                          ? ` · активных ${activeReplicas.length}/${spec.activeSubLimit}`
                          : ''}
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>

                  {/* Selected summary when collapsed */}
                  {!isOpen && selectedIds.length > 0 && (
                    <div className="px-3.5 pb-2.5 text-[11px] text-slate-300">
                      {selectedIds
                        .map((id) => {
                          if (spec.kind === 'fighting_style') return featById.get(id)?.name ?? id;
                          if (spec.kind === 'weapon_mastery') return weaponById.get(id)?.name ?? id;
                          const name = optionById.get(id)?.name ?? id;
                          if (
                            spec.groupKey === 'artificer_plans' &&
                            activeReplicas.includes(id)
                          ) {
                            return `${name} (активна)`;
                          }
                          return name;
                        })
                        .join(' · ')}
                    </div>
                  )}

                  {isOpen && (
                    <div className="border-t border-slate-800 p-3 space-y-2.5">
                      <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
                        <span>{spec.swapRuleText}</span>
                        {!canRemove && selectedIds.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-slate-500 shrink-0">
                            <Lock className="w-3 h-3" />
                            Замена забл.
                          </span>
                        )}
                      </div>

                      {((spec.kind === 'weapon_mastery' && catalogs.weapons.length > 8) ||
                        (spec.kind === 'option_catalog' &&
                          filterOptionsForGroup(spec, player, catalogs.featureOptions ?? []).length >
                            8)) && (
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={pickerSearch}
                            onChange={(e) => setPickerSearch(e.target.value)}
                            placeholder="Поиск..."
                            className="w-full min-h-[40px] pl-8 pr-3 py-1.5 rounded-lg bg-[#131A26] border border-slate-800 text-xs text-slate-100"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
                        {spec.kind === 'fighting_style' &&
                          fightingStyles.map((st) => {
                            const selected = fs.fightingStyleIds.includes(st.id);
                            const disabled = selected
                              ? !canRemove
                              : fs.fightingStyleIds.length >= spec.limit;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                disabled={disabled}
                                onClick={() => toggleFightingStyle(st.id, spec.limit)}
                                className={`w-full min-h-[44px] text-left rounded-lg border px-3 py-2 transition-colors ${
                                  selected
                                    ? 'bg-amber-500/15 border-amber-500/50 text-slate-100'
                                    : 'bg-[#131A26] border-slate-800 text-slate-200 hover:border-slate-700'
                                } disabled:opacity-45`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold">{st.name}</span>
                                  {selected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line">
                                  {st.playerDescription || st.description}
                                </div>
                              </button>
                            );
                          })}

                        {spec.kind === 'weapon_mastery' &&
                          catalogs.weapons
                            .filter((w) => {
                              if (!q) return true;
                              const mName =
                                catalogs.weaponMasteries.find((m) => m.id === w.masteryId)?.name ||
                                w.mastery ||
                                '';
                              return (
                                w.name.toLowerCase().includes(q) ||
                                mName.toLowerCase().includes(q)
                              );
                            })
                            .map((w) => {
                              const selected = fs.weaponMasteryIds.includes(w.id);
                              const disabled = selected
                                ? !canRemove
                                : fs.weaponMasteryIds.length >= spec.limit;
                              const masteryRef =
                                (w.masteryId
                                  ? catalogs.weaponMasteries.find((m) => m.id === w.masteryId)
                                  : undefined) ??
                                (w.mastery
                                  ? catalogs.weaponMasteries.find(
                                      (m) =>
                                        m.name.trim().toLowerCase() ===
                                        w.mastery.trim().toLowerCase()
                                    )
                                  : undefined);
                              const masteryName = masteryRef?.name || w.mastery;
                              const isExpanded = expandedWeaponId === w.id;
                              const propRefs = (w.propertyIds ?? [])
                                .map((pid) =>
                                  catalogs.weaponProperties.find((p) => p.id === pid)
                                )
                                .filter((p): p is NonNullable<typeof p> => Boolean(p));
                              return (
                                <div
                                  key={w.id}
                                  className={`rounded-lg border overflow-hidden transition-colors ${
                                    selected
                                      ? 'bg-amber-500/15 border-amber-500/50 text-slate-100'
                                      : 'bg-[#131A26] border-slate-800 text-slate-200'
                                  }`}
                                >
                                  <div className="flex items-stretch">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedWeaponId(isExpanded ? null : w.id)
                                      }
                                      className="flex-1 min-h-[44px] pl-3 pr-2 py-2 flex items-center justify-between gap-2 text-left"
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold truncate">
                                          {w.name}
                                        </div>
                                        <div className="text-[11px] text-slate-400">
                                          {w.damage}
                                          {masteryName ? (
                                            <span className="text-amber-300/95">
                                              {' '}
                                              · приём: {masteryName}
                                            </span>
                                          ) : null}
                                          {w.properties ? ` · ${w.properties}` : ''}
                                        </div>
                                      </div>
                                      {isExpanded ? (
                                        <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                                      ) : (
                                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={disabled}
                                      onClick={() => toggleWeaponMastery(w.id, spec.limit)}
                                      aria-label={
                                        selected ? 'Убрать оружие' : 'Выбрать оружие'
                                      }
                                      className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center shrink-0 disabled:opacity-35"
                                    >
                                      <span
                                        className={`w-5 h-5 rounded border flex items-center justify-center ${
                                          selected
                                            ? 'bg-amber-500 border-amber-400 text-slate-950'
                                            : 'border-slate-600'
                                        }`}
                                      >
                                        {selected && <Check className="w-3.5 h-3.5" />}
                                      </span>
                                    </button>
                                  </div>
                                  {isExpanded && (
                                    <div className="px-3 pb-2.5 pt-2 border-t border-slate-800/70 bg-[#0B0F17]/60 space-y-1.5 text-[11px] leading-relaxed">
                                      {masteryName && (
                                        <div>
                                          <span className="font-semibold text-amber-300">
                                            Приём «{masteryName}»:
                                          </span>{' '}
                                          <span className="text-slate-200 whitespace-pre-line">
                                            {masteryRef?.description ||
                                              'Описание приёма отсутствует в справочнике.'}
                                          </span>
                                        </div>
                                      )}
                                      <div className="text-slate-400">
                                        {[
                                          w.category === 'martial' ? 'Воинское' : 'Простое',
                                          w.rangeType === 'ranged'
                                            ? 'Дальнобойное'
                                            : 'Рукопашное',
                                          w.damage ? `урон ${w.damage}` : null,
                                          w.versatileDamage
                                            ? `двумя руками ${w.versatileDamage}`
                                            : null,
                                          w.weight ? `вес ${w.weight}` : null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </div>
                                      {propRefs.length > 0 && (
                                        <div className="space-y-1 pt-1 border-t border-slate-800/50 text-slate-300">
                                          {propRefs.map((pr) => (
                                            <div key={pr.id}>
                                              <span className="font-medium text-slate-200">
                                                {pr.name}:
                                              </span>{' '}
                                              <span className="text-slate-400">
                                                {pr.description}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}

                        {spec.kind === 'option_catalog' &&
                          filterOptionsForGroup(spec, player, catalogs.featureOptions ?? [])
                            .filter(
                              (o) =>
                                !q ||
                                o.name.toLowerCase().includes(q) ||
                                (o.playerDescription || o.description).toLowerCase().includes(q)
                            )
                            .map((o) => {
                              const selected = selectedIds.includes(o.id);
                              const levelLocked =
                                !fs.dmUnlockedChoices &&
                                typeof o.minLevel === 'number' &&
                                o.minLevel > player.level;
                              const disabled = selected
                                ? !canRemove
                                : levelLocked || selectedIds.length >= spec.limit;
                              const isActiveReplica =
                                spec.groupKey === 'artificer_plans' &&
                                activeReplicas.includes(o.id);

                              return (
                                <div
                                  key={o.id}
                                  className={`rounded-lg border px-3 py-2 ${
                                    selected
                                      ? 'bg-amber-500/15 border-amber-500/50'
                                      : 'bg-[#131A26] border-slate-800'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => toggleCatalogOption(spec, o.id)}
                                    className="w-full min-h-[36px] text-left disabled:opacity-45"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-100">
                                        {o.name}
                                      </span>
                                      {selected ? (
                                        <Check className="w-4 h-4 text-amber-400 shrink-0" />
                                      ) : levelLocked ? (
                                        <span className="text-[11px] text-slate-500 shrink-0">
                                          с {o.minLevel} ур.
                                        </span>
                                      ) : null}
                                    </div>
                                    {(o.resourceCostLabel || o.prerequisite || o.minLevel) && (
                                      <div className="text-[11px] text-amber-300/85 mt-0.5">
                                        {[
                                          o.minLevel ? `от ${o.minLevel} ур.` : null,
                                          o.resourceCostLabel || null,
                                          o.prerequisite || null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </div>
                                    )}
                                    <div className="text-[11px] text-slate-300 mt-1 whitespace-pre-line">
                                      {o.playerDescription || o.description}
                                    </div>
                                  </button>

                                  {spec.groupKey === 'artificer_plans' &&
                                    selected &&
                                    spec.activeSubLimit && (
                                      <div className="mt-2 pt-2 border-t border-slate-800/70">
                                        <button
                                          type="button"
                                          disabled={
                                            !isActiveReplica &&
                                            activeReplicas.length >= spec.activeSubLimit
                                          }
                                          onClick={() =>
                                            toggleActiveReplica(o.id, spec.activeSubLimit!)
                                          }
                                          className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                                            isActiveReplica
                                              ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-200'
                                              : 'bg-[#0B0F17] border border-slate-700 text-slate-300'
                                          } disabled:opacity-40`}
                                        >
                                          {isActiveReplica
                                            ? 'Реплика активна (снять)'
                                            : 'Активировать реплику'}
                                        </button>
                                      </div>
                                    )}
                                </div>
                              );
                            })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Full Class & Subclass Features List (player-safe descriptions only) */}
      <div className="rounded-2xl bg-[#131A26] border border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Умения персонажа ({heroFeatures.length})
            </h3>
            <span className="text-[11px] text-slate-500">Ур. 1–{player.level}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 bg-[#0B0F17] p-1 rounded-xl border border-slate-800">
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
                onClick={() => setFeatureFilter(key)}
                className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                  featureFilter === key
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800/80">
          {filteredFeatures.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              Нет умений в этой категории.
            </div>
          )}
          {filteredFeatures.map(({ item, isSubclass }) => {
            const expanded = expandedFeatureId === item.id;
            const meta = inferFeatureMetadata(item);
            const res = meta.resourceKey
              ? resources.find((r) => r.key === meta.resourceKey)
              : undefined;
            const metaParts = [
              `ур. ${item.level}`,
              isSubclass ? 'подкласс' : 'класс',
              FEATURE_ACTION_TYPE_LABELS[meta.actionType],
              res ? `${res.name}: ${res.remaining}/${res.max}` : null,
              meta.recharge !== 'none' ? FEATURE_RECHARGE_LABELS[meta.recharge] : null,
            ].filter(Boolean);
            const safeText = item.playerDescription || item.description;

            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => setExpandedFeatureId(expanded ? null : item.id)}
                  className="w-full min-h-[48px] px-4 py-3 text-left flex items-start justify-between gap-3 hover:bg-slate-800/25 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-slate-100">{item.name}</div>
                    <div className="text-[11px] text-slate-400">{metaParts.join(' · ')}</div>
                    {item.automatedSummary && (
                      <div className="text-[11px] text-emerald-300/90">
                        Авто: {item.automatedSummary}
                      </div>
                    )}
                  </div>
                  {expanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  )}
                </button>
                {expanded && (
                  <div className="px-4 pb-4 text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {safeText || 'Описание отсутствует.'}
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
