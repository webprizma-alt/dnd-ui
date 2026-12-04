// D&D 2024 Class & Subclass Features Rules Engine (shared between server & client)
import type {
  ClassFeatureRef,
  FeatCategory,
  FeatRef,
  FeatureActionType,
  FeatureOptionKind,
  FeatureOptionRef,
  FeatureRecharge,
  GameCatalogs,
  InventoryItem,
  PlayerCharacter,
  PlayerFeatureState,
  PreparationSwapMode,
  SubclassFeatureRef,
} from './types.ts';

export const FEAT_CATEGORY_LABELS: Record<FeatCategory, string> = {
  fighting_style: 'Боевой стиль',
  origin: 'Происхождение',
  general: 'Общая черта',
  epic_boon: 'Эпический дар',
  dragonmark: 'Метка дракона',
  dark_gift: 'Тёмный дар',
};

export const FEATURE_OPTION_KIND_LABELS: Record<FeatureOptionKind, string> = {
  invocation: 'Воззвание колдуна',
  metamagic: 'Метамагия',
  maneuver: 'Приём боя',
  artificer_plan: 'Реплика изобретателя',
  class_choice: 'Выбор класса / ордена',
  cunning_strike: 'Хитрый / Бесчестный удар',
  brutal_strike: 'Жестокий удар',
};

export const FEATURE_ACTION_TYPE_LABELS: Record<FeatureActionType, string> = {
  passive: 'Пассивное',
  action: 'Действие',
  bonus: 'Бонусное действие',
  reaction: 'Реакция',
  free: 'Свободно / при атаке',
  special: 'Особое',
};

export const FEATURE_RECHARGE_LABELS: Record<FeatureRecharge, string> = {
  none: 'Без перезарядки',
  turn: '1/ход',
  short: 'Короткий / Долгий отдых',
  long: 'Долгий отдых',
  short_one_long_all: '+1 Короткий / все Долгий',
  special: 'Особая',
};

const PB_BY_LEVEL = [
  0, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6,
];

function getPb(level: number): number {
  const l = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return PB_BY_LEVEL[l] ?? 2;
}

function getAbMod(score: number | undefined): number {
  const s = typeof score === 'number' && Number.isFinite(score) ? score : 10;
  return Math.floor((s - 10) / 2);
}

function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function createEmptyFeatureState(): PlayerFeatureState {
  return {
    fightingStyleIds: [],
    weaponMasteryIds: [],
    selectedOptionsByGroup: {},
    activeReplicaIds: [],
    asiChoices: [],
    spentResources: {},
    activeToggles: {},
    swapAllowance: {},
    dmUnlockedChoices: false,
  };
}

export function normalizePlayerFeatureState(
  raw?: Partial<PlayerFeatureState> | null
): PlayerFeatureState {
  const base = createEmptyFeatureState();
  if (!raw || typeof raw !== 'object') return base;

  const selectedOptionsByGroup: Record<string, string[]> = {};
  if (raw.selectedOptionsByGroup && typeof raw.selectedOptionsByGroup === 'object') {
    for (const [k, v] of Object.entries(raw.selectedOptionsByGroup)) {
      if (Array.isArray(v)) {
        selectedOptionsByGroup[k] = Array.from(
          new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))
        );
      }
    }
  }

  const spentResources: Record<string, number> = {};
  if (raw.spentResources && typeof raw.spentResources === 'object') {
    for (const [k, v] of Object.entries(raw.spentResources)) {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      if (n > 0) spentResources[k] = n;
    }
  }

  const activeToggles: Record<string, boolean> = {};
  if (raw.activeToggles && typeof raw.activeToggles === 'object') {
    for (const [k, v] of Object.entries(raw.activeToggles)) {
      if (v === true) activeToggles[k] = true;
    }
  }

  const swapAllowance: Record<string, PreparationSwapMode> = {};
  if (raw.swapAllowance && typeof raw.swapAllowance === 'object') {
    for (const [k, v] of Object.entries(raw.swapAllowance)) {
      if (v === 'none' || v === 'one' || v === 'full') swapAllowance[k] = v;
    }
  }

  return {
    fightingStyleIds: Array.isArray(raw.fightingStyleIds)
      ? Array.from(new Set(raw.fightingStyleIds.filter((x): x is string => typeof x === 'string')))
      : [],
    weaponMasteryIds: Array.isArray(raw.weaponMasteryIds)
      ? Array.from(new Set(raw.weaponMasteryIds.filter((x): x is string => typeof x === 'string')))
      : [],
    selectedOptionsByGroup,
    activeReplicaIds: Array.isArray(raw.activeReplicaIds)
      ? Array.from(new Set(raw.activeReplicaIds.filter((x): x is string => typeof x === 'string')))
      : [],
    asiChoices: Array.isArray(raw.asiChoices) ? raw.asiChoices : [],
    spentResources,
    activeToggles,
    swapAllowance,
    dmUnlockedChoices: Boolean(raw.dmUnlockedChoices),
  };
}

// ============================================================================
// Server-Side Player Sanitization (strictly strips enemy saving throws & DC!)
// ============================================================================

export function buildPlayerSafeFeatureText(raw: string | undefined): string {
  if (!raw) return '';
  const paragraphs = raw.split(/\n{2,}/);
  const keptParas: string[] = [];
  for (const para of paragraphs) {
    const sentences = para.split(/(?<=[.!?])\s+/);
    const kept: string[] = [];
    for (const s of sentences) {
      const low = s.toLowerCase();
      const mentionsEnemySave =
        /спасброс/.test(low) &&
        /(цель|существ|враг|противник|кажд|должн|обязан|соверша|проход|провал|успех)/.test(low);
      const mentionsSaveOutcome =
        /при провале/.test(low) ||
        /при успехе/.test(low) ||
        /проваливш/.test(low) ||
        /преуспевш/.test(low) ||
        /в случае провала/.test(low) ||
        /в случае успеха/.test(low);
      const mentionsEnemyDc =
        /сл\s*(?:спасброс|проверк|захват|толчк|=\s*8)/.test(low) &&
        !/(ваших спасбросков|вы совершаете спасбросок)/.test(low);
      if (mentionsEnemySave || mentionsSaveOutcome || mentionsEnemyDc) {
        continue;
      }
      kept.push(s);
    }
    if (kept.length > 0) keptParas.push(kept.join(' '));
  }
  const result = keptParas.join('\n\n').trim();
  return result || 'Точный эффект на цель определяет Мастер после применения.';
}

export function sanitizeFeatForPlayer(feat: FeatRef): FeatRef {
  const safeDesc = feat.playerDescription?.trim() || buildPlayerSafeFeatureText(feat.dmDescription || feat.description);
  const { dmDescription: _dm, saveAbilityId: _sa, ...rest } = feat;
  return {
    ...rest,
    description: safeDesc,
    playerDescription: safeDesc,
  };
}

