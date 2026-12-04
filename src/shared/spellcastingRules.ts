import type {
  GameCatalogs,
  GearItemRef,
  InventoryItem,
  PlayerCharacter,
  PlayerSpellcastingState,
  PreparationSwapMode,
  SpellAoeShape,
  SpellCastingTimeKind,
  SpellMaterialComponentRef,
  SpellRef,
  SpellcastingFocusType,
} from './types.ts';

// ============================================================================
// Constants & Label Helpers
// ============================================================================

export const SPELLBOOK_GEAR_ID = 'gear-spellbook';

export const SPELL_FOCUS_LABELS: Record<SpellcastingFocusType, string> = {
  arcane: 'Магическая фокусировка',
  holy_symbol: 'Священный символ',
  druidic: 'Друидическая фокусировка',
  instrument: 'Музыкальный инструмент',
  artisan_tools: 'Инструменты (вора / ремесленные)',
};

export const SPELL_SCHOOLS = [
  'Воплощение',
  'Вызов',
  'Иллюзия',
  'Некромантия',
  'Ограждение',
  'Очарование',
  'Преобразование',
  'Прорицание',
] as const;

export const SPELL_CASTING_TIME_LABELS: Record<SpellCastingTimeKind, string> = {
  action: 'Действие',
  bonus: 'Бонусное действие',
  reaction: 'Реакция',
  minute: 'Минуты',
  hour: 'Часы',
  special: 'Особое',
};

export const SPELL_AOE_LABELS: Record<SpellAoeShape, string> = {
  sphere: 'Сфера',
  cone: 'Конус',
  cube: 'Куб',
  line: 'Линия',
  cylinder: 'Цилиндр',
  emanation: 'Эманация',
};

export const DEFAULT_SPELLCASTING_GEAR_ITEMS: GearItemRef[] = [
  {
    id: SPELLBOOK_GEAR_ID,
    name: 'Книга заклинаний',
    kind: 'spellbook',
    price: '50 зм',
    weight: '3 фнт.',
    description:
      'Обязательная книга Волшебника (вес 3 фнт.). Содержит записанные заклинания, из которых подготавливается список на день и сотворяются ритуалы. Без неё нельзя менять подготовленные заклинания и записывать новые.',
  },
  {
    id: 'gear-focus-arcane',
    name: 'Магическая фокусировка',
    kind: 'spellcasting_focus',
    focusType: 'arcane',
    price: '10 зм',
    weight: '1 фнт.',
    description:
      'Жезл, посох, кристалл или сфера. Заклинательная фокусировка для Волшебника, Чародея, Колдуна, Мистического рыцаря и Мистического ловкача.',
  },
  {
    id: 'gear-focus-holy',
    name: 'Священный символ',
    kind: 'spellcasting_focus',
    focusType: 'holy_symbol',
    price: '5 зм',
    weight: '1 фнт.',
    description:
      'Амулет, эмблема или реликварий. Заклинательная фокусировка для Жреца и Паладина.',
  },
  {
    id: 'gear-focus-druidic',
    name: 'Друидическая фокусировка',
    kind: 'spellcasting_focus',
    focusType: 'druidic',
    price: '10 зм',
    weight: '1 фнт.',
    description:
      'Веточка омелы, тисовая палочка или деревянный посох. Заклинательная фокусировка для Друида и Следопыта.',
  },
  {
    id: 'gear-focus-instrument',
    name: 'Музыкальный инструмент (фокусировка)',
    kind: 'spellcasting_focus',
    focusType: 'instrument',
    price: '15 зм',
    weight: '2 фнт.',
    description: 'Лютня, флейта или лира. Заклинательная фокусировка для Барда.',
  },
  {
    id: 'gear-focus-tools',
    name: 'Инструменты изобретателя (фокусировка)',
    kind: 'spellcasting_focus',
    focusType: 'artisan_tools',
    price: '25 зм',
    weight: '2 фнт.',
    description:
      'Инструменты вора или набор ремесленных инструментов. Заклинательная фокусировка для Изобретателя (Артефактора).',
  },
];

// ============================================================================
// Official D&D 2024 Progression Tables (Levels 1..20)
// ============================================================================

/** Full caster slot counts [1st..9th] indexed by level 1..20 (index 0 = lvl 1) */
const FULL_CASTER_SLOTS: number[][] = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 1
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 2
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 3
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 4
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 5
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 6
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 7
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // 8
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // 9
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // 10
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 11
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 12
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 13
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 14
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 15
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1], // 20
];

/** Half caster slot counts (D&D 2024: starts at lvl 1 for Paladin, Ranger, Artificer) */
const HALF_CASTER_SLOTS: number[][] = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 1
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 2
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 4
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 5
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 6
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 7
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 8
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 9
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 10
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 11
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 12
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 13
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 14
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // 15
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // 16
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // 17
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // 18
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // 19
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // 20
];

/** Third caster slot counts (Eldritch Knight, Arcane Trickster — starts at lvl 3) */
const THIRD_CASTER_SLOTS: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // 1
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // 2
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 4
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 5
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 6
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 7
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 8
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 9
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 10
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 11
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 12
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 13
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 14
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 15
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 16
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 17
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 18
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 19
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 20
];

/** Warlock Pact Magic table (levels 1..20) */
const WARLOCK_PACT_SLOTS = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4];
const WARLOCK_PACT_LEVEL = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];

/** Official D&D 2024 Prepared Spells count by class (levels 1..20) */
const PREPARED_FULL_WIZ_CLR_DRU = [
  4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
];
// Wizard in PHB 2024: 4,5,6,7,9,10,11,12,14,15,16,16,17,18,19,21,22,23,24,25
const PREPARED_WIZARD_2024 = [
  4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25,
];
const PREPARED_BARD_2024 = [
  4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
];
const PREPARED_SORCERER_2024 = [
  2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
];
const PREPARED_WARLOCK_2024 = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
];
const PREPARED_HALF_2024 = [
  2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15,
];
const PREPARED_THIRD_2024 = [
  0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13,
];