export function sanitizeFeatureOptionForPlayer(opt: FeatureOptionRef): FeatureOptionRef {
  const safeDesc = opt.playerDescription?.trim() || buildPlayerSafeFeatureText(opt.dmDescription || opt.description);
  const { dmDescription: _dm, saveAbilityId: _sa, ...rest } = opt;
  return {
    ...rest,
    description: safeDesc,
    playerDescription: safeDesc,
  };
}

export function sanitizeClassFeatureForPlayer(f: ClassFeatureRef): ClassFeatureRef {
  const safeDesc = f.playerDescription?.trim() || buildPlayerSafeFeatureText(f.dmDescription || f.description);
  const { dmDescription: _dm, saveAbilityId: _sa, saveDcAbilityId: _sd, ...rest } = f;
  return {
    ...rest,
    description: safeDesc,
    playerDescription: safeDesc,
  };
}

export function sanitizeSubclassFeatureForPlayer(f: SubclassFeatureRef): SubclassFeatureRef {
  const safeDesc = f.playerDescription?.trim() || buildPlayerSafeFeatureText(f.dmDescription || f.description);
  const { dmDescription: _dm, saveAbilityId: _sa, saveDcAbilityId: _sd, ...rest } = f;
  return {
    ...rest,
    description: safeDesc,
    playerDescription: safeDesc,
  };
}

// ============================================================================
// Class Scaling Helpers
// ============================================================================

export function getMonkMartialArtsDie(level: number): string {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (l >= 17) return '1к12';
  if (l >= 11) return '1к10';
  if (l >= 5) return '1к8';
  return '1к6';
}

export function getMonkUnarmoredSpeedBonus(level: number): number {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (l < 2) return 0;
  if (l >= 18) return 30;
  if (l >= 14) return 25;
  if (l >= 10) return 20;
  if (l >= 6) return 15;
  return 10;
}

export function getBarbarianRageDamage(level: number): number {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (l >= 16) return 4;
  if (l >= 9) return 3;
  return 2;
}

export function getRogueSneakAttackDice(level: number): string {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  return `${Math.ceil(l / 2)}к6`;
}

export function getBardicInspirationDie(level: number): string {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (l >= 15) return '1к12';
  if (l >= 10) return '1к10';
  if (l >= 5) return '1к8';
  return '1к6';
}

export function getSuperiorityDie(level: number): string {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (l >= 18) return '1к12';
  if (l >= 10) return '1к10';
  return '1к8';
}

export function getWeaponMasteryLimit(classId: string, level: number): number {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (classId === 'fighter') {
    if (l >= 16) return 6;
    if (l >= 10) return 5;
    if (l >= 4) return 4;
    return 3;
  }
  if (classId === 'barbarian') {
    if (l >= 10) return 4;
    if (l >= 4) return 3;
    return 2;
  }
  if (classId === 'paladin' || classId === 'ranger' || classId === 'rogue') {
    return 2;
  }
  return 0;
}

export function getFightingStyleLimit(classId: string, subclassId: string | undefined, level: number): number {
  const l = Math.max(1, Math.min(20, Math.floor(level || 1)));
  if (classId === 'fighter') {
    return subclassId === 'fighter-champion' && l >= 7 ? 2 : 1;
  }
  if ((classId === 'paladin' || classId === 'ranger') && l >= 2) {
    return 1;
  }
  return 0;
}

export function getHeroAsiLevels(classId: string, level: number): number[] {
  const base =
    classId === 'fighter'
      ? [4, 6, 8, 12, 14, 16, 19]
      : classId === 'rogue'
        ? [4, 8, 10, 12, 16, 19]
        : [4, 8, 12, 16, 19];
  return base.filter((lvl) => lvl <= level);
}

// ============================================================================
// Choice Groups Requirements (13 classes + subclasses)
// ============================================================================

export interface HeroChoiceGroupSpec {
  groupKey: string;
  label: string;
  sourceFeatureName: string;
  kind: 'fighting_style' | 'weapon_mastery' | 'option_catalog';
  optionKind?: FeatureOptionKind;
  limit: number;
  activeSubLimit?: number;
  swapRule: PreparationSwapMode;
  swapRuleText: string;
  selectedCount: number;
}

export function getHeroFeatureChoiceRequirements(
  player: Pick<PlayerCharacter, 'classId' | 'subclassId' | 'level' | 'featureState'>
): HeroChoiceGroupSpec[] {
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const cid = player.classId;
  const sub = player.subclassId;
  const fs = normalizePlayerFeatureState(player.featureState);
  const groups: HeroChoiceGroupSpec[] = [];

  const styleLimit = getFightingStyleLimit(cid, sub, lvl);
  if (styleLimit > 0) {
    groups.push({
      groupKey: 'fighting_style',
      label: styleLimit > 1 ? 'Боевые стили' : 'Боевой стиль',
      sourceFeatureName: cid === 'fighter' && styleLimit > 1 ? 'Боевой стиль + Чемпион (7 ур.)' : 'Боевой стиль',
      kind: 'fighting_style',
      limit: styleLimit,
      swapRule: 'one',
      swapRuleText: 'Можно заменить 1 при повышении уровня',
      selectedCount: fs.fightingStyleIds.length,
    });
  }

  const masteryLimit = getWeaponMasteryLimit(cid, lvl);
  if (masteryLimit > 0) {
    groups.push({
      groupKey: 'weapon_mastery',
      label: 'Оружейное мастерство',
      sourceFeatureName: 'Оружейное мастерство',
      kind: 'weapon_mastery',
      limit: masteryLimit,
      swapRule: 'full',
      swapRuleText: 'Можно менять после Долгого отдыха',
      selectedCount: fs.weaponMasteryIds.length,
    });
  }

  if (cid === 'warlock') {
    const table = [1, 3, 3, 3, 5, 5, 6, 6, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 10];
    const limit = table[lvl - 1] ?? 1;
    groups.push({
      groupKey: 'invocations',
      label: 'Таинственные воззвания',
      sourceFeatureName: 'Таинственные воззвания',
      kind: 'option_catalog',
      optionKind: 'invocation',
      limit,
      swapRule: 'one',
      swapRuleText: 'Можно заменить 1 при повышении уровня Колдуна',
      selectedCount: (fs.selectedOptionsByGroup.invocations ?? []).length,
    });
  }

  if (cid === 'sorcerer' && lvl >= 2) {
    const limit = lvl >= 17 ? 6 : lvl >= 10 ? 4 : 2;
    groups.push({
      groupKey: 'metamagic',
      label: 'Метамагия',
      sourceFeatureName: 'Метамагия',
      kind: 'option_catalog',
      optionKind: 'metamagic',
      limit,
      swapRule: 'one',
      swapRuleText: 'Можно заменить 1 при повышении уровня Чародея',
      selectedCount: (fs.selectedOptionsByGroup.metamagic ?? []).length,
    });
  }

  if (cid === 'sorcerer' && sub === 'sorcerer-draconic-sorcery' && lvl >= 6) {
    groups.push({
      groupKey: 'sorcerer_draconic_element',
      label: 'Драконье родство со стихией',
      sourceFeatureName: 'Родство со стихией (6 ур.)',
      kind: 'option_catalog',
      optionKind: 'class_choice',
      limit: 1,
      swapRule: 'none',
      swapRuleText: 'Выбирается один раз',
      selectedCount: (fs.selectedOptionsByGroup.sorcerer_draconic_element ?? []).length,
    });
  }

  if (cid === 'fighter' && sub === 'fighter-battle-master' && lvl >= 3) {
    const limit = lvl >= 15 ? 9 : lvl >= 10 ? 7 : lvl >= 7 ? 5 : 3;
    groups.push({
      groupKey: 'maneuvers',
      label: 'Приёмы боя',
      sourceFeatureName: 'Боевое превосходство',
      kind: 'option_catalog',
      optionKind: 'maneuver',
      limit,
      swapRule: 'one',
      swapRuleText: 'Можно заменить 1 при повышении уровня Воина',
      selectedCount: (fs.selectedOptionsByGroup.maneuvers ?? []).length,
    });
  }

  if (cid === 'artificer' && lvl >= 2) {
    const knownLimit = lvl >= 18 ? 8 : lvl >= 14 ? 7 : lvl >= 10 ? 6 : lvl >= 6 ? 5 : 4;
    const activeLimit = lvl >= 18 ? 6 : lvl >= 14 ? 5 : lvl >= 10 ? 4 : lvl >= 6 ? 3 : 2;
    groups.push({
      groupKey: 'artificer_plans',
      label: 'Реплики магических предметов',
      sourceFeatureName: 'Реплики магических предметов',
      kind: 'option_catalog',
      optionKind: 'artificer_plan',
      limit: knownLimit,
      activeSubLimit: activeLimit,
      swapRule: 'one',
      swapRuleText: `Замена 1 схемы на уровне · активных предметов: до ${activeLimit}`,
      selectedCount: (fs.selectedOptionsByGroup.artificer_plans ?? []).length,
    });
  }

  if (cid === 'cleric') {
    groups.push({
      groupKey: 'cleric_order',
      label: 'Божественный орден',
      sourceFeatureName: 'Божественный орден (1 ур.)',
      kind: 'option_catalog',
      optionKind: 'class_choice',
      limit: 1,
      swapRule: 'none',
      swapRuleText: 'Постоянный выбор 1-го уровня',
      selectedCount: (fs.selectedOptionsByGroup.cleric_order ?? []).length,
    });
    if (lvl >= 7) {
      groups.push({
        groupKey: 'cleric_blessed_strikes',
        label: 'Благословенные удары',
        sourceFeatureName: 'Благословенные удары (7 ур.)',
        kind: 'option_catalog',
        optionKind: 'class_choice',
        limit: 1,
        swapRule: 'none',
        swapRuleText: 'Постоянный выбор 7-го уровня',
        selectedCount: (fs.selectedOptionsByGroup.cleric_blessed_strikes ?? []).length,
      });
    }
  }

  if (cid === 'druid') {
    groups.push({
      groupKey: 'druid_order',
      label: 'Природный орден',
      sourceFeatureName: 'Природный орден (1 ур.)',
      kind: 'option_catalog',
      optionKind: 'class_choice',
      limit: 1,
      swapRule: 'none',
      swapRuleText: 'Постоянный выбор 1-го уровня',
      selectedCount: (fs.selectedOptionsByGroup.druid_order ?? []).length,
    });
    if (sub === 'druid-land' && lvl >= 3) {
      groups.push({
        groupKey: 'druid_land_terrain',
        label: 'Местность Круга земли',
        sourceFeatureName: 'Круг земли (3 ур.)',
        kind: 'option_catalog',
        optionKind: 'class_choice',
        limit: 1,
        swapRule: 'full',
        swapRuleText: 'Можно менять после Долгого отдыха',
        selectedCount: (fs.selectedOptionsByGroup.druid_land_terrain ?? []).length,
      });
    }
    if (lvl >= 7) {
      groups.push({
        groupKey: 'druid_elemental_fury',
        label: 'Ярость стихий',
        sourceFeatureName: 'Ярость стихий (7 ур.)',
        kind: 'option_catalog',
        optionKind: 'class_choice',
        limit: 1,
        swapRule: 'none',
        swapRuleText: 'Постоянный выбор 7-го уровня',
        selectedCount: (fs.selectedOptionsByGroup.druid_elemental_fury ?? []).length,
      });
    }
  }

  return groups;
}

// ============================================================================
// Spendable Class & Subclass Resources Tracker (all 13 classes)
// ============================================================================

export interface TrackedClassResource {
  key: string;
  name: string;
  max: number;
  spent: number;
  remaining: number;
  dieLabel?: string;
  recharge: FeatureRecharge;
  isPool?: boolean;
  toggleKey?: string;
  toggleLabel?: string;
  isActive?: boolean;
}