/** Official D&D 2024 Cantrips Known by class (levels 1..20) */
const CANTRIPS_WIZ_CLR = [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
const CANTRIPS_DRU_BRD_WLK_ART = [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4];
const CANTRIPS_SORCERER = [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6];
const CANTRIPS_EK = [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3];
const CANTRIPS_AT = [0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4];
const CANTRIPS_NONE = Array(20).fill(0) as number[];

export interface HeroSpellcastingProfile {
  isSpellcaster: boolean;
  /** Which class feature grants spellcasting */
  sourceLabel: string;
  /** Spellcasting ability id ('int' | 'wis' | 'cha') */
  abilityId: string;
  abilityShort: string;
  abilityName: string;
  focusType: SpellcastingFocusType;
  focusLabel: string;
  /** Class spell lists the hero may choose from */
  allowedListClassIds: string[];
  /** True only for Wizard (needs Spellbook 3 lb in inventory) */
  requiresSpellbook: boolean;
  /** Expected baseline spellbook count (6 at lvl 1, +2 per additional Wizard level; DM can add scrolls above this) */
  minSpellbookExpected: number;
  /** True if hero can cast spells tagged Ritual without spending a slot (+10 min) */
  canCastRituals: boolean;
  /** True if Wizard can cast Ritual spells directly from Spellbook even if not prepared */
  canCastBookRituals: boolean;
  /** True if Wizard has Arcane Recovery (1/Long Rest on Short Rest) */
  hasArcaneRecovery: boolean;
  /** Max sum of slot levels recoverable via Arcane Recovery (ceil(lvl/2), max 5th-lvl slots) */
  arcaneRecoveryBudget: number;
  /** Long rest preparation swap rule */
  longRestSwapRule: PreparationSwapMode;
  /** Level-up preparation swap rule */
  levelUpSwapRule: PreparationSwapMode;
  swapRuleDescription: string;
  /** Max cantrips selectable at current level */
  cantripsLimit: number;
  /** Max prepared/known 1..9 level spells (excluding always-prepared!) */
  preparedLimit: number;
  /** Regular spell slots keyed by circle 1..9 */
  maxSlotsByLevel: Record<number, number>;
  /** Highest spell circle accessible via regular/pact slots */
  maxSlotCircle: number;
  /** Warlock Pact Magic */
  isPactMagic: boolean;
  pactSlotsMax: number;
  pactSlotLevel: number;
  /** Warlock Mystic Arcanum circles unlocked (6..9) */
  mysticArcanumCircles: number[];
  /** Druid Circle of the Moon special rule note */
  subclassSpecialNote?: string;
}

export function getHeroSpellcastingProfile(
  player: Pick<PlayerCharacter, 'classId' | 'level'> & { subclassId?: string }
): HeroSpellcastingProfile {
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const idx = lvl - 1;
  const sub = player.subclassId || '';

  const buildSlots = (row: number[]): Record<number, number> => {
    const map: Record<number, number> = {};
    for (let c = 1; c <= 9; c++) {
      if (row[c - 1] > 0) map[c] = row[c - 1];
    }
    return map;
  };
  const maxCircleFrom = (map: Record<number, number>): number => {
    let m = 0;
    for (const [k, v] of Object.entries(map)) {
      if (v > 0 && Number(k) > m) m = Number(k);
    }
    return m;
  };

  if (player.classId === 'wizard') {
    const slots = buildSlots(FULL_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Волшебник)',
      abilityId: 'int',
      abilityShort: 'ИНТ',
      abilityName: 'Интеллект',
      focusType: 'arcane',
      focusLabel: SPELL_FOCUS_LABELS.arcane,
      allowedListClassIds: ['wizard'],
      requiresSpellbook: true,
      minSpellbookExpected: 6 + (lvl - 1) * 2,
      canCastRituals: true,
      canCastBookRituals: true,
      hasArcaneRecovery: true,
      arcaneRecoveryBudget: Math.ceil(lvl / 2),
      longRestSwapRule: 'full',
      levelUpSwapRule: 'full',
      swapRuleDescription:
        'После каждого Долгого отдыха можно полностью изменить список подготовленных заклинаний из Книги заклинаний (при наличии книги).',
      cantripsLimit: CANTRIPS_WIZ_CLR[idx],
      preparedLimit: PREPARED_WIZARD_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'cleric') {
    const slots = buildSlots(FULL_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Жрец)',
      abilityId: 'wis',
      abilityShort: 'МДР',
      abilityName: 'Мудрость',
      focusType: 'holy_symbol',
      focusLabel: SPELL_FOCUS_LABELS.holy_symbol,
      allowedListClassIds: ['cleric'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: true,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'full',
      levelUpSwapRule: 'full',
      swapRuleDescription:
        'После каждого Долгого отдыха можно полностью изменить список подготовленных заклинаний из всего списка Жреца.',
      cantripsLimit: CANTRIPS_WIZ_CLR[idx],
      preparedLimit: PREPARED_FULL_WIZ_CLR_DRU[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'druid') {
    const slots = buildSlots(FULL_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Друид)',
      abilityId: 'wis',
      abilityShort: 'МДР',
      abilityName: 'Мудрость',
      focusType: 'druidic',
      focusLabel: SPELL_FOCUS_LABELS.druidic,
      allowedListClassIds: ['druid'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: true,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'full',
      levelUpSwapRule: 'full',
      swapRuleDescription:
        'После каждого Долгого отдыха можно полностью изменить список подготовленных заклинаний из всего списка Друида.',
      cantripsLimit: CANTRIPS_DRU_BRD_WLK_ART[idx],
      preparedLimit: PREPARED_FULL_WIZ_CLR_DRU[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
      subclassSpecialNote:
        sub === 'druid-moon' && lvl >= 3
          ? 'Круг луны: всегда подготовленные заклинания круга можно сотворять в Диком облике.'
          : undefined,
    };
  }

  if (player.classId === 'bard') {
    const slots = buildSlots(FULL_CASTER_SLOTS[idx]);
    const hasMagicalSecrets = lvl >= 10;
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Бард)',
      abilityId: 'cha',
      abilityShort: 'ХАР',
      abilityName: 'Харизма',
      focusType: 'instrument',
      focusLabel: SPELL_FOCUS_LABELS.instrument,
      allowedListClassIds: hasMagicalSecrets
        ? ['bard', 'cleric', 'druid', 'wizard']
        : ['bard'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: true,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'none',
      levelUpSwapRule: 'one',
      swapRuleDescription: hasMagicalSecrets
        ? 'При повышении уровня можно заменить 1 подготовленное заклинание. «Тайны магии» (10+ ур.): открыты списки Барда, Жреца, Друида и Волшебника.'
        : 'При повышении уровня можно заменить 1 подготовленное заклинание другим из списка Барда.',
      cantripsLimit: CANTRIPS_DRU_BRD_WLK_ART[idx],
      preparedLimit: PREPARED_BARD_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
      subclassSpecialNote: hasMagicalSecrets
        ? 'Тайны магии (10+ ур.): можно выбирать заклинания Барда, Жреца, Друида и Волшебника.'
        : sub === 'bard-lore' && lvl >= 6
          ? 'Коллегия знаний (6+ ур.): «Магические открытия» — добавьте 2 заклинания Жреца/Друида/Волшебника через ДМ.'
          : undefined,
    };
  }

  if (player.classId === 'sorcerer') {
    const slots = buildSlots(FULL_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Чародей)',
      abilityId: 'cha',
      abilityShort: 'ХАР',
      abilityName: 'Харизма',
      focusType: 'arcane',
      focusLabel: SPELL_FOCUS_LABELS.arcane,
      allowedListClassIds: ['sorcerer'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'none',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'При повышении уровня можно заменить 1 подготовленное заклинание другим из списка Чародея.',
      cantripsLimit: CANTRIPS_SORCERER[idx],
      preparedLimit: PREPARED_SORCERER_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'warlock') {
    const arcanum: number[] = [];
    if (lvl >= 11) arcanum.push(6);
    if (lvl >= 13) arcanum.push(7);
    if (lvl >= 15) arcanum.push(8);
    if (lvl >= 17) arcanum.push(9);
    const pactLvl = WARLOCK_PACT_LEVEL[idx];
    return {
      isSpellcaster: true,
      sourceLabel: 'Магия договора (Колдун)',
      abilityId: 'cha',
      abilityShort: 'ХАР',
      abilityName: 'Харизма',
      focusType: 'arcane',
      focusLabel: SPELL_FOCUS_LABELS.arcane,
      allowedListClassIds: ['warlock'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'none',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'Ячейки договора восстанавливаются после Короткого и Долгого отдыха. При повышении уровня можно заменить 1 подготовленное заклинание.',
      cantripsLimit: CANTRIPS_DRU_BRD_WLK_ART[idx],
      preparedLimit: PREPARED_WARLOCK_2024[idx],
      maxSlotsByLevel: {},
      maxSlotCircle: Math.max(pactLvl, arcanum[arcanum.length - 1] ?? 0),
      isPactMagic: true,
      pactSlotsMax: WARLOCK_PACT_SLOTS[idx],
      pactSlotLevel: pactLvl,
      mysticArcanumCircles: arcanum,
    };
  }

  if (player.classId === 'paladin') {
    const slots = buildSlots(HALF_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Паладин)',
      abilityId: 'cha',
      abilityShort: 'ХАР',
      abilityName: 'Харизма',
      focusType: 'holy_symbol',
      focusLabel: SPELL_FOCUS_LABELS.holy_symbol,
      allowedListClassIds: ['paladin'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'one',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'После каждого Долгого отдыха можно заменить 1 подготовленное заклинание другим из списка Паладина.',
      cantripsLimit: CANTRIPS_NONE[idx],
      preparedLimit: PREPARED_HALF_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'ranger') {
    const slots = buildSlots(HALF_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Следопыт)',
      abilityId: 'wis',
      abilityShort: 'МДР',
      abilityName: 'Мудрость',
      focusType: 'druidic',
      focusLabel: SPELL_FOCUS_LABELS.druidic,
      allowedListClassIds: ['ranger'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'one',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'После каждого Долгого отдыха можно заменить 1 подготовленное заклинание другим из списка Следопыта.',
      cantripsLimit: CANTRIPS_NONE[idx],
      preparedLimit: PREPARED_HALF_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'artificer') {
    const slots = buildSlots(HALF_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Изобретатель)',
      abilityId: 'int',
      abilityShort: 'ИНТ',
      abilityName: 'Интеллект',
      focusType: 'artisan_tools',
      focusLabel: SPELL_FOCUS_LABELS.artisan_tools,
      allowedListClassIds: ['artificer'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: true,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'full',
      levelUpSwapRule: 'full',
      swapRuleDescription:
        'После каждого Долгого отдыха можно полностью изменить список подготовленных заклинаний Изобретателя.',
      cantripsLimit: CANTRIPS_DRU_BRD_WLK_ART[idx],
      preparedLimit: PREPARED_HALF_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'fighter' && sub === 'fighter-eldritch-knight' && lvl >= 3) {
    const slots = buildSlots(THIRD_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Мистический рыцарь)',
      abilityId: 'int',
      abilityShort: 'ИНТ',
      abilityName: 'Интеллект',
      focusType: 'arcane',
      focusLabel: SPELL_FOCUS_LABELS.arcane,
      allowedListClassIds: ['wizard'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'none',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'При повышении уровня Воина можно заменить 1 подготовленное заклинание из списка Волшебника.',
      cantripsLimit: CANTRIPS_EK[idx],
      preparedLimit: PREPARED_THIRD_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  if (player.classId === 'rogue' && sub === 'rogue-arcane-trickster' && lvl >= 3) {
    const slots = buildSlots(THIRD_CASTER_SLOTS[idx]);
    return {
      isSpellcaster: true,
      sourceLabel: 'Сотворение заклинаний (Мистический ловкач)',
      abilityId: 'int',
      abilityShort: 'ИНТ',
      abilityName: 'Интеллект',
      focusType: 'arcane',
      focusLabel: SPELL_FOCUS_LABELS.arcane,
      allowedListClassIds: ['wizard'],
      requiresSpellbook: false,
      minSpellbookExpected: 0,
      canCastRituals: false,
      canCastBookRituals: false,
      hasArcaneRecovery: false,
      arcaneRecoveryBudget: 0,
      longRestSwapRule: 'none',
      levelUpSwapRule: 'one',
      swapRuleDescription:
        'При повышении уровня Плута можно заменить 1 подготовленное заклинание из списка Волшебника. Заговор «Волшебная рука» известен всегда.',
      cantripsLimit: CANTRIPS_AT[idx],
      preparedLimit: PREPARED_THIRD_2024[idx],
      maxSlotsByLevel: slots,
      maxSlotCircle: maxCircleFrom(slots),
      isPactMagic: false,
      pactSlotsMax: 0,
      pactSlotLevel: 0,
      mysticArcanumCircles: [],
    };
  }

  return {
    isSpellcaster: false,
    sourceLabel: 'Нет базового сотворения заклинаний',
    abilityId: 'int',
    abilityShort: 'ИНТ',
    abilityName: 'Интеллект',
    focusType: 'arcane',
    focusLabel: SPELL_FOCUS_LABELS.arcane,
    allowedListClassIds: [],
    requiresSpellbook: false,
    minSpellbookExpected: 0,
    canCastRituals: false,
    canCastBookRituals: false,
    hasArcaneRecovery: false,
    arcaneRecoveryBudget: 0,
    longRestSwapRule: 'none',
    levelUpSwapRule: 'none',
    swapRuleDescription: '',
    cantripsLimit: 0,
    preparedLimit: 0,
    maxSlotsByLevel: {},
    maxSlotCircle: 0,
    isPactMagic: false,
    pactSlotsMax: 0,
    pactSlotLevel: 0,
    mysticArcanumCircles: [],
  };
}

export function createEmptySpellcastingState(): PlayerSpellcastingState {
  return {
    cantripIds: [],
    spellbookIds: [],
    preparedSpellIds: [],
    extraAlwaysPreparedIds: [],
    spentSlotsByLevel: {},
    spentPactSlots: 0,
    spentArcanumLevels: [],
    arcaneRecoveryUsed: false,
    activeConcentration: null,
    pendingConcentrationCheck: null,
    slotSpellCastThisTurn: false,
    preparationSwapMode: 'full',
    preparationSwapsRemaining: null,
    dmUnlockedPreparation: false,
  };
}

export function normalizePlayerSpellcasting(
  raw?: Partial<PlayerSpellcastingState> | null
): PlayerSpellcastingState {
  const spent: Record<number, number> = {};
  if (raw?.spentSlotsByLevel && typeof raw.spentSlotsByLevel === 'object') {
    for (const [k, v] of Object.entries(raw.spentSlotsByLevel)) {
      const lvl = Math.round(Number(k));
      const cnt = Math.max(0, Math.round(Number(v) || 0));
      if (lvl >= 1 && lvl <= 9 && cnt > 0) spent[lvl] = cnt;
    }
  }
  return {
    cantripIds: Array.isArray(raw?.cantripIds) ? Array.from(new Set(raw.cantripIds)) : [],
    spellbookIds: Array.isArray(raw?.spellbookIds) ? Array.from(new Set(raw.spellbookIds)) : [],
    preparedSpellIds: Array.isArray(raw?.preparedSpellIds)
      ? Array.from(new Set(raw.preparedSpellIds))
      : [],
    extraAlwaysPreparedIds: Array.isArray(raw?.extraAlwaysPreparedIds)
      ? Array.from(new Set(raw.extraAlwaysPreparedIds))
      : [],
    spentSlotsByLevel: spent,
    spentPactSlots: Math.max(0, Math.round(Number(raw?.spentPactSlots) || 0)),
    spentArcanumLevels: Array.isArray(raw?.spentArcanumLevels)
      ? Array.from(
          new Set(
            raw.spentArcanumLevels
              .map((n) => Math.round(Number(n)))
              .filter((n) => n >= 6 && n <= 9)
          )
        )
      : [],
    arcaneRecoveryUsed: Boolean(raw?.arcaneRecoveryUsed),
    activeConcentration: raw?.activeConcentration ?? null,
    pendingConcentrationCheck: raw?.pendingConcentrationCheck ?? null,
    slotSpellCastThisTurn: Boolean(raw?.slotSpellCastThisTurn),
    preparationSwapMode:
      raw?.preparationSwapMode === 'full' ||
      raw?.preparationSwapMode === 'one' ||
      raw?.preparationSwapMode === 'none'
        ? raw.preparationSwapMode
        : 'full',
    preparationSwapsRemaining:
      typeof raw?.preparationSwapsRemaining === 'number' &&
      Number.isFinite(raw.preparationSwapsRemaining)
        ? Math.max(0, Math.round(raw.preparationSwapsRemaining))
        : null,
    dmUnlockedPreparation: Boolean(raw?.dmUnlockedPreparation),
  };
}

// ============================================================================
// Text & Name Normalization + Player Sanitization (Hide Enemy Saving Throws!)
// ============================================================================

export function normalizeSpellTextKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`()[\].,:;!?—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Removes/replaces enemy saving throw details so Players see range, area,
 * damage dice & visual effects, while DM retains the full saving throw text.
 */
export function buildPlayerSafeSpellDescription(
  dmDescription: string,
  meta?: { damageDice?: string; damageType?: string; isHealing?: boolean }
): string {
  if (!dmDescription) return '';
  const paragraphs = dmDescription
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const cleanedParagraphs: string[] = [];
  for (const para of paragraphs) {
    const sentences = para.split(/(?<=[.!?])\s+/);
    const kept: string[] = [];
    for (const s of sentences) {
      if (/спасброс|при провале|при успехе|преуспевш|проваливш/i.test(s)) {
        // Keep a concise neutral hint about damage if this sentence carried the damage dice
        const dmgMatch = s.match(/(\d+\s*[кk]\s*\d+(?:\s*\+\s*\d+)?)\s+урона(?:\s+([а-яё]+))?/i);
        if (dmgMatch) {
          const dice = dmgMatch[1].replace(/\s+/g, '').replace(/k/gi, 'к');
          const dtype = dmgMatch[2] ? ` ${dmgMatch[2]}` : meta?.damageType ? ` ${meta.damageType}` : '';
          kept.push(
            `Эффект воздействует на существ в области (базовый урон: ${dice}${dtype}; реакцию и последствия для целей определяет Мастер).`
          );
        } else if (/повтор.*спасброс|в конце каждого.*своего хода/i.test(s)) {
          // Omit enemy repeat-save sentence completely
        } else {
          kept.push('Последствия воздействия на цель определяет Мастер.');
        }
      } else {
        kept.push(s);
      }
    }
    const merged = kept.join(' ').replace(/\s+/g, ' ').trim();
    if (merged) cleanedParagraphs.push(merged);
  }
  return cleanedParagraphs.join('\n\n') || 'Последствия воздействия определяет Мастер.';
}

/**
 * Server-side filter applied to PlayerGameState.catalogs.spells:
 * strips full dmDescription and saveAbilityId so enemy saving throws never leak to player devices.
 */
export function sanitizeSpellForPlayer(spell: SpellRef): SpellRef {
  return {
    ...spell,
    saveAbilityId: null,
    dmDescription: '',
    playerDescription:
      spell.playerDescription ||
      buildPlayerSafeSpellDescription(spell.dmDescription, {
        damageDice: spell.damageDice,
        damageType: spell.damageType,
        isHealing: spell.isHealing,
      }),
  };
}

// ============================================================================
// Auto-Resolved Always-Prepared Spells (All 13 Classes & 53 Subclasses)
// ============================================================================

export interface ResolvedAlwaysPreparedEntry {
  spellId: string;
  source: string;
}

export function resolveAlwaysPreparedSpells(
  player: Pick<PlayerCharacter, 'classId' | 'level' | 'spellcasting'> & { subclassId?: string },
  catalogs: Pick<GameCatalogs, 'spells' | 'classFeatures' | 'subclassFeatures'>
): ResolvedAlwaysPreparedEntry[] {
  const spells = catalogs.spells ?? [];
  if (spells.length === 0) return [];
  const lvl = Math.max(1, Math.min(20, Math.floor(Number(player.level) || 1)));
  const byKey = new Map<string, SpellRef>();
  for (const sp of spells) {
    byKey.set(normalizeSpellTextKey(sp.name), sp);
  }

  const found = new Map<string, string>();
  const addByName = (rawName: string, source: string) => {
    const cleaned = rawName.replace(/\*.*$/, '').replace(/\(.*?\)/g, '').trim();
    const key = normalizeSpellTextKey(cleaned);
    if (!key) return;
    const match = byKey.get(key);
    if (match && !found.has(match.id)) {
      found.set(match.id, source);
    }
  };

  // Fixed D&D 2024 core class features granting always-prepared spells
  if (player.classId === 'ranger' && lvl >= 1) {
    addByName('Метка охотника', 'Избранный враг (Следопыт)');
  }
  if (player.classId === 'paladin' && lvl >= 2) {
    addByName('Божественная кара', 'Кара Паладина');
  }
  if (player.classId === 'paladin' && lvl >= 5) {
    addByName('Поиск скакуна', 'Верный скакун (Паладин)');
  }
  if (player.classId === 'rogue' && player.subclassId === 'rogue-arcane-trickster' && lvl >= 3) {
    addByName('Волшебная рука', 'Мистический ловкач');
  }

  // Parse official "Уровень X | Подготовленные заклинания" tables from subclass features
  if (player.subclassId && lvl >= 3) {
    const subFeats = (catalogs.subclassFeatures ?? []).filter(
      (f) => f.subclassId === player.subclassId && f.level <= lvl
    );
    for (const f of subFeats) {
      if (!/всегда.*подготовлен/i.test(f.description)) continue;
      const lines = f.description.split('\n');
      for (const line of lines) {
        const m = /^\s*(\d{1,2})\s*\|\s*([^|]+)\|?\s*$/.exec(line);
        if (!m) continue;
        const reqLvl = Number(m[1]);
        if (!Number.isFinite(reqLvl) || reqLvl > lvl) continue;
        const names = m[2].split(',').map((s) => s.trim()).filter(Boolean);
        for (const nm of names) {
          addByName(nm, f.name);
        }
      }
    }
  }

  // Extra always-prepared spells added by DM / feats / items
  const extras = player.spellcasting?.extraAlwaysPreparedIds ?? [];
  for (const id of extras) {
    if (spells.some((s) => s.id === id) && !found.has(id)) {
      found.set(id, 'Доп. умение / ДМ');
    }
  }

  return Array.from(found.entries()).map(([spellId, source]) => ({ spellId, source }));
}

// ============================================================================
// Spellbook, Focus & Strict Material Component Checking
// ============================================================================

export function hasHeroSpellbookInInventory(
  inventory: InventoryItem[] | undefined
): boolean {
  return (inventory ?? []).some(
    (item) =>
      item.quantity > 0 &&
      (item.catalogItemId === SPELLBOOK_GEAR_ID ||
        item.gearKind === 'spellbook' ||
        normalizeSpellTextKey(item.name).includes('книга заклинан'))
  );
}

export function findHeroSpellcastingFocus(
  inventory: InventoryItem[] | undefined,
  requiredType: SpellcastingFocusType,
  gearCatalog?: GearItemRef[]
): { owned: InventoryItem | null; equipped: InventoryItem | null } {
  const list = inventory ?? [];
  let owned: InventoryItem | null = null;
  let equipped: InventoryItem | null = null;

  for (const item of list) {
    if (item.quantity <= 0) continue;
    const catRef = item.catalogItemId
      ? gearCatalog?.find((g) => g.id === item.catalogItemId)
      : undefined;
    const focusType = item.focusType ?? catRef?.focusType ?? null;
    const nameKey = normalizeSpellTextKey(item.name);

    const matches =
      focusType === requiredType ||
      (requiredType === 'arcane' && nameKey.includes('магическая фокусировк')) ||
      (requiredType === 'holy_symbol' && nameKey.includes('священный символ')) ||
      (requiredType === 'druidic' && nameKey.includes('друидическая фокусировк')) ||
      (requiredType === 'instrument' && nameKey.includes('музыкальный инструмент')) ||
      (requiredType === 'artisan_tools' &&
        (nameKey.includes('инструмент') && (nameKey.includes('изобрет') || nameKey.includes('вора') || nameKey.includes('ремесл'))));

    if (matches) {
      if (!owned) owned = item;
      if (item.equipped && !equipped) equipped = item;
    }
  }

  return { owned, equipped };
}

export interface MaterialComponentCheck {
  component: SpellMaterialComponentRef;
  satisfied: boolean;
  matchedItemId: string | null;
  matchedItemName: string | null;
  reason?: string;
}

/**
 * Strict check: EVERY listed material component (M) must be physically present in inventory.
 */
export function checkSpellMaterialComponents(
  spell: Pick<SpellRef, 'componentM' | 'materialText' | 'materialComponents'>,
  inventory: InventoryItem[] | undefined
): MaterialComponentCheck[] {
  if (!spell.componentM) return [];

  const requiredList: SpellMaterialComponentRef[] =
    spell.materialComponents && spell.materialComponents.length > 0
      ? spell.materialComponents
      : spell.materialText?.trim()
        ? [
            {
              id: 'mat-0',
              name: spell.materialText.trim(),
              costGp: parseCostGpFromText(spell.materialText),
              consumed: /расходуем|поглощаем|уничтожаем|сгорает/i.test(spell.materialText),
            },
          ]
        : [];

  const inv = (inventory ?? []).filter((i) => i.quantity > 0);
  return requiredList.map((comp) => {
    const reqKey = normalizeSpellTextKey(comp.name);
    const reqTokens = reqKey.split(' ').filter((w) => w.length >= 3);

    const match = inv.find((item) => {
      const itemKey = normalizeSpellTextKey(item.name);
      if (!itemKey || !reqKey) return false;
      const nameMatches =
        itemKey === reqKey ||
        itemKey.includes(reqKey) ||
        reqKey.includes(itemKey) ||
        (reqTokens.length >= 2 &&
          reqTokens.filter((t) => itemKey.includes(t)).length >= Math.min(2, reqTokens.length));
      if (!nameMatches) return false;
      if (comp.costGp && comp.costGp > 0) {
        const itemCost = item.costGp ?? parseCostGpFromText(item.price || item.name || item.description);
        if (itemCost !== null && itemCost > 0 && itemCost < comp.costGp) {
          return false;
        }
      }
      return true;
    });

    if (match) {
      return {
        component: comp,
        satisfied: true,
        matchedItemId: match.id,
        matchedItemName: match.name,
      };
    }

    return {
      component: comp,
      satisfied: false,
      matchedItemId: null,
      matchedItemName: null,
      reason: `Нет в инвентаре: «${comp.name}»${comp.costGp ? ` (от ${comp.costGp} зм)` : ''}${comp.consumed ? ' [расходуемый]' : ''}`,
    };
  });
}

export function parseCostGpFromText(text?: string | null): number | null {
  if (!text) return null;
  const cleaned = text.replace(/\s+/g, ' ');
  const m = /(\d[\d\s]*)\s*(?:зм|золотых|золот)/i.exec(cleaned);
  if (!m) return null;
  const n = Number(m[1].replace(/\s+/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ============================================================================
// Damage Scaling (Upcast & Cantrip Tier Scaling)
// ============================================================================

export function computeScaledSpellDice(
  spell: Pick<SpellRef, 'level' | 'damageDice' | 'damageType' | 'upcastDicePerSlot' | 'isHealing'>,
  slotLevel: number,
  heroLevel: number
): { dice: string | null; label: string | null; isUpcast: boolean } {
  if (!spell.damageDice) return { dice: null, label: null, isUpcast: false };
  const baseMatch = /^(\d+)\s*[кk]\s*(\d+)(\s*[+-]\s*\d+)?$/i.exec(spell.damageDice.trim());
  if (!baseMatch) {
    return {
      dice: spell.damageDice,
      label: spell.damageType ? `${spell.damageDice} ${spell.damageType}` : spell.damageDice,
      isUpcast: slotLevel > spell.level && spell.level > 0,
    };
  }

  let count = Number(baseMatch[1]);
  const sides = Number(baseMatch[2]);
  const flat = baseMatch[3] ? baseMatch[3].replace(/\s+/g, '') : '';

  if (spell.level === 0) {
    // D&D 2024 cantrip tier scaling: 5th (×2), 11th (×3), 17th (×4)
    const mult = heroLevel >= 17 ? 4 : heroLevel >= 11 ? 3 : heroLevel >= 5 ? 2 : 1;
    if (mult > 1 && count === 1) count = mult;
    const dice = `${count}к${sides}${flat}`;
    return {
      dice,
      label: spell.damageType ? `${dice} ${spell.damageType}` : dice,
      isUpcast: false,
    };
  }

  const extraLevels = Math.max(0, slotLevel - spell.level);
  if (extraLevels > 0 && spell.upcastDicePerSlot) {
    const upMatch = /^(\d+)\s*[кk]\s*(\d+)$/i.exec(spell.upcastDicePerSlot.trim());
    if (upMatch && Number(upMatch[2]) === sides) {
      count += Number(upMatch[1]) * extraLevels;
      const dice = `${count}к${sides}${flat}`;
      return {
        dice,
        label: spell.damageType ? `${dice} ${spell.damageType}` : dice,
        isUpcast: true,
      };
    }
    const extraCount = upMatch ? Number(upMatch[1]) * extraLevels : extraLevels;
    const extraSides = upMatch ? upMatch[2] : '';
    const extraStr = extraSides ? `${extraCount}к${extraSides}` : `+${extraLevels} ур.`;
    const dice = `${count}к${sides}${flat} + ${extraStr}`;
    return {
      dice,
      label: spell.damageType ? `${dice} ${spell.damageType}` : dice,
      isUpcast: true,
    };
  }

  const dice = `${count}к${sides}${flat}`;
  return {
    dice,
    label: spell.damageType ? `${dice} ${spell.damageType}` : dice,
    isUpcast: extraLevels > 0,
  };
}

export function computeConcentrationDc(damage: number): number {
  const safe = Math.max(0, Math.floor(Number(damage) || 0));
  return Math.max(10, Math.floor(safe / 2));
}

// ============================================================================
// Complete Spellcasting Eligibility Engine (canCastSpell / evaluateSpellCast)
// ============================================================================

export interface SpellCastEvaluation {
  canCastWithSlotOrFree: boolean;
  canCastAsRitual: boolean;
  /** True if spell can be cast either normally OR as a ritual */
  canCastAnyWay: boolean;
  isKnownOrPrepared: boolean;
  isAlwaysPrepared: boolean;
  isBookRitualOnly: boolean;
  blockers: string[];
  warnings: string[];
  availableSlotLevels: number[];
  canUsePactSlot: boolean;
  pactSlotLevel: number | null;
  canUseArcanum: boolean;
  materialChecks: MaterialComponentCheck[];
  missingMaterials: SpellMaterialComponentRef[];
  hasSpellbook: boolean;
  hasFocusOwned: boolean;
  hasFocusEquipped: boolean;
  freeHands: number;
  willDropConcentration: string | null;
}

export interface EvaluateSpellCastContext {
  freeHands: number;
  wearingUnproficientArmor: boolean;
  unproficientArmorName?: string | null;
  isInCombat?: boolean;
}

export function evaluateSpellCast(
  player: PlayerCharacter,
  spell: SpellRef,
  catalogs: Pick<GameCatalogs, 'spells' | 'classFeatures' | 'subclassFeatures' | 'gearItems'>,
  ctx: EvaluateSpellCastContext
): SpellCastEvaluation {
  const profile = getHeroSpellcastingProfile(player);
  const sc = normalizePlayerSpellcasting(player.spellcasting);
  const hasSpellbook = hasHeroSpellbookInInventory(player.inventory);
  const focusInfo = findHeroSpellcastingFocus(
    player.inventory,
    profile.focusType,
    catalogs.gearItems
  );
  const alwaysPrepared = resolveAlwaysPreparedSpells(player, catalogs);
  const isAlwaysPrepared = alwaysPrepared.some((e) => e.spellId === spell.id);
  const isCantrip = spell.level === 0;
  const isInCantrips = sc.cantripIds.includes(spell.id);
  const isInPrepared = sc.preparedSpellIds.includes(spell.id);
  const isInBook = sc.spellbookIds.includes(spell.id);

  const isKnownOrPrepared = isCantrip
    ? isInCantrips || isAlwaysPrepared
    : isInPrepared || isAlwaysPrepared;
  const isBookRitualOnly =
    !isKnownOrPrepared &&
    !isCantrip &&
    profile.canCastBookRituals &&
    spell.ritual &&
    isInBook;

  const blockers: string[] = [];
  const warnings: string[] = [];

  // 1. Condition checks
  const condLower = (player.conditions ?? []).map((c) => c.toLowerCase());
  const hardBlockConds: Array<[string, string]> = [
    ['мёртв', 'Мёртвый'],
    ['мертв', 'Мёртвый'],
    ['умирающ', 'Умирающий'],
    ['бессознат', 'Бессознательный'],
    ['недееспособ', 'Недееспособный'],
    ['парализ', 'Парализованный'],
    ['окаменев', 'Окаменевший'],
    ['ошеломл', 'Ошеломлённый'],
    ['ярост', 'Ярость'],
  ];
  for (const [needle, label] of hardBlockConds) {
    if (condLower.some((c) => c.includes(needle))) {
      blockers.push(`Состояние «${label}» запрещает сотворение заклинаний.`);
    }
  }
  if (player.hp <= 0 && !condLower.some((c) => c.includes('умирающ') || c.includes('бессознат'))) {
    blockers.push('У героя 0 HP — нельзя сотворять заклинания.');
  }

  // Verbal (V) component vs Silence
  if (spell.componentV && condLower.some((c) => c.includes('тишин') || c.includes('немот'))) {
    blockers.push('Компонент В (вербальный) заблокирован состоянием «Тишина / Немота».');
  }

  // 2. Armor proficiency check (D&D 2024 PHB)
  if (ctx.wearingUnproficientArmor) {
    blockers.push(
      `Надет доспех без владения${ctx.unproficientArmorName ? ` («${ctx.unproficientArmorName}»)` : ''} — нельзя сотворять заклинания.`
    );
  }

  // 3. Hands check for Somatic (S) & Material (M) components
  if (spell.componentS && spell.componentM) {
    if (ctx.freeHands < 1 && !focusInfo.equipped) {
      blockers.push(
        'Компоненты С и М: нужна минимум 1 свободная рука (или рука с фокусировкой).'
      );
    }
  } else if (spell.componentS) {
    if (ctx.freeHands < 1) {
      blockers.push('Компонент С (соматический): обе руки заняты, нужна 1 свободная рука.');
    }
  } else if (spell.componentM) {
    if (ctx.freeHands < 1 && !focusInfo.equipped) {
      blockers.push('Компонент М (материальный): нужна 1 свободная рука для доступа к компоненту.');
    }
  }

  // 4. STRICT Material (M) component presence check (user-confirmed requirement!)
  const materialChecks = checkSpellMaterialComponents(spell, player.inventory);
  const missingMaterials = materialChecks
    .filter((m) => !m.satisfied)
    .map((m) => m.component);
  for (const mc of materialChecks) {
    if (!mc.satisfied && mc.reason) {
      blockers.push(mc.reason);
    }
  }

  // Soft informational note about class spellcasting focus
  if (spell.componentM && !focusInfo.owned && profile.isSpellcaster) {
    warnings.push(`Нет классовой фокусировки (${profile.focusLabel}) в инвентаре.`);
  }

  // 5. Preparation / Spellbook check
  if (!isKnownOrPrepared && !isBookRitualOnly) {
    blockers.push(
      isCantrip
        ? 'Заговор не выбран у героя.'
        : 'Заклинание не подготовлено.'
    );
  }
  if (isBookRitualOnly && !hasSpellbook) {
    blockers.push('Для сотворения ритуала из книги нужна «Книга заклинаний» в инвентаре.');
  }
  if (profile.requiresSpellbook && !hasSpellbook && !isBookRitualOnly && !isCantrip) {
    warnings.push('Книга заклинаний отсутствует в инвентаре (нельзя менять подготовленные).');
  }

  // 6. Slots, Pact Magic, Mystic Arcanum
  const availableSlotLevels: number[] = [];
  if (!isCantrip) {
    for (let c = spell.level; c <= 9; c++) {
      const max = profile.maxSlotsByLevel[c] ?? 0;
      const spent = sc.spentSlotsByLevel[c] ?? 0;
      if (max - spent > 0) availableSlotLevels.push(c);
    }
  }
  const pactRemaining = Math.max(0, profile.pactSlotsMax - (sc.spentPactSlots ?? 0));
  const canUsePactSlot =
    !isCantrip &&
    profile.isPactMagic &&
    pactRemaining > 0 &&
    profile.pactSlotLevel >= spell.level;

  const canUseArcanum =
    !isCantrip &&
    profile.mysticArcanumCircles.includes(spell.level) &&
    !(sc.spentArcanumLevels ?? []).includes(spell.level);

  const hasAnySlot = isCantrip || availableSlotLevels.length > 0 || canUsePactSlot || canUseArcanum;

  // D&D 2024: 1 spell expending a spell slot per turn
  const blockedByOneSlotRule =
    !isCantrip && Boolean(sc.slotSpellCastThisTurn) && (ctx.isInCombat ?? false);

  // Ritual availability
  const canRitualByRule =
    !isCantrip &&
    spell.ritual &&
    profile.canCastRituals &&
    (isKnownOrPrepared || (profile.canCastBookRituals && isInBook && hasSpellbook));

  const sharedHardBlockers = blockers.length > 0;

  const canCastAsRitual = canRitualByRule && !sharedHardBlockers;

  const slotBlockers: string[] = [];
  if (!isCantrip && isBookRitualOnly) {
    slotBlockers.push('Не подготовлено — можно сотворить только как Ритуал (+10 мин) из книги.');
  } else if (!isCantrip && !hasAnySlot) {
    slotBlockers.push(`Нет свободных ячеек ${spell.level}-го уровня и выше.`);
  }
  if (blockedByOneSlotRule && !isBookRitualOnly) {
    slotBlockers.push('В этот ход уже потрачена ячейка заклинания (правило D&D 2024: 1 ячейка/ход).');
  }

  // 7. Concentration conflict warning
  let willDropConcentration: string | null = null;
  if (spell.concentration && sc.activeConcentration) {
    willDropConcentration = sc.activeConcentration.spellName;
    warnings.push(
      `Заменит текущую концентрацию: «${sc.activeConcentration.spellName}».`
    );
  }

  const allBlockers = [...blockers, ...slotBlockers];
  const canCastWithSlotOrFree = allBlockers.length === 0;

  return {
    canCastWithSlotOrFree,
    canCastAsRitual,
    canCastAnyWay: canCastWithSlotOrFree || canCastAsRitual,
    isKnownOrPrepared,
    isAlwaysPrepared,
    isBookRitualOnly,
    blockers: allBlockers,
    warnings,
    availableSlotLevels,
    canUsePactSlot,
    pactSlotLevel: profile.isPactMagic ? profile.pactSlotLevel : null,
    canUseArcanum,
    materialChecks,
    missingMaterials,
    hasSpellbook,
    hasFocusOwned: Boolean(focusInfo.owned),
    hasFocusEquipped: Boolean(focusInfo.equipped),
    freeHands: ctx.freeHands,
    willDropConcentration,
  };
}

/**
 * Formats component letters concisely (e.g. "В · С · М").
 */
export function formatSpellComponentsShort(
  spell: Pick<SpellRef, 'componentV' | 'componentS' | 'componentM'>
): string {
  const parts: string[] = [];
  if (spell.componentV) parts.push('В');
  if (spell.componentS) parts.push('С');
  if (spell.componentM) parts.push('М');
  return parts.length > 0 ? parts.join(', ') : '—';
}

export function formatSpellAoeShort(
  spell: Pick<SpellRef, 'aoeShape' | 'aoeSizeFt' | 'aoeWidthFt'>
): string | null {
  if (!spell.aoeShape) return null;
  const label = SPELL_AOE_LABELS[spell.aoeShape] || spell.aoeShape;
  if (!spell.aoeSizeFt) return label;
  if (spell.aoeShape === 'line') {
    const w = spell.aoeWidthFt ?? 5;
    return `${label} ${spell.aoeSizeFt}×${w} фт.`;
  }
  if (spell.aoeShape === 'sphere' || spell.aoeShape === 'cylinder' || spell.aoeShape === 'emanation') {
    return `${label} R ${spell.aoeSizeFt} фт.`;
  }
  return `${label} ${spell.aoeSizeFt} фт.`;
}

export const EMPTY_SPELL_SOURCE_LABEL = 'Без источника';

export function getNormalizedSpellSource(spell: Pick<SpellRef, 'sourceName'>): string {
  const trimmed = (spell.sourceName || '').trim();
  return trimmed || EMPTY_SPELL_SOURCE_LABEL;
}

export function isSpellSourceEnabled(
  spell: Pick<SpellRef, 'sourceName'>,
  disabledSources?: readonly string[]
): boolean {
  if (!disabledSources || disabledSources.length === 0) return true;
  const key = getNormalizedSpellSource(spell);
  return !disabledSources.includes(key);
}