export function getHeroTrackedResources(
  player: Pick<PlayerCharacter, 'classId' | 'subclassId' | 'level' | 'abilities' | 'featureState'>
): TrackedClassResource[] {
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const cid = player.classId;
  const sub = player.subclassId;
  const fs = normalizePlayerFeatureState(player.featureState);
  const out: TrackedClassResource[] = [];

  const push = (spec: {
    key: string;
    name: string;
    max: number;
    dieLabel?: string;
    recharge: FeatureRecharge;
    isPool?: boolean;
    toggleKey?: string;
    toggleLabel?: string;
  }) => {
    const safeMax = Math.max(0, Math.floor(spec.max));
    if (safeMax <= 0) return;
    const spent = Math.max(0, Math.min(safeMax, fs.spentResources[spec.key] ?? 0));
    out.push({
      ...spec,
      max: safeMax,
      spent,
      remaining: safeMax - spent,
      isActive: spec.toggleKey ? Boolean(fs.activeToggles[spec.toggleKey]) : undefined,
    });
  };

  const chaMod = getAbMod(player.abilities?.cha);
  const wisMod = getAbMod(player.abilities?.wis);
  const intMod = getAbMod(player.abilities?.int);

  if (cid === 'barbarian') {
    const rages = lvl >= 17 ? 6 : lvl >= 12 ? 5 : lvl >= 6 ? 4 : lvl >= 3 ? 3 : 2;
    push({
      key: 'rage',
      name: 'Ярость',
      max: rages,
      dieLabel: `+${getBarbarianRageDamage(lvl)} урон`,
      recharge: 'short_one_long_all',
      toggleKey: 'rage',
      toggleLabel: 'В Ярости',
    });
  }

  if (cid === 'fighter') {
    const sw = lvl >= 10 ? 4 : lvl >= 4 ? 3 : 2;
    push({
      key: 'second_wind',
      name: 'Второе дыхание',
      max: sw,
      dieLabel: `1к10 + ${lvl}`,
      recharge: 'short_one_long_all',
    });
    if (lvl >= 2) {
      push({
        key: 'action_surge',
        name: 'Всплеск действий',
        max: lvl >= 17 ? 2 : 1,
        recharge: 'short',
      });
    }
    if (lvl >= 9) {
      push({
        key: 'indomitable',
        name: 'Несгибаемость',
        max: lvl >= 17 ? 3 : lvl >= 13 ? 2 : 1,
        recharge: 'long',
      });
    }
    if (sub === 'fighter-battle-master' && lvl >= 3) {
      push({
        key: 'superiority_dice',
        name: 'Кости превосходства',
        max: lvl >= 15 ? 6 : lvl >= 7 ? 5 : 4,
        dieLabel: getSuperiorityDie(lvl),
        recharge: 'short',
      });
    }
  }

  if (cid === 'monk' && lvl >= 2) {
    push({
      key: 'focus_points',
      name: 'Очки сосредоточенности',
      max: lvl,
      dieLabel: getMonkMartialArtsDie(lvl),
      recharge: 'short',
      isPool: lvl > 10,
    });
    push({
      key: 'uncanny_metabolism',
      name: 'Сверхъестественный метаболизм',
      max: 1,
      recharge: 'long',
    });
  }

  if (cid === 'paladin') {
    push({
      key: 'lay_on_hands',
      name: 'Наложение рук (хиты)',
      max: lvl * 5,
      recharge: 'long',
      isPool: true,
    });
    if (lvl >= 3) {
      push({
        key: 'channel_divinity',
        name: 'Проведение божественности',
        max: lvl >= 11 ? 3 : 2,
        recharge: 'short_one_long_all',
      });
    }
  }

  if (cid === 'ranger') {
    const fe = lvl >= 17 ? 6 : lvl >= 13 ? 5 : lvl >= 9 ? 4 : lvl >= 5 ? 3 : 2;
    push({
      key: 'favored_enemy',
      name: 'Избранный враг (Метка охотника)',
      max: fe,
      recharge: 'long',
    });
    if (lvl >= 10) {
      push({
        key: 'tireless',
        name: 'Неутомимость (врем. ХП)',
        max: Math.max(1, wisMod),
        dieLabel: `1к8 ${fmtMod(wisMod)}`,
        recharge: 'long',
      });
    }
  }

  if (cid === 'rogue' && lvl >= 20) {
    push({
      key: 'stroke_of_luck',
      name: 'Улыбка фортуны',
      max: 1,
      recharge: 'short',
    });
  }

  if (cid === 'bard') {
    push({
      key: 'bardic_inspiration',
      name: 'Бардовское вдохновение',
      max: Math.max(1, chaMod),
      dieLabel: getBardicInspirationDie(lvl),
      recharge: lvl >= 5 ? 'short' : 'long',
    });
  }

  if (cid === 'cleric' && lvl >= 2) {
    push({
      key: 'channel_divinity',
      name: 'Проведение божественности',
      max: lvl >= 18 ? 4 : lvl >= 6 ? 3 : 2,
      recharge: 'short_one_long_all',
    });
    if (lvl >= 10) {
      push({
        key: 'divine_intervention',
        name: 'Божественное вмешательство',
        max: 1,
        recharge: 'long',
      });
    }
  }

  if (cid === 'druid' && lvl >= 2) {
    push({
      key: 'wild_shape',
      name: 'Дикий облик',
      max: lvl >= 17 ? 4 : lvl >= 6 ? 3 : 2,
      recharge: 'short_one_long_all',
      toggleKey: 'wild_shape',
      toggleLabel: 'В Диком облике',
    });
  }

  if (cid === 'sorcerer') {
    push({
      key: 'innate_sorcery',
      name: 'Врождённое чародейство',
      max: 2,
      recharge: 'long',
      toggleKey: 'innate_sorcery',
      toggleLabel: 'Врожд. чародейство (+1 СЛ)',
    });
    if (lvl >= 2) {
      push({
        key: 'sorcery_points',
        name: 'Очки чародейства',
        max: lvl,
        recharge: 'long',
        isPool: lvl > 10,
      });
    }
  }

  if (cid === 'warlock' && lvl >= 2) {
    push({
      key: 'magical_cunning',
      name: 'Магическая хитрость',
      max: 1,
      recharge: 'long',
    });
  }

  if (cid === 'artificer' && lvl >= 7) {
    push({
      key: 'flash_of_genius',
      name: 'Вспышка гениальности',
      max: Math.max(1, intMod),
      dieLabel: fmtMod(Math.max(1, intMod)),
      recharge: 'long',
    });
  }

  return out;
}

export function applyRestToFeatureState(
  player: Pick<PlayerCharacter, 'classId' | 'subclassId' | 'level' | 'abilities' | 'featureState'>,
  restType: 'short' | 'long'
): PlayerFeatureState {
  const fs = normalizePlayerFeatureState(player.featureState);
  const resources = getHeroTrackedResources(player);
  const nextSpent = { ...fs.spentResources };

  for (const res of resources) {
    const cur = nextSpent[res.key] ?? 0;
    if (restType === 'long') {
      delete nextSpent[res.key];
    } else {
      if (res.recharge === 'short') {
        delete nextSpent[res.key];
      } else if (res.recharge === 'short_one_long_all' && cur > 0) {
        const after = Math.max(0, cur - 1);
        if (after === 0) delete nextSpent[res.key];
        else nextSpent[res.key] = after;
      }
    }
  }

  const nextSwap = { ...(fs.swapAllowance ?? {}) };
  if (restType === 'long') {
    if (getWeaponMasteryLimit(player.classId, player.level) > 0) {
      nextSwap.weapon_mastery = 'full';
    }
    if (player.classId === 'druid' && player.subclassId === 'druid-land' && player.level >= 3) {
      nextSwap.druid_land_terrain = 'full';
    }
  }

  return {
    ...fs,
    spentResources: nextSpent,
    activeToggles: restType === 'long' ? {} : fs.activeToggles,
    swapAllowance: nextSwap,
  };
}

export function applyLevelUpToFeatureState(
  player: Pick<PlayerCharacter, 'classId' | 'subclassId' | 'level' | 'featureState'>
): PlayerFeatureState {
  const fs = normalizePlayerFeatureState(player.featureState);
  const nextSwap = { ...(fs.swapAllowance ?? {}) };
  const groups = getHeroFeatureChoiceRequirements(player);
  for (const g of groups) {
    if (g.swapRule === 'full') nextSwap[g.groupKey] = 'full';
    else if (g.swapRule === 'one' && nextSwap[g.groupKey] !== 'full') nextSwap[g.groupKey] = 'one';
  }
  return { ...fs, swapAllowance: nextSwap };
}

// ============================================================================
// Feature Metadata Inference (for all 500 class & subclass features)
// ============================================================================

export interface InferredFeatureMeta {
  actionType: FeatureActionType;
  resourceKey: string | null;
  resourceCost: number;
  recharge: FeatureRecharge;
  saveAbilityId: string | null;
  saveDcAbilityId: string | null;
  toggleKey: string | null;
}

const SAVE_STEMS: Array<[string, string]> = [
  ['сил', 'str'],
  ['ловкост', 'dex'],
  ['телослож', 'con'],
  ['интеллект', 'int'],
  ['мудрост', 'wis'],
  ['харизм', 'cha'],
];

export function inferFeatureMetadata(
  feature: Pick<
    ClassFeatureRef,
    | 'classId'
    | 'name'
    | 'description'
    | 'dmDescription'
    | 'actionType'
    | 'resourceKey'
    | 'resourceCost'
    | 'recharge'
    | 'saveAbilityId'
    | 'saveDcAbilityId'
  >
): InferredFeatureMeta {
  const nameLow = feature.name.trim().toLowerCase();
  const text = (feature.dmDescription || feature.description || '').toLowerCase();

  let actionType: FeatureActionType = feature.actionType ?? 'passive';
  if (!feature.actionType) {
    if (/бонусным действием/.test(text)) actionType = 'bonus';
    else if (/в качестве реакции|своей реакцией|реакцией/.test(text)) actionType = 'reaction';
    else if (/потратить действие|действием магии|в качестве действия/.test(text)) actionType = 'action';
    else if (/раз в (?:каждый )?ваш ход|при попадании/.test(text)) actionType = 'free';
  }

  let resourceKey: string | null = feature.resourceKey ?? null;
  let resourceCost = feature.resourceCost ?? 1;
  let recharge: FeatureRecharge = feature.recharge ?? 'none';
  let toggleKey: string | null = null;

  if (!resourceKey) {
    if (feature.classId === 'barbarian' && nameLow === 'ярость') {
      resourceKey = 'rage';
      recharge = 'short_one_long_all';
      toggleKey = 'rage';
      actionType = 'bonus';
    } else if (feature.classId === 'fighter' && nameLow.includes('второе дыхание')) {
      resourceKey = 'second_wind';
      recharge = 'short_one_long_all';
      actionType = 'bonus';
    } else if (feature.classId === 'fighter' && nameLow.includes('всплеск действий')) {
      resourceKey = 'action_surge';
      recharge = 'short';
      actionType = 'free';
    } else if (feature.classId === 'fighter' && nameLow.includes('несгибаемость')) {
      resourceKey = 'indomitable';
      recharge = 'long';
      actionType = 'free';
    } else if (feature.classId === 'monk' && (nameLow.includes('ошеломляющий удар') || nameLow.includes('сосредоточен'))) {
      resourceKey = 'focus_points';
      recharge = 'short';
    } else if (feature.classId === 'paladin' && nameLow.includes('наложение рук')) {
      resourceKey = 'lay_on_hands';
      resourceCost = 5;
      recharge = 'long';
      actionType = 'bonus';
    } else if ((feature.classId === 'cleric' || feature.classId === 'paladin') && nameLow.includes('проведение божественност')) {
      resourceKey = 'channel_divinity';
      recharge = 'short_one_long_all';
    } else if (feature.classId === 'druid' && nameLow.includes('дикий облик')) {
      resourceKey = 'wild_shape';
      recharge = 'short_one_long_all';
      toggleKey = 'wild_shape';
      actionType = 'bonus';
    } else if (feature.classId === 'bard' && nameLow.includes('бардовское вдохновение')) {
      resourceKey = 'bardic_inspiration';
      recharge = 'short';
      actionType = 'bonus';
    } else if (feature.classId === 'sorcerer' && nameLow.includes('врождённое чародейство')) {
      resourceKey = 'innate_sorcery';
      recharge = 'long';
      toggleKey = 'innate_sorcery';
      actionType = 'bonus';
    } else if (feature.classId === 'sorcerer' && nameLow.includes('источник магии')) {
      resourceKey = 'sorcery_points';
      recharge = 'long';
    } else if (feature.classId === 'ranger' && nameLow.includes('избранный враг')) {
      resourceKey = 'favored_enemy';
      recharge = 'long';
      actionType = 'bonus';
    } else if (feature.classId === 'warlock' && nameLow.includes('магическая хитрость')) {
      resourceKey = 'magical_cunning';
      recharge = 'long';
    } else if (feature.classId === 'artificer' && nameLow.includes('вспышка гениальности')) {
      resourceKey = 'flash_of_genius';
      recharge = 'long';
      actionType = 'reaction';
    } else if (feature.classId === 'cleric' && nameLow.includes('божественное вмешательство')) {
      resourceKey = 'divine_intervention';
      recharge = 'long';
      actionType = 'action';
    }
  }

  let saveAbilityId: string | null = feature.saveAbilityId ?? null;
  if (!saveAbilityId && /спасброс/.test(text)) {
    const m = text.match(/спасброс[а-я]*\s+([а-я]+)/);
    if (m) {
      for (const [stem, abId] of SAVE_STEMS) {
        if (m[1].startsWith(stem)) {
          saveAbilityId = abId;
          break;
        }
      }
    }
  }

  let saveDcAbilityId: string | null = feature.saveDcAbilityId ?? null;
  if (!saveDcAbilityId && saveAbilityId) {
    if (feature.classId === 'monk') saveDcAbilityId = 'wis';
    else if (feature.classId === 'rogue') saveDcAbilityId = 'dex';
    else if (feature.classId === 'barbarian') saveDcAbilityId = 'str';
    else if (feature.classId === 'fighter') saveDcAbilityId = 'str';
    else if (feature.classId === 'wizard' || feature.classId === 'artificer') saveDcAbilityId = 'int';
    else if (feature.classId === 'cleric' || feature.classId === 'druid' || feature.classId === 'ranger') saveDcAbilityId = 'wis';
    else if (feature.classId === 'bard' || feature.classId === 'paladin' || feature.classId === 'sorcerer' || feature.classId === 'warlock') saveDcAbilityId = 'cha';
  }

  return {
    actionType,
    resourceKey,
    resourceCost,
    recharge,
    saveAbilityId,
    saveDcAbilityId,
    toggleKey,
  };
}

// ============================================================================
// Automated Combat Modifiers (AC, Attack, Damage, Speed, Saves, Monk Arts!)
// ============================================================================

export function hasFightingStyle(
  player: Pick<PlayerCharacter, 'featureState' | 'featIds'>,
  slugKeyword: string
): boolean {
  const fs = normalizePlayerFeatureState(player.featureState);
  const all = [...fs.fightingStyleIds, ...(player.featIds ?? [])];
  const kw = slugKeyword.toLowerCase();
  return all.some((id) => id.toLowerCase().includes(kw));
}

function getEquippedArmorSummary(
  inventory: InventoryItem[] | undefined,
  armors: GameCatalogs['armors']
) {
  let hasArmor = false;
  let hasHeavyArmor = false;
  let hasShield = false;
  for (const item of inventory ?? []) {
    if (!item.equipped || item.category !== 'armor') continue;
    const cat =
      item.armorCategory ||
      armors.find((a) => a.id === item.catalogItemId || a.name.toLowerCase() === item.name.toLowerCase())?.category;
    if (cat === 'shield') hasShield = true;
    else {
      hasArmor = true;
      if (cat === 'heavy') hasHeavyArmor = true;
    }
  }
  return { hasArmor, hasHeavyArmor, hasShield };
}

export function isMonkWeapon(
  item: InventoryItem,
  catalogs: Pick<GameCatalogs, 'weapons'>
): boolean {
  if (item.category !== 'weapon') return false;
  const wpRef = catalogs.weapons.find(
    (w) => w.id === item.catalogItemId || w.name.toLowerCase() === item.name.toLowerCase()
  );
  const rangeType = item.weaponRangeType || wpRef?.rangeType || 'melee';
  if (rangeType !== 'melee') return false;
  const cat = item.weaponCategory || wpRef?.category || 'simple';
  if (cat === 'simple') return true;
  const propIds = item.propertyIds ?? wpRef?.propertyIds ?? [];
  const propsText = `${item.properties || ''} ${wpRef?.properties || ''}`.toLowerCase();
  return propIds.includes('prop-light') || /л[её]гк/.test(propsText);
}

export interface HeroCombatModifiers {
  acBonus: number;
  acBonusParts: string[];
  speedBonusFt: number;
  speedBonusParts: string[];
  saveBonusAll: number;
  saveBonusParts: string[];
  spellSaveDcBonus: number;
  rage: {
    hasFeature: boolean;
    active: boolean;
    blockedByHeavyArmor: boolean;
    damageBonus: number;
  };
  martialArts: {
    hasFeature: boolean;
    active: boolean;
    inactiveReason: string | null;
    die: string;
    usesDex: boolean;
    grappleShoveDc: number;
    grappleShoveDcFormula: string;
  };
  unarmedStrike: {
    attackBonus: number;
    attackFormula: string;
    damageFormula: string;
    bonusActionAvailable: boolean;
    note?: string;
  };
  sneakAttack: {
    hasFeature: boolean;
    dice: string;
  };
  activeFightingStyleNames: string[];
}

export function computeHeroCombatModifiers(
  player: Pick<
    PlayerCharacter,
    'classId' | 'subclassId' | 'level' | 'abilities' | 'inventory' | 'conditions' | 'featureState' | 'featIds'
  >,
  catalogs: Pick<GameCatalogs, 'armors' | 'weapons' | 'feats'>
): HeroCombatModifiers {
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const pb = getPb(lvl);
  const strMod = getAbMod(player.abilities?.str);
  const dexMod = getAbMod(player.abilities?.dex);
  const chaMod = getAbMod(player.abilities?.cha);
  const fs = normalizePlayerFeatureState(player.featureState);
  const armorInfo = getEquippedArmorSummary(player.inventory, catalogs.armors);
  const activeReplicas = new Set(fs.activeReplicaIds ?? []);

  const acBonusParts: string[] = [];
  let acBonus = 0;

  if (hasFightingStyle(player, 'defense') && armorInfo.hasArmor) {
    acBonus += 1;
    acBonusParts.push('+1 (Боевой стиль: Оборона)');
  }
  if (activeReplicas.has('opt-plan-armor-1') && armorInfo.hasArmor) {
    acBonus += 1;
    acBonusParts.push('+1 (Реплика: Доспех +1)');
  }
  if (activeReplicas.has('opt-plan-shield-1') && armorInfo.hasShield) {
    acBonus += 1;
    acBonusParts.push('+1 (Реплика: Щит +1)');
  }
  if (activeReplicas.has('opt-plan-cloak-of-protection')) {
    acBonus += 1;
    acBonusParts.push('+1 (Реплика: Плащ защиты)');
  }
  if (activeReplicas.has('opt-plan-ring-of-protection')) {
    acBonus += 1;
    acBonusParts.push('+1 (Реплика: Кольцо защиты)');
  }
  if (activeReplicas.has('opt-plan-bracers-of-defense') && !armorInfo.hasArmor && !armorInfo.hasShield) {
    acBonus += 2;
    acBonusParts.push('+2 (Реплика: Наручи защиты)');
  }

  const speedBonusParts: string[] = [];
  let speedBonusFt = 0;
  if (player.classId === 'barbarian' && lvl >= 5 && !armorInfo.hasHeavyArmor) {
    speedBonusFt += 10;
    speedBonusParts.push('+10 фт. (Быстрое передвижение)');
  }
  if (player.classId === 'monk' && lvl >= 2 && !armorInfo.hasArmor && !armorInfo.hasShield) {
    const bonus = getMonkUnarmoredSpeedBonus(lvl);
    speedBonusFt += bonus;
    speedBonusParts.push(`+${bonus} фт. (Движение без доспехов)`);
  }
  if (player.classId === 'ranger' && lvl >= 6 && !armorInfo.hasHeavyArmor) {
    speedBonusFt += 10;
    speedBonusParts.push('+10 фт. (Бродяга)');
  }

  const saveBonusParts: string[] = [];
  let saveBonusAll = 0;
  if (player.classId === 'paladin' && lvl >= 6) {
    const aura = Math.max(1, chaMod);
    saveBonusAll += aura;
    saveBonusParts.push(`+${aura} (Аура защиты)`);
  }
  if (activeReplicas.has('opt-plan-cloak-of-protection')) {
    saveBonusAll += 1;
    saveBonusParts.push('+1 (Плащ защиты)');
  }
  if (activeReplicas.has('opt-plan-ring-of-protection')) {
    saveBonusAll += 1;
    saveBonusParts.push('+1 (Кольцо защиты)');
  }

  const spellSaveDcBonus = fs.activeToggles.innate_sorcery ? 1 : 0;

  // Barbarian Rage
  const hasRageCondition = (player.conditions ?? []).some((c) => c.toLowerCase().includes('ярост'));
  const rageActive = Boolean(fs.activeToggles.rage || hasRageCondition);
  const rageDamage = player.classId === 'barbarian' ? getBarbarianRageDamage(lvl) : 0;

  // Monk Martial Arts
  const isMonk = player.classId === 'monk';
  const equippedWeapons = (player.inventory ?? []).filter((i) => i.equipped && i.category === 'weapon');
  const nonMonkWeapon = isMonk ? equippedWeapons.find((w) => !isMonkWeapon(w, catalogs)) : undefined;
  let maInactiveReason: string | null = null;
  if (isMonk) {
    if (armorInfo.hasArmor || armorInfo.hasShield) {
      maInactiveReason = 'Надет доспех или щит';
    } else if (nonMonkWeapon) {
      maInactiveReason = `В руках не монашеское оружие («${nonMonkWeapon.name}»)`;
    }
  }
  const maActive = isMonk && !maInactiveReason;
  const maDie = getMonkMartialArtsDie(lvl);
  const maUsesDex = maActive && dexMod > strMod;
  const maAbMod = maUsesDex ? dexMod : strMod;
  const maAbLabel = maUsesDex ? 'ЛОВ' : 'СИЛ';
  const grappleShoveDc = 8 + pb + maAbMod;

  // Unarmed Strike calculation
  const hasUnarmedStyle = hasFightingStyle(player, 'unarmed-fighting');
  const bothHandsEmpty = equippedWeapons.length === 0 && !armorInfo.hasShield;
  let unarmedAtkMod = strMod;
  let unarmedAtkLabel = 'СИЛ';
  let unarmedDie = '';
  let unarmedNote: string | undefined;

  if (maActive) {
    unarmedAtkMod = maAbMod;
    unarmedAtkLabel = maAbLabel;
    unarmedDie = maDie;
    unarmedNote = 'Боевые искусства: доступен доп. безоружный удар Бонусным действием.';
  } else if (hasUnarmedStyle) {
    unarmedDie = bothHandsEmpty ? '1к8' : '1к6';
    unarmedNote = bothHandsEmpty
      ? 'Сражение без оружия (обе руки свободны: 1к8).'
      : 'Сражение без оружия (1к6).';
  }

  const rageBonusOnUnarmed = rageActive && !armorInfo.hasHeavyArmor && unarmedAtkLabel === 'СИЛ' ? rageDamage : 0;
  const totalUnarmedDmgMod = unarmedAtkMod + rageBonusOnUnarmed;
  const unarmedDamageFormula = unarmedDie
    ? `${unarmedDie}${totalUnarmedDmgMod !== 0 ? ` ${fmtMod(totalUnarmedDmgMod)}` : ''}`
    : `${Math.max(1, 1 + totalUnarmedDmgMod)} дробящ.`;

  const featMap = new Map((catalogs.feats ?? []).map((f) => [f.id, f]));
  const activeFightingStyleNames = fs.fightingStyleIds
    .map((id) => featMap.get(id)?.name)
    .filter((n): n is string => Boolean(n));

  return {
    acBonus,
    acBonusParts,
    speedBonusFt,
    speedBonusParts,
    saveBonusAll,
    saveBonusParts,
    spellSaveDcBonus,
    rage: {
      hasFeature: player.classId === 'barbarian',
      active: rageActive,
      blockedByHeavyArmor: armorInfo.hasHeavyArmor,
      damageBonus: rageDamage,
    },
    martialArts: {
      hasFeature: isMonk,
      active: maActive,
      inactiveReason: maInactiveReason,
      die: maDie,
      usesDex: maUsesDex,
      grappleShoveDc,
      grappleShoveDcFormula: `8 + ${pb} (БМ) ${fmtMod(maAbMod)} (${maAbLabel})`,
    },
    unarmedStrike: {
      attackBonus: pb + unarmedAtkMod,
      attackFormula: `1к20 ${fmtMod(pb + unarmedAtkMod)} (${pb} БМ ${fmtMod(unarmedAtkMod)} ${unarmedAtkLabel})`,
      damageFormula: unarmedDamageFormula,
      bonusActionAvailable: maActive,
      note: unarmedNote,
    },
    sneakAttack: {
      hasFeature: player.classId === 'rogue',
      dice: getRogueSneakAttackDice(lvl),
    },
    activeFightingStyleNames,
  };
}

export interface WeaponAttackBreakdown {
  attackBonus: number;
  attackFormula: string;
  damageDice: string;
  damageBonus: number;
  damageFormula: string;
  notes: string[];
  hasMasterySelected: boolean;
  isMonkWeaponActive: boolean;
  sneakAttackDice: string | null;
}

function maxDieSides(dice: string): number {
  const m = dice.match(/(\d+)[кd](\d+)/i);
  if (!m) return 0;
  return Number(m[1]) * Number(m[2]);
}

export function computeWeaponAttackBreakdown(
  item: InventoryItem,
  player: Pick<
    PlayerCharacter,
    'classId' | 'subclassId' | 'level' | 'abilities' | 'inventory' | 'conditions' | 'featureState' | 'featIds'
  >,
  catalogs: Pick<GameCatalogs, 'armors' | 'weapons' | 'feats'>,
  options?: { isProficient?: boolean; isOffhandBonus?: boolean; isThrown?: boolean }
): WeaponAttackBreakdown {
  const mods = computeHeroCombatModifiers(player, catalogs);
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const pb = options?.isProficient === false ? 0 : getPb(lvl);
  const strMod = getAbMod(player.abilities?.str);
  const dexMod = getAbMod(player.abilities?.dex);
  const fs = normalizePlayerFeatureState(player.featureState);
  const activeReplicas = new Set(fs.activeReplicaIds ?? []);

  const wpRef = catalogs.weapons.find(
    (w) => w.id === item.catalogItemId || w.name.toLowerCase() === item.name.toLowerCase()
  );
  const rangeType = item.weaponRangeType || wpRef?.rangeType || 'melee';
  const propIds = item.propertyIds ?? wpRef?.propertyIds ?? [];
  const propsText = `${item.properties || ''} ${wpRef?.properties || ''}`.toLowerCase();

  const isFinesse = propIds.includes('prop-finesse') || /фехтовальн/.test(propsText);
  const isTwoHanded = propIds.includes('prop-two-handed') || /двуручн/.test(propsText);
  const isVersatile = propIds.includes('prop-versatile') || /универсальн/.test(propsText);
  const isThrown = options?.isThrown || propIds.includes('prop-thrown') || /метательн/.test(propsText);
  const isMonkWpActive = mods.martialArts.active && isMonkWeapon(item, catalogs);

  // Pick ability modifier
  let abMod = strMod;
  let abLabel = 'СИЛ';
  if (rangeType === 'ranged') {
    abMod = dexMod;
    abLabel = 'ЛОВ';
  } else if ((isFinesse || isMonkWpActive) && dexMod > strMod) {
    abMod = dexMod;
    abLabel = 'ЛОВ';
  }

  let attackBonus = pb + abMod;
  const atkParts: string[] = [];
  if (pb > 0) atkParts.push(`${pb} БМ`);
  atkParts.push(`${fmtMod(abMod)} ${abLabel}`);

  const baseDice = (item.damage || wpRef?.damage || '1к4').split(/\s+/)[0];
  let damageDice = baseDice;
  const notes: string[] = [];

  if (isMonkWpActive && maxDieSides(mods.martialArts.die) > maxDieSides(baseDice)) {
    damageDice = mods.martialArts.die;
    notes.push(`Кость Боевых искусств (${mods.martialArts.die} вместо ${baseDice})`);
  }

  let damageBonus = abMod;
  const dmgParts: string[] = [];

  // Offhand light weapon bonus attack
  if (options?.isOffhandBonus) {
    if (hasFightingStyle(player, 'two-weapon-fighting')) {
      dmgParts.push(`${fmtMod(abMod)} ${abLabel} (Сраж. двумя оружиями)`);
    } else if (abMod > 0) {
      damageBonus = 0;
      notes.push('Доп. атака Лёгким: без положит. мод. к урону');
    } else {
      dmgParts.push(`${fmtMod(abMod)} ${abLabel}`);
    }
  } else {
    dmgParts.push(`${fmtMod(abMod)} ${abLabel}`);
  }

  // Fighting styles
  if (rangeType === 'ranged' && hasFightingStyle(player, 'archery')) {
    attackBonus += 2;
    atkParts.push('+2 Стрельба');
  }

  const equippedWeaponsCount = (player.inventory ?? []).filter(
    (i) => i.equipped && i.category === 'weapon'
  ).length;
  if (
    rangeType === 'melee' &&
    !isTwoHanded &&
    equippedWeaponsCount === 1 &&
    hasFightingStyle(player, 'dueling')
  ) {
    damageBonus += 2;
    dmgParts.push('+2 Дуэлянт');
  }

  if (isThrown && options?.isThrown && hasFightingStyle(player, 'thrown-weapon-fighting')) {
    damageBonus += 2;
    dmgParts.push('+2 Метательное');
  }

  if ((isTwoHanded || isVersatile) && hasFightingStyle(player, 'great-weapon-fighting')) {
    notes.push('Сраж. большим оружием: 1 и 2 на костях урона считаются за 3');
  }

  // Barbarian Rage damage
  if (mods.rage.active && !mods.rage.blockedByHeavyArmor && rangeType === 'melee' && abLabel === 'СИЛ') {
    damageBonus += mods.rage.damageBonus;
    dmgParts.push(`+${mods.rage.damageBonus} Ярость`);
  }

  // Paladin Radiant Strikes (lvl 11+)
  if (player.classId === 'paladin' && lvl >= 11 && rangeType === 'melee') {
    notes.push('Сияющие удары: +1к8 урона излучением');
  }

  // Cleric Divine Strike / Druid Primal Strike
  if (
    player.classId === 'cleric' &&
    lvl >= 7 &&
    (fs.selectedOptionsByGroup.cleric_blessed_strikes ?? []).includes('opt-cleric-strike-divine')
  ) {
    notes.push(`Божественный удар (1/ход): +${lvl >= 14 ? '2к8' : '1к8'} излучением/некротикой`);
  }
  if (
    player.classId === 'druid' &&
    lvl >= 7 &&
    (fs.selectedOptionsByGroup.druid_elemental_fury ?? []).includes('opt-druid-fury-primal')
  ) {
    notes.push(`Первобытный удар (1/ход): +${lvl >= 15 ? '2к8' : '1к8'} стихийного`);
  }

  // Artificer active weapon replica hint
  if (activeReplicas.has('opt-plan-weapon-1') || activeReplicas.has('opt-plan-repeating-shot') || activeReplicas.has('opt-plan-returning-weapon')) {
    notes.push('Активна реплика оружия +1 (учтите, если применяется к этому оружию)');
  }

  // Rogue Sneak Attack
  const sneakAttackDice =
    mods.sneakAttack.hasFeature && (rangeType === 'ranged' || isFinesse)
      ? mods.sneakAttack.dice
      : null;

  const hasMasterySelected = Boolean(
    (wpRef && fs.weaponMasteryIds.includes(wpRef.id)) ||
      (item.catalogItemId && fs.weaponMasteryIds.includes(item.catalogItemId))
  );

  return {
    attackBonus,
    attackFormula: `1к20 ${fmtMod(attackBonus)} (${atkParts.join(' ')})`,
    damageDice,
    damageBonus,
    damageFormula: `${damageDice}${damageBonus !== 0 ? ` ${fmtMod(damageBonus)}` : ''}${
      dmgParts.length > 0 ? ` (${dmgParts.join(' ')})` : ''
    }`,
    notes,
    hasMasterySelected,
    isMonkWeaponActive: isMonkWpActive,
    sneakAttackDice,
  };
}

// ============================================================================
// Feature Eligibility Evaluation (for DM & Player UIs)
// ============================================================================

export interface FeatureEvaluation {
  canUse: boolean;
  blockers: string[];
  warnings: string[];
  meta: InferredFeatureMeta;
  resource: TrackedClassResource | null;
  saveDc: number | null;
  saveDcFormula: string | null;
}

export function evaluateFeatureUsage(
  player: PlayerCharacter,
  feature: ClassFeatureRef | SubclassFeatureRef,
  catalogs: Pick<GameCatalogs, 'armors' | 'weapons' | 'feats' | 'abilities'>
): FeatureEvaluation {
  const meta = inferFeatureMetadata(feature);
  const resources = getHeroTrackedResources(player);
  const resource = meta.resourceKey
    ? resources.find((r) => r.key === meta.resourceKey) ?? null
    : null;
  const mods = computeHeroCombatModifiers(player, catalogs);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (player.level < feature.level) {
    blockers.push(`Требуется ${feature.level}-й уровень.`);
  }
  if (player.hp <= 0) {
    blockers.push('У героя 0 хитов.');
  }

  const condLow = (player.conditions ?? []).map((c) => c.toLowerCase());
  const isIncap = condLow.some((c) =>
    /недееспособ|бессознат|парализ|окаменев|ошеломл|мёртв|мертв/.test(c)
  );
  if (isIncap && meta.actionType !== 'passive') {
    blockers.push('Герой недееспособен (не может совершать действия).');
  }

  if (resource && resource.remaining < meta.resourceCost) {
    blockers.push(
      `Недостаточно ресурса «${resource.name}» (${resource.remaining}/${resource.max}).`
    );
  }

  const nameLow = feature.name.toLowerCase();
  if (feature.classId === 'barbarian' && nameLow === 'ярость' && mods.rage.blockedByHeavyArmor) {
    blockers.push('Нельзя впасть в Ярость в Тяжёлом доспехе.');
  }
  if (feature.classId === 'barbarian' && nameLow === 'ярость' && player.spellcasting?.activeConcentration) {
    warnings.push(
      `Активация Ярости сбросит концентрацию на «${player.spellcasting.activeConcentration.spellName}».`
    );
  }
  if (feature.classId === 'monk' && nameLow.includes('боевые искусства') && !mods.martialArts.active && mods.martialArts.inactiveReason) {
    blockers.push(`Неактивно: ${mods.martialArts.inactiveReason}.`);
  }

  let saveDc: number | null = null;
  let saveDcFormula: string | null = null;
  if (meta.saveAbilityId && meta.saveDcAbilityId) {
    const pb = getPb(player.level);
    const abMod = getAbMod(player.abilities?.[meta.saveDcAbilityId]);
    const abShort =
      catalogs.abilities.find((a) => a.id === meta.saveDcAbilityId)?.shortName ||
      meta.saveDcAbilityId.toUpperCase();
    saveDc = 8 + pb + abMod;
    saveDcFormula = `8 + ${pb} (БМ) ${fmtMod(abMod)} (${abShort})`;
  }

  return {
    canUse: blockers.length === 0,
    blockers,
    warnings,
    meta,
    resource,
    saveDc,
    saveDcFormula,
  };
}
