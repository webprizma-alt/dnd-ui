import fs from 'fs';
import path from 'path';
import {
  AUTOMATED_CLASS_FEATURE_SUMMARIES,
  AUTOMATED_FEAT_SUMMARIES,
  AUTOMATED_SUBCLASS_FEATURE_SUMMARIES,
  canPlayerEquipItem,
  computeCurrentGameMinutes,
  computeEquippedHandsUsage,
  computeHeroEncumbrance,
  computeLevelFromXp,
  computePlayerAc,
  computePlayerInitiative,
  computePlayerInitiativeDetails,
  createDefaultCatalogs,
  createDefaultGameClock,
  DEFAULT_GAME_CLOCK_SCALE,
  DYING_AUTO_CONDITIONS,
  ENCUMBRANCE_CONDITION_NAMES,
  findUnproficientEquippedArmor,
  formatArmorClassFormula,
  formatModifier,
  formatWeaponPropertiesSummary,
  getAbilityModifier,
  getAmmoCapacityForPlayer,
  getBackgroundLockedSkillIds,
  getClassDefaultProficiencyIds,
  getClassSelectableSkillIds,
  getEffectiveDraftAbilities,
  getHeroAllowedSkillIds,
  inferVersatileDamageFromText,
  inferWeaponPropertyIdsFromText,
  inferWeaponRangeType,
  inferWeaponReachRange,
  parseLegacyArmorClass,
  resolveGearCatalogItem,
  resolveInventoryArmorCategory,
  resolveWeaponAmmoRequirement,
  resolveWeaponMasteryRef,
  sanitizeBackgroundAbilityBonuses,
  sortAbilityModifiers,
  sortLevels,
} from '../shared/catalogDefaults.ts';
import {
  buildPlayerSafeSpellDescription,
  checkSpellMaterialComponents,
  computeConcentrationDc,
  DEFAULT_SPELLCASTING_GEAR_ITEMS,
  evaluateSpellCast,
  getHeroSpellcastingProfile,
  hasHeroSpellbookInInventory,
  isSpellSourceEnabled,
  normalizePlayerSpellcasting,
  resolveAlwaysPreparedSpells,
  sanitizeSpellForPlayer,
  SPELLBOOK_GEAR_ID,
} from '../shared/spellcastingRules.ts';
import {
  applyLevelUpToFeatureState,
  applyRestToFeatureState,
  buildPlayerSafeFeatureText,
  getHeroFeatureChoiceRequirements,
  getHeroTrackedResources,
  normalizePlayerFeatureState,
  sanitizeClassFeatureForPlayer,
  sanitizeFeatForPlayer,
  sanitizeFeatureOptionForPlayer,
  sanitizeSubclassFeatureForPlayer,
} from '../shared/featureRules.ts';
import type {
  ArmorCategory,
  CatalogKey,
  CharacterCreationRequest,
  CharacterDraft,
  ClientMessage,
  DeathSavesState,
  EntityVisionEntry,
  FeatCategory,
  FeatureActionType,
  FeatureOptionKind,
  FullGameState,
  GameCatalogs,
  GameClockState,
  GameEventEntry,
  GameLocation,
  GearItemKind,
  InitiativeEntry,
  LocationHotspot,
  MapLighting,
  MapToken,
  PlayerCharacter,
  PlayerGameState,
  PublicPlayerInfo,
  SpellAoeShape,
  SpellcastingFocusType,
  SpellCastingTimeKind,
  SpellRangeKind,
  SpellRef,
  SpellResolutionKind,
  TvGameState,
  UserAccount,
  VisionBehavior,
} from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'game-state.json');

const CITY_ASHBORN_MAP_URL = '/src/assets/images/city_map_ashborn_1795109786517.jpg';
const TAVERN_MAP_URL = '/src/assets/images/tavern_interior_map_1795109793991.jpg';
const DUNGEON_HALL_MAP_URL = '/src/assets/images/default_tactical_dungeon_map_1794960614065.jpg';
const TITLE_CREST_URL = '/src/assets/images/game_title_crest_1795109790353.jpg';
const TRAVEL_BACKDROP_URL = '/src/assets/images/travel_journey_backdrop_1795109762212.jpg';

const DEFAULT_CITY_ID = 'loc-city-ashborn';

const LEGACY_SEEDED_PLAYER_IDS = new Set(['player-torin', 'player-elara', 'player-morden']);
const LEGACY_SEEDED_TOKEN_IDS = new Set([
  'token-torin',
  'token-elara',
  'token-morden',
  'token-goblin-1',
  'token-goblin-2',
]);
const TOKEN_PALETTE = ['#F59E0B', '#10B981', '#38BDF8', '#A855F7', '#EC4899', '#EF4444'];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundCoord(value: number, snapToGrid: boolean): number {
  if (snapToGrid) return Math.round(value);
  return Math.round(value * 100) / 100;
}

function normalizeMapLighting(value: unknown, fallback: MapLighting = 'bright'): MapLighting {
  if (value === 'bright' || value === 'dim' || value === 'darkness') return value;
  return fallback;
}

function normalizeVisionBehavior(value: unknown): VisionBehavior {
  if (
    value === 'normal' ||
    value === 'darkvision' ||
    value === 'blindsight' ||
    value === 'truesight' ||
    value === 'tremorsense'
  ) {
    return value;
  }
  return 'normal';
}

function normalizeEntityVisions(
  raw: unknown,
  validVisionIds?: Set<string>
): EntityVisionEntry[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, EntityVisionEntry>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const visionId = String((item as EntityVisionEntry).visionId || '').trim();
    if (!visionId) continue;
    if (validVisionIds && !validVisionIds.has(visionId)) continue;
    const rawRange = (item as EntityVisionEntry).rangeFt;
    const rangeFt =
      typeof rawRange === 'number' && Number.isFinite(rawRange) && rawRange > 0
        ? clamp(Math.round(rawRange), 5, 1200)
        : null;
    byId.set(visionId, { visionId, rangeFt });
  }
  return Array.from(byId.values());
}

function getDefaultSpawnPosition(loc: GameLocation, index: number): { x: number; y: number } {
  if (loc.kind === 'city') {
    const centerX = Math.max(1, loc.map.cols * 0.48 + ((index % 3) - 1) * 0.85);
    const centerY = Math.max(1, loc.map.rows * 0.56 + Math.floor(index / 3) * 0.85);
    return {
      x: roundCoord(clamp(centerX, 0.5, Math.max(0.5, loc.map.cols - 1.2)), false),
      y: roundCoord(clamp(centerY, 0.5, Math.max(0.5, loc.map.rows - 1.2)), false),
    };
  }
  const col = clamp(2 + Math.floor(index / 4), 0, Math.max(0, loc.map.cols - 1));
  const row = clamp(2 + (index % 4), 0, Math.max(0, loc.map.rows - 1));
  return { x: col, y: row };
}

export function createDefaultLocations(): GameLocation[] {
  return [
    {
      id: DEFAULT_CITY_ID,
      name: 'Эшборн — Торговый город',
      kind: 'city',
      description:
        'Укрепленный северный город на перекрестке торговых путей. Стартовая точка партии с таверной, площадью, кузней, казармами и выходом к северным руинам.',
      parentLocationId: null,
      affectedByTimeOfDay: true,
      graphX: 430,
      graphY: 250,
      map: {
        imageUrl: CITY_ASHBORN_MAP_URL,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
        lighting: 'bright',
      },
      hotspots: [
        {
          id: 'hs-ashborn-tavern',
          label: 'Таверна «Сломанный щит»',
          category: 'tavern',
          x: 61,
          y: 70,
          targetLocationId: 'loc-tavern',
          description: 'Шумная таверна с эльфийским элем, слухами и теплым очагом.',
          visibleOnTv: true,
        },
        {
          id: 'hs-ashborn-board',
          label: 'Доска объявлений',
          category: 'board',
          x: 51,
          y: 55,
          targetLocationId: 'loc-notice-board',
          description: 'Рыночная площадь, контракты наемников и городские указы.',
          visibleOnTv: true,
        },
        {
          id: 'hs-ashborn-armory',
          label: 'Оружейная кузня',
          category: 'armory',
          x: 35,
          y: 74,
          targetLocationId: 'loc-armory',
          description: 'Кузница Железного Молота: оружие, щиты и ремонт доспехов.',
          visibleOnTv: true,
        },
        {
          id: 'hs-ashborn-barracks',
          label: 'Казармы стражи',
          category: 'barracks',
          x: 20,
          y: 50,
          targetLocationId: 'loc-barracks',
          description: 'Гарнизон городской стражи, плац и казармы для солдат.',
          visibleOnTv: true,
        },
        {
          id: 'hs-ashborn-inn',
          label: 'Гостиный двор',
          category: 'inn',
          x: 61,
          y: 31,
          targetLocationId: 'loc-inn',
          description: 'Постоялый двор «Ржавая кружка» — комнаты для длительного отдыха.',
          visibleOnTv: true,
        },
        {
          id: 'hs-ashborn-ruins',
          label: 'Северные руины',
          category: 'dungeon',
          x: 21,
          y: 17,
          targetLocationId: 'loc-dungeon-hall',
          description: 'Дорога за Северными воротами к Залу древних колонн (тактический бой).',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-tavern',
      name: 'Таверна «Сломанный щит»',
      kind: 'city',
      description: 'Уютный зал таверны: барная стойка, камин и дубовые столы для встреч с нанимателями.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 770,
      graphY: 420,
      map: {
        imageUrl: TAVERN_MAP_URL,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
      },
      hotspots: [
        {
          id: 'hs-tavern-exit',
          label: 'Выход в Эшборн',
          category: 'portal',
          x: 16,
          y: 88,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Вернуться на улицы города Эшборн.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-notice-board',
      name: 'Площадь и доска объявлений',
      kind: 'city',
      description: 'Центральная рыночная площадь с заказами на чудовищ, наградами и новостями королевства.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 780,
      graphY: 250,
      map: {
        imageUrl: null,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
      },
      hotspots: [
        {
          id: 'hs-board-exit',
          label: 'Вернуться на карту города',
          category: 'portal',
          x: 15,
          y: 84,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Вернуться к общему плану Эшборна.',
          visibleOnTv: true,
        },
        {
          id: 'hs-board-ruins',
          label: 'Контракт: Северные руины',
          category: 'dungeon',
          x: 80,
          y: 26,
          targetLocationId: 'loc-dungeon-hall',
          description: 'Отправиться по объявлению к Залу древних колонн.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-armory',
      name: 'Оружейная кузня',
      kind: 'city',
      description: 'Мастерская кузнеца Железного Молота: торговля клинками, доспехами и снаряжением.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 110,
      graphY: 430,
      map: {
        imageUrl: null,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
      },
      hotspots: [
        {
          id: 'hs-armory-exit',
          label: 'Выход в Эшборн',
          category: 'portal',
          x: 15,
          y: 85,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Вернуться на улицы города.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-barracks',
      name: 'Казармы стражи',
      kind: 'city',
      description: 'Западный бастион и казармы. Место службы и ночлега стражников и солдат.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 90,
      graphY: 250,
      map: {
        imageUrl: null,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
      },
      hotspots: [
        {
          id: 'hs-barracks-exit',
          label: 'Выход в Эшборн',
          category: 'portal',
          x: 84,
          y: 84,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Вернуться на карту города.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-inn',
      name: 'Гостиный двор «Ржавая кружка»',
      kind: 'city',
      description: 'Тихий постоялый двор у Северных ворот для отдыха и восстановления сил партии.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 760,
      graphY: 85,
      map: {
        imageUrl: null,
        cols: 16,
        rows: 9,
        showGrid: false,
        gridOpacity: 0.2,
      },
      hotspots: [
        {
          id: 'hs-inn-exit',
          label: 'Выход в Эшборн',
          category: 'portal',
          x: 16,
          y: 84,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Выйти на городскую площадь.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
    {
      id: 'loc-dungeon-hall',
      name: 'Зал древних колонн',
      kind: 'tactical',
      description: 'Заброшенное каменное святилище к северу от Эшборна. Тактическая боевая карта с сеткой.',
      parentLocationId: DEFAULT_CITY_ID,
      affectedByTimeOfDay: false,
      graphX: 110,
      graphY: 85,
      map: {
        imageUrl: DUNGEON_HALL_MAP_URL,
        cols: 16,
        rows: 9,
        showGrid: true,
        gridOpacity: 0.25,
        lighting: 'dim',
      },
      hotspots: [
        {
          id: 'hs-dungeon-exit',
          label: 'Назад в Эшборн',
          category: 'portal',
          x: 8,
          y: 50,
          targetLocationId: DEFAULT_CITY_ID,
          description: 'Покинуть руины и вернуться в город.',
          visibleOnTv: true,
        },
      ],
      tokens: [],
    },
  ];
}

function buildDefaultAbilities(
  catalogs: GameCatalogs,
  overrides?: Record<string, number | null>
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const ab of catalogs.abilities) {
    result[ab.id] = 10;
  }
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        result[k] = Math.max(1, Math.min(30, Math.round(v)));
      }
    }
  }
  return result;
}

function createEmptyDraft(catalogs: GameCatalogs, colorIndex: number): CharacterDraft {
  const abilities: Record<string, number | null> = {};
  for (const ab of catalogs.abilities) {
    abilities[ab.id] = null;
  }
  return {
    name: '',
    classId: '',
    backgroundId: '',
    speciesId: '',
    color: TOKEN_PALETTE[colorIndex % TOKEN_PALETTE.length],
    maxHp: null,
    ac: null,
    xp: 0,
    gold: 0,
    abilities,
    backgroundAbilityBonuses: {},
    proficientSkillIds: [],
    expertiseSkillIds: [],
    proficiencyIds: [],
    senses: '',
    visions: [{ visionId: 'normal', rangeFt: null }],
    privateNote: '',
  };
}

export function createDefaultState(): FullGameState {
  const now = Date.now();
  const catalogs = createDefaultCatalogs();
  const locations = createDefaultLocations();
  const startLocation = locations[0];

  return {
    version: 1,
    updatedAt: now,
    accounts: [],
    creationRequests: [],
    catalogs,
    locations,
    activeLocationId: startLocation.id,
    gameClock: createDefaultGameClock(now),
    tvDisplay: {
      phase: 'title_splash',
      campaignTitle: 'Хроники Эшборна',
      campaignSubtitle: 'Настольное приключение в землях Севера',
      titleCrestUrl: TITLE_CREST_URL,
      travelBackdropUrl: TRAVEL_BACKDROP_URL,
      splashAudioUrl: null,
      splashAudioName: null,
      audioMuted: false,
      startedAt: now,
    },
    scene: {
      locationName: startLocation.name,
      mode: 'exploration',
      round: 1,
      activeTurnTokenId: null,
      activeEvent: null,
    },
    map: { ...startLocation.map },
    players: [],
    tokens: [],
    eventLog: [
      {
        id: 'evt-init-1',
        scope: 'public',
        title: 'Стол готов',
        message: 'Стартовая локация: Эшборн — Торговый город. Мастер может подготовить карту и начать игру.',
        timestamp: now,
        tone: 'neutral',
      },
    ],
  };
}

export class GameStore {
  private state: FullGameState;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.state = this.loadFromDisk();
  }

  private getLocationById(locationId: string | undefined): GameLocation {
    if (locationId) {
      const found = this.state.locations.find((l) => l.id === locationId);
      if (found) return found;
    }
    return this.state.locations[0];
  }

  private buildTokensForLocation(loc: GameLocation): MapToken[] {
    const playerTokens: MapToken[] = this.state.players
      .filter((p) => p.locationId === loc.id)
      .map((p) => {
        const isDead = p.deathSaves?.status === 'dead';
        const isUnconscious =
          !isDead &&
          (p.hp <= 0 ||
            p.conditions.some((c) => c.trim().toLowerCase().includes('бессознат')));
        return {
          id: `token-player-${p.id}`,
          label: p.name,
          kind: 'player' as const,
          playerId: p.id,
          color: p.color,
          x: p.posX,
          y: p.posY,
          size: 1,
          visibleOnTv: true,
          initiative: p.initiative,
          portraitUrl: p.portraitUrl ?? null,
          conditions: [...p.conditions],
          combatStatus: isDead
            ? ('dead' as const)
            : isUnconscious
              ? ('unconscious' as const)
              : ('alive' as const),
        };
      });
    const npcTokens: MapToken[] = (loc.tokens || [])
      .filter((t) => t.kind !== 'player')
      .map((t) => {
        const linkedMonster = t.monsterId
          ? this.state.catalogs.monsters.find((m) => m.id === t.monsterId)
          : undefined;
        return {
          ...t,
          portraitUrl: linkedMonster?.portraitUrl ?? t.portraitUrl ?? null,
        };
      });
    return [...playerTokens, ...npcTokens];
  }

  private syncActiveLocationView() {
    if (!this.state.locations || this.state.locations.length === 0) {
      this.state.locations = createDefaultLocations();
    }
    const activeLoc = this.getLocationById(this.state.activeLocationId);
    this.state.activeLocationId = activeLoc.id;
    this.state.map = { ...activeLoc.map };
    this.state.scene.locationName = activeLoc.name;
    this.state.tokens = this.buildTokensForLocation(activeLoc);

    if (
      this.state.scene.activeTurnTokenId &&
      !this.state.tokens.some((t) => t.id === this.state.scene.activeTurnTokenId)
    ) {
      this.state.scene.activeTurnTokenId = null;
    }
  }

  private migrateState(parsed: Partial<FullGameState>): FullGameState {
    const fallback = createDefaultState();
    const defaults = createDefaultCatalogs();
    const rawCatalogs = parsed.catalogs || ({} as Partial<GameCatalogs>);

    const hadModifiersSchema = Array.isArray(rawCatalogs.abilityModifiers) && rawCatalogs.abilityModifiers.length > 0;
    const rawAbilities =
      Array.isArray(rawCatalogs.abilities) && rawCatalogs.abilities.length > 0
        ? rawCatalogs.abilities
        : defaults.abilities;

    const rawProficiencies =
      Array.isArray(rawCatalogs.proficiencies) && rawCatalogs.proficiencies.length > 0
        ? [...rawCatalogs.proficiencies]
        : [...defaults.proficiencies];
    if (!hadModifiersSchema && !rawProficiencies.some((p) => p.id === 'armor_shield')) {
      const shieldProf = defaults.proficiencies.find((p) => p.id === 'armor_shield');
      if (shieldProf) rawProficiencies.push(shieldProf);
    }

    const hadWeaponPropertiesSchema =
      Array.isArray(rawCatalogs.weaponProperties) && rawCatalogs.weaponProperties.length > 0;
    const rawWeaponProperties =
      Array.isArray(rawCatalogs.weaponProperties) && rawCatalogs.weaponProperties.length > 0
        ? rawCatalogs.weaponProperties
        : defaults.weaponProperties;

    const rawWeaponMasteries =
      Array.isArray(rawCatalogs.weaponMasteries) && rawCatalogs.weaponMasteries.length > 0
        ? rawCatalogs.weaponMasteries
        : defaults.weaponMasteries;

    const baseGearItems =
      Array.isArray(rawCatalogs.gearItems) && rawCatalogs.gearItems.length > 0
        ? [...rawCatalogs.gearItems]
        : [...defaults.gearItems];
    const existingGearIds = new Set(baseGearItems.map((g) => g.id));
    for (const defSpellGear of DEFAULT_SPELLCASTING_GEAR_ITEMS) {
      if (!existingGearIds.has(defSpellGear.id)) {
        baseGearItems.push({ ...defSpellGear });
      }
    }
    const rawGearItems = baseGearItems;

    const rawSpells =
      Array.isArray(rawCatalogs.spells) && rawCatalogs.spells.length > 0
        ? rawCatalogs.spells
        : defaults.spells;

    const rawWeapons =
      Array.isArray(rawCatalogs.weapons) && rawCatalogs.weapons.length > 0
        ? rawCatalogs.weapons.map((w) => {
            const defaultMatch =
              defaults.weapons.find((dw) => dw.id === w.id) ??
              defaults.weapons.find(
                (dw) => dw.name.trim().toLowerCase() === (w.name || '').trim().toLowerCase()
              );
            const rangeType =
              w.rangeType === 'melee' || w.rangeType === 'ranged'
                ? w.rangeType
                : inferWeaponRangeType(w.name, w.properties);
            const inferred = inferWeaponReachRange(rangeType, w.properties);
            const propertyIds =
              Array.isArray(w.propertyIds) && w.propertyIds.length > 0
                ? Array.from(new Set(w.propertyIds))
                : defaultMatch?.propertyIds
                  ? [...defaultMatch.propertyIds]
                  : inferWeaponPropertyIdsFromText(w.properties);
            const versatileDamage =
              w.versatileDamage ??
              defaultMatch?.versatileDamage ??
              inferVersatileDamageFromText(w.properties);
            const thrownNormalFt =
              typeof w.thrownNormalFt === 'number' && Number.isFinite(w.thrownNormalFt)
                ? Math.round(w.thrownNormalFt)
                : propertyIds.includes('prop-thrown')
                  ? defaultMatch?.thrownNormalFt ?? 20
                  : undefined;
            const thrownMaxFt =
              typeof w.thrownMaxFt === 'number' && Number.isFinite(w.thrownMaxFt)
                ? Math.round(w.thrownMaxFt)
                : propertyIds.includes('prop-thrown')
                  ? defaultMatch?.thrownMaxFt ?? 60
                  : undefined;
            const resolvedMastery = resolveWeaponMasteryRef(
              {
                id: w.id,
                name: w.name,
                category: w.category === 'martial' ? 'martial' : 'simple',
                rangeType,
                damage: w.damage,
                properties: w.properties,
                masteryId: w.masteryId ?? defaultMatch?.masteryId ?? null,
                mastery: w.mastery || defaultMatch?.mastery || '',
                weight: w.weight,
                price: w.price,
              },
              { weaponMasteries: rawWeaponMasteries }
            );
            const ammoItemId =
              w.ammoItemId !== undefined
                ? w.ammoItemId
                : propertyIds.includes('prop-ammunition')
                  ? defaultMatch?.ammoItemId ??
                    ((w.name || '').toLowerCase().includes('арбалет')
                      ? 'gear-bolts'
                      : (w.name || '').toLowerCase().includes('лук')
                        ? 'gear-arrows'
                        : null)
                  : null;

            if (rangeType === 'ranged') {
              const normal =
                typeof w.rangeNormalFt === 'number' &&
                Number.isFinite(w.rangeNormalFt) &&
                w.rangeNormalFt >= 0
                  ? Math.round(w.rangeNormalFt)
                  : inferred.rangeNormalFt ?? 80;
              const max =
                typeof w.rangeMaxFt === 'number' && Number.isFinite(w.rangeMaxFt) && w.rangeMaxFt >= 0
                  ? Math.max(normal, Math.round(w.rangeMaxFt))
                  : Math.max(normal, inferred.rangeMaxFt ?? normal * 4);
              const nextWeapon = {
                ...w,
                category: w.category === 'martial' ? ('martial' as const) : ('simple' as const),
                rangeType,
                reachFt: undefined,
                rangeNormalFt: normal,
                rangeMaxFt: max,
                propertyIds,
                versatileDamage,
                thrownNormalFt,
                thrownMaxFt,
                masteryId: resolvedMastery?.id ?? null,
                mastery: resolvedMastery?.name ?? (w.mastery || ''),
                ammoItemId,
              };
              nextWeapon.properties = formatWeaponPropertiesSummary(nextWeapon, {
                weaponProperties: rawWeaponProperties,
              });
              return nextWeapon;
            }
            const baseReach =
              typeof w.reachFt === 'number' && Number.isFinite(w.reachFt) && w.reachFt >= 0
                ? Math.round(w.reachFt)
                : inferred.reachFt ?? 5;
            const reach = propertyIds.includes('prop-reach') && baseReach < 10 ? baseReach + 5 : baseReach;
            const nextWeapon = {
              ...w,
              category: w.category === 'martial' ? ('martial' as const) : ('simple' as const),
              rangeType,
              reachFt: reach,
              rangeNormalFt: undefined,
              rangeMaxFt: undefined,
              propertyIds,
              versatileDamage,
              thrownNormalFt,
              thrownMaxFt,
              masteryId: resolvedMastery?.id ?? null,
              mastery: resolvedMastery?.name ?? (w.mastery || ''),
              ammoItemId,
            };
            nextWeapon.properties = formatWeaponPropertiesSummary(nextWeapon, {
              weaponProperties: rawWeaponProperties,
            });
            return nextWeapon;
          })
        : defaults.weapons;

    if (!hadWeaponPropertiesSchema) {
      for (const extraId of ['wpn-hand-crossbow', 'wpn-heavy-crossbow']) {
        if (!rawWeapons.some((w) => w.id === extraId)) {
          const def = defaults.weapons.find((dw) => dw.id === extraId);
          if (def) rawWeapons.push({ ...def, propertyIds: def.propertyIds ? [...def.propertyIds] : undefined });
        }
      }
    }

    const rawArmors =
      Array.isArray(rawCatalogs.armors) && rawCatalogs.armors.length > 0
        ? rawCatalogs.armors.map((a) => {
            const cat: ArmorCategory =
              a.category === 'shield'
                ? 'shield'
                : a.category === 'heavy'
                  ? 'heavy'
                  : a.category === 'medium'
                    ? 'medium'
                    : 'light';
            const parsedAc = parseLegacyArmorClass(a.armorClass, cat);
            const acBase = typeof a.acBase === 'number' && Number.isFinite(a.acBase) ? Math.round(a.acBase) : parsedAc.acBase;
            const acAbilityId = a.acAbilityId !== undefined ? a.acAbilityId : parsedAc.acAbilityId;
            const acMaxBonus = a.acMaxBonus !== undefined ? a.acMaxBonus : parsedAc.acMaxBonus;
            return {
              ...a,
              category: cat,
              acBase,
              acAbilityId,
              acMaxBonus,
              armorClass: formatArmorClassFormula({ category: cat, acBase, acAbilityId, acMaxBonus }, rawAbilities),
            };
          })
        : [...defaults.armors];

    if (!hadModifiersSchema && !rawArmors.some((a) => a.category === 'shield')) {
      const defaultShield = defaults.armors.find((a) => a.category === 'shield');
      if (defaultShield) rawArmors.push(defaultShield);
    }

    const rawVisions =
      Array.isArray(rawCatalogs.visions) && rawCatalogs.visions.length > 0
        ? rawCatalogs.visions.map((v) => ({
            id: v.id || makeId('vis'),
            name: (v.name || '').trim() || 'Зрение',
            behavior: normalizeVisionBehavior(v.behavior ?? v.id),
            description: (v.description || '').trim(),
          }))
        : defaults.visions;
    const validVisionIds = new Set(rawVisions.map((v) => v.id));

    const defaultFeatsById = new Map(defaults.feats.map((f) => [f.id, f]));
    const rawFeats =
      Array.isArray(rawCatalogs.feats) && rawCatalogs.feats.length > 0
        ? rawCatalogs.feats.map((f) => {
            const def = defaultFeatsById.get(f.id);
            return {
              ...def,
              ...f,
              id: f.id || makeId('feat'),
              name: (f.name || '').trim() || def?.name || 'Черта',
              category: f.category ?? def?.category ?? 'origin',
              description: (f.description || '').trim() || def?.description || '',
              automatedSummary:
                f.automatedSummary ?? def?.automatedSummary ?? AUTOMATED_FEAT_SUMMARIES[f.id],
            };
          })
        : defaults.feats.map((f) => ({ ...f }));
    // Merge newly added feats (Fighting Styles, General, Epic Boons, etc.) missing from persisted state
    const existingFeatIds = new Set(rawFeats.map((f) => f.id));
    for (const defFeat of defaults.feats) {
      if (!existingFeatIds.has(defFeat.id)) {
        rawFeats.push({ ...defFeat });
      }
    }

    const defaultFeatureOptionsById = new Map(defaults.featureOptions.map((o) => [o.id, o]));
    const rawFeatureOptions =
      Array.isArray(rawCatalogs.featureOptions) && rawCatalogs.featureOptions.length > 0
        ? rawCatalogs.featureOptions.map((o) => {
            const def = defaultFeatureOptionsById.get(o.id);
            return {
              ...def,
              ...o,
              id: o.id || makeId('fopt'),
              kind: o.kind ?? def?.kind ?? 'class_choice',
              name: (o.name || '').trim() || def?.name || 'Опция',
              description: (o.description || '').trim() || def?.description || '',
            };
          })
        : defaults.featureOptions.map((o) => ({ ...o }));
    const existingOptIds = new Set(rawFeatureOptions.map((o) => o.id));
    for (const defOpt of defaults.featureOptions) {
      if (!existingOptIds.has(defOpt.id)) {
        rawFeatureOptions.push({ ...defOpt });
      }
    }

    const defaultConditionsById = new Map(defaults.conditions.map((c) => [c.id, c]));
    const rawConditions =
      Array.isArray(rawCatalogs.conditions) && rawCatalogs.conditions.length > 0
        ? rawCatalogs.conditions.map((c) => {
            const def = defaultConditionsById.get(c.id);
            return {
              id: c.id || makeId('cond'),
              name: (c.name || '').trim() || 'Статус',
              description: (c.description || '').trim(),
              automationKey: c.automationKey ?? def?.automationKey,
              automatedSummary: c.automatedSummary ?? def?.automatedSummary,
            };
          })
        : [...defaults.conditions];
    // Append any newly introduced system conditions missing from persisted catalogs
    for (const defCond of defaults.conditions) {
      if (!rawConditions.some((c) => c.id === defCond.id)) {
        rawConditions.push({ ...defCond });
      }
    }

    const defaultClassesById = new Map(defaults.classes.map((c) => [c.id, c]));
    const rawClasses =
      Array.isArray(rawCatalogs.classes) && rawCatalogs.classes.length > 0
        ? rawCatalogs.classes.map((c) => {
            const def = defaultClassesById.get(c.id);
            const hasStructured =
              Array.isArray(c.savingThrowAbilityIds) ||
              Array.isArray(c.allowedSkillIds) ||
              typeof c.anySkillAllowed === 'boolean' ||
              Array.isArray(c.weaponProficiencyIds) ||
              Array.isArray(c.armorProficiencyIds);
            if (!hasStructured && def) {
              return {
                ...def,
                name: c.name || def.name,
                description: c.description || def.description,
              };
            }
            return {
              ...c,
              hitDie:
                typeof c.hitDie === 'number' && Number.isFinite(c.hitDie) && c.hitDie >= 4
                  ? Math.round(c.hitDie)
                  : def?.hitDie ?? 8,
              hpPerLevelHint:
                typeof c.hpPerLevelHint === 'string' && c.hpPerLevelHint.trim()
                  ? c.hpPerLevelHint.trim()
                  : def?.hpPerLevelHint,
              proficiencyBonusByLevel:
                Array.isArray(c.proficiencyBonusByLevel) && c.proficiencyBonusByLevel.length === 20
                  ? c.proficiencyBonusByLevel.map((v) => clamp(Math.round(Number(v) || 2), 1, 12))
                  : def?.proficiencyBonusByLevel ?? [
                      2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6,
                    ],
              classResources: Array.isArray(c.classResources)
                ? c.classResources
                : def?.classResources ?? [],
              savingThrowAbilityIds: Array.isArray(c.savingThrowAbilityIds)
                ? c.savingThrowAbilityIds
                : def?.savingThrowAbilityIds ?? [],
              skillChoiceCount:
                typeof c.skillChoiceCount === 'number' && Number.isFinite(c.skillChoiceCount)
                  ? clamp(Math.round(c.skillChoiceCount), 0, 18)
                  : def?.skillChoiceCount ?? 2,
              allowedSkillIds: Array.isArray(c.allowedSkillIds)
                ? c.allowedSkillIds
                : def?.allowedSkillIds ?? [],
              anySkillAllowed:
                typeof c.anySkillAllowed === 'boolean'
                  ? c.anySkillAllowed
                  : def?.anySkillAllowed ?? false,
              weaponProficiencyIds: Array.isArray(c.weaponProficiencyIds)
                ? c.weaponProficiencyIds
                : def?.weaponProficiencyIds ?? [],
              weaponProficiencyNote:
                typeof c.weaponProficiencyNote === 'string'
                  ? c.weaponProficiencyNote
                  : def?.weaponProficiencyNote,
              armorProficiencyIds: Array.isArray(c.armorProficiencyIds)
                ? c.armorProficiencyIds
                : def?.armorProficiencyIds ?? [],
            };
          })
        : defaults.classes;

    const rawSubclasses =
      Array.isArray(rawCatalogs.subclasses) && rawCatalogs.subclasses.length > 0
        ? rawCatalogs.subclasses.map((sc) => ({
            id: sc.id || makeId('sub'),
            classId: sc.classId || rawClasses[0]?.id || '',
            name: (sc.name || '').trim() || 'Подкласс',
            description: (sc.description || '').trim(),
          }))
        : defaults.subclasses;

    const rawClassFeatures =
      Array.isArray(rawCatalogs.classFeatures) && rawCatalogs.classFeatures.length > 0
        ? rawCatalogs.classFeatures.map((f) => ({
            ...f,
            id: f.id || makeId('cfeat'),
            classId: f.classId || rawClasses[0]?.id || '',
            level: clamp(Math.round(Number(f.level) || 1), 1, 20),
            name: (f.name || '').trim() || 'Умение',
            description: (f.description || '').trim(),
            automatedSummary: f.automatedSummary ?? AUTOMATED_CLASS_FEATURE_SUMMARIES[f.id],
          }))
        : defaults.classFeatures;

    const rawSubclassFeatures =
      Array.isArray(rawCatalogs.subclassFeatures) && rawCatalogs.subclassFeatures.length > 0
        ? rawCatalogs.subclassFeatures.map((f) => ({
            ...f,
            id: f.id || makeId('scfeat'),
            classId: f.classId || rawClasses[0]?.id || '',
            subclassId: f.subclassId || '',
            level: clamp(Math.round(Number(f.level) || 3), 1, 20),
            name: (f.name || '').trim() || 'Умение подкласса',
            description: (f.description || '').trim(),
            automatedSummary: f.automatedSummary ?? AUTOMATED_SUBCLASS_FEATURE_SUMMARIES[f.id],
          }))
        : defaults.subclassFeatures;

    const defaultBgsById = new Map(defaults.backgrounds.map((b) => [b.id, b]));
    const rawBackgrounds =
      Array.isArray(rawCatalogs.backgrounds) && rawCatalogs.backgrounds.length > 0
        ? rawCatalogs.backgrounds.map((b) => {
            const def = defaultBgsById.get(b.id);
            const hasStructured =
              Array.isArray(b.abilityIds) ||
              b.featId !== undefined ||
              Array.isArray(b.skillIds);
            if (!hasStructured && def) {
              return {
                ...def,
                name: b.name || def.name,
                description: b.description || def.description,
              };
            }
            return {
              ...b,
              abilityIds: Array.isArray(b.abilityIds) ? b.abilityIds : def?.abilityIds ?? [],
              featId: b.featId !== undefined ? b.featId : def?.featId ?? null,
              skillIds: Array.isArray(b.skillIds) ? b.skillIds : def?.skillIds ?? [],
            };
          })
        : defaults.backgrounds;

    const catalogs: GameCatalogs = {
      abilities: rawAbilities,
      abilityModifiers: hadModifiersSchema
        ? sortAbilityModifiers(rawCatalogs.abilityModifiers!)
        : defaults.abilityModifiers,
      classes: rawClasses,
      subclasses: rawSubclasses,
      classFeatures: rawClassFeatures,
      subclassFeatures: rawSubclassFeatures,
      backgrounds: rawBackgrounds,
      feats: rawFeats,
      featureOptions: rawFeatureOptions,
      species:
        Array.isArray(rawCatalogs.species) && rawCatalogs.species.length > 0
          ? rawCatalogs.species
          : defaults.species,
      levels:
        Array.isArray(rawCatalogs.levels) && rawCatalogs.levels.length > 0
          ? sortLevels(rawCatalogs.levels)
          : defaults.levels,
      skills:
        Array.isArray(rawCatalogs.skills) && rawCatalogs.skills.length > 0
          ? rawCatalogs.skills
          : defaults.skills,
      proficiencies: rawProficiencies,
      visions: rawVisions,
      conditions: rawConditions,
      weaponProperties: rawWeaponProperties,
      weaponMasteries: rawWeaponMasteries,
      weapons: rawWeapons,
      armors: rawArmors,
      gearItems: rawGearItems,
      spells: rawSpells,
      monsters: Array.isArray(rawCatalogs.monsters)
        ? rawCatalogs.monsters.map((m) => ({
            ...m,
            visions: normalizeEntityVisions(m.visions, validVisionIds),
          }))
        : defaults.monsters,
    };

    const hadAccountsSchema = Array.isArray(parsed.accounts);
    const hadLocationsSchema = Array.isArray(parsed.locations) && parsed.locations.length > 0;
    const accounts: UserAccount[] = hadAccountsSchema ? (parsed.accounts as UserAccount[]) : [];
    const creationRequests: CharacterCreationRequest[] = Array.isArray(parsed.creationRequests)
      ? parsed.creationRequests
      : [];

    const locations: GameLocation[] = hadLocationsSchema
      ? (parsed.locations as GameLocation[]).map((loc, idx) => ({
          id: loc.id || makeId('loc'),
          name: loc.name || `Локация ${idx + 1}`,
          kind: loc.kind === 'tactical' ? 'tactical' : 'city',
          description: typeof loc.description === 'string' ? loc.description : '',
          parentLocationId: loc.parentLocationId ?? null,
          affectedByTimeOfDay:
            typeof loc.affectedByTimeOfDay === 'boolean'
              ? loc.affectedByTimeOfDay
              : loc.id === DEFAULT_CITY_ID,
          ambientAudioUrl:
            typeof loc.ambientAudioUrl === 'string' &&
            /^\/uploads\/[a-zA-Z0-9._-]+\.mp3$/.test(loc.ambientAudioUrl)
              ? loc.ambientAudioUrl
              : null,
          ambientAudioName:
            typeof loc.ambientAudioName === 'string' && loc.ambientAudioName.trim()
              ? loc.ambientAudioName.trim().slice(0, 80)
              : null,
          graphX: typeof loc.graphX === 'number' ? loc.graphX : 180 + (idx % 4) * 220,
          graphY: typeof loc.graphY === 'number' ? loc.graphY : 120 + Math.floor(idx / 4) * 180,
          map: {
            imageUrl: loc.map?.imageUrl ?? null,
            cols: clamp(Math.round(loc.map?.cols || 16), 6, 32),
            rows: clamp(Math.round(loc.map?.rows || 9), 4, 24),
            showGrid:
              typeof loc.map?.showGrid === 'boolean'
                ? loc.map.showGrid
                : loc.kind === 'tactical',
            gridOpacity: typeof loc.map?.gridOpacity === 'number' ? loc.map.gridOpacity : 0.25,
            lighting: normalizeMapLighting(loc.map?.lighting, 'bright'),
          },
          hotspots: Array.isArray(loc.hotspots) ? loc.hotspots : [],
          tokens: Array.isArray(loc.tokens)
            ? loc.tokens.filter((t) => t.kind !== 'player')
            : [],
        }))
      : createDefaultLocations();

    const activeLocationId =
      hadLocationsSchema &&
      parsed.activeLocationId &&
      locations.some((l) => l.id === parsed.activeLocationId)
        ? parsed.activeLocationId
        : locations[0].id;

    const activeLoc = locations.find((l) => l.id === activeLocationId) ?? locations[0];

    const defaultClassId = catalogs.classes[0]?.id ?? '';
    const defaultBackgroundId = catalogs.backgrounds[0]?.id ?? '';
    const defaultSpeciesId = catalogs.species[0]?.id ?? '';

    const rawPlayers = (parsed.players ?? []).filter((p) =>
      hadAccountsSchema ? true : !LEGACY_SEEDED_PLAYER_IDS.has(p.id)
    );
    const legacyTokens = (parsed.tokens ?? []).filter((t) =>
      hadAccountsSchema ? true : !LEGACY_SEEDED_TOKEN_IDS.has(t.id)
    );

    const migratedPlayers: PlayerCharacter[] = rawPlayers.map((raw, idx) => {
      const p = raw as Partial<PlayerCharacter>;
      let classId = p.classId ?? '';
      if (!classId && p.role) {
        const byName = catalogs.classes.find(
          (c) => c.name.toLowerCase() === p.role!.trim().toLowerCase()
        );
        classId = byName?.id ?? defaultClassId;
      }
      if (!classId) classId = defaultClassId;

      const resolvedClass = catalogs.classes.find((c) => c.id === classId);
      const xp = Math.max(0, Math.floor(Number(p.xp) || 0));
      const level = computeLevelFromXp(xp, catalogs.levels);

      const targetLocId =
        p.locationId && locations.some((l) => l.id === p.locationId)
          ? p.locationId
          : activeLoc.id;
      const targetLoc = locations.find((l) => l.id === targetLocId) ?? activeLoc;

      const legacyTok = legacyTokens.find((t) => t.playerId === p.id);
      const fallbackSpawn = getDefaultSpawnPosition(targetLoc, idx);
      const posX =
        typeof p.posX === 'number' && Number.isFinite(p.posX)
          ? clamp(p.posX, 0, Math.max(0, targetLoc.map.cols - 1))
          : legacyTok
            ? clamp(legacyTok.x, 0, Math.max(0, targetLoc.map.cols - 1))
            : fallbackSpawn.x;
      const posY =
        typeof p.posY === 'number' && Number.isFinite(p.posY)
          ? clamp(p.posY, 0, Math.max(0, targetLoc.map.rows - 1))
          : legacyTok
            ? clamp(legacyTok.y, 0, Math.max(0, targetLoc.map.rows - 1))
            : fallbackSpawn.y;

      const builtAbilities = buildDefaultAbilities(catalogs, p.abilities);
      const builtInventory = Array.isArray(p.inventory) ? p.inventory : [];
      const defaultInit = computePlayerInitiative(builtAbilities, catalogs);

      const validSubclassId =
        level >= 3 &&
        typeof p.subclassId === 'string' &&
        catalogs.subclasses.some((sc) => sc.id === p.subclassId && sc.classId === classId)
          ? p.subclassId
          : undefined;
      const computedAc = computePlayerAc(
        {
          abilities: builtAbilities,
          inventory: builtInventory,
          classId,
          subclassId: validSubclassId,
          level,
        },
        catalogs
      );
      const acknowledgedLevel =
        typeof p.acknowledgedLevel === 'number' && Number.isFinite(p.acknowledgedLevel)
          ? Math.max(1, Math.min(20, Math.floor(p.acknowledgedLevel)))
          : level;

      return {
        id: p.id || makeId('player'),
        ownerAccountId: p.ownerAccountId,
        name: p.name || 'Безымянный',
        role: resolvedClass?.name || p.role || 'Без класса',
        classId,
        subclassId: validSubclassId,
        backgroundId: p.backgroundId || defaultBackgroundId,
        speciesId: p.speciesId || defaultSpeciesId,
        xp,
        level,
        acknowledgedLevel,
        color: p.color || '#F59E0B',
        hp: typeof p.hp === 'number' ? p.hp : 10,
        maxHp: typeof p.maxHp === 'number' ? Math.max(1, p.maxHp) : 10,
        tempHp: typeof p.tempHp === 'number' ? Math.max(0, p.tempHp) : 0,
        ac: computedAc,
        initiative:
          hadModifiersSchema && typeof p.initiative === 'number' && Number.isFinite(p.initiative)
            ? Math.round(p.initiative)
            : defaultInit,
        speed:
          typeof p.speed === 'number' && Number.isFinite(p.speed) && p.speed >= 0
            ? Math.round(p.speed)
            : 30,
        exhaustionLevel:
          typeof p.exhaustionLevel === 'number' && Number.isFinite(p.exhaustionLevel) && p.exhaustionLevel > 0
            ? clamp(Math.round(p.exhaustionLevel), 1, 6)
            : undefined,
        deathSaves:
          p.deathSaves && typeof p.deathSaves === 'object'
            ? {
                successes: clamp(Math.round(Number(p.deathSaves.successes) || 0), 0, 3),
                failures: clamp(Math.round(Number(p.deathSaves.failures) || 0), 0, 3),
                status:
                  p.deathSaves.status === 'dying' ||
                  p.deathSaves.status === 'stabilized' ||
                  p.deathSaves.status === 'dead'
                    ? p.deathSaves.status
                    : 'none',
                lastRollRound:
                  typeof p.deathSaves.lastRollRound === 'number'
                    ? Math.round(p.deathSaves.lastRollRound)
                    : undefined,
              }
            : undefined,
        conditions: Array.isArray(p.conditions) ? p.conditions : [],
        isConnected: false,
        locationId: targetLoc.id,
        locationName: targetLoc.name,
        locationNote: typeof p.locationNote === 'string' ? p.locationNote : '',
        posX,
        posY,
        portraitUrl: typeof p.portraitUrl === 'string' ? p.portraitUrl : null,
        gold: typeof p.gold === 'number' ? Math.max(0, p.gold) : 0,
        abilities: builtAbilities,
        proficientSkillIds: Array.isArray(p.proficientSkillIds) ? p.proficientSkillIds : [],
        expertiseSkillIds: Array.isArray(p.expertiseSkillIds) ? p.expertiseSkillIds : [],
        proficiencyIds: Array.isArray(p.proficiencyIds) ? p.proficiencyIds : [],
        senses: typeof p.senses === 'string' ? p.senses : '',
        visions:
          Array.isArray(p.visions) && p.visions.length > 0
            ? normalizeEntityVisions(p.visions, validVisionIds)
            : validVisionIds.has('normal')
              ? [{ visionId: 'normal', rangeFt: null }]
              : [],
        inventory: builtInventory,
        spellcasting: normalizePlayerSpellcasting(p.spellcasting),
        featureState: normalizePlayerFeatureState(p.featureState),
        privateNote: typeof p.privateNote === 'string' ? p.privateNote : '',
      };
    });

    // Always boot on the title splash screen so DM can prepare the restored board before revealing TV
    const rawTvDisplay = parsed.tvDisplay;
    const tvDisplay = {
      phase: 'title_splash' as const,
      campaignTitle:
        typeof rawTvDisplay?.campaignTitle === 'string' && rawTvDisplay.campaignTitle.trim()
          ? rawTvDisplay.campaignTitle.trim()
          : fallback.tvDisplay.campaignTitle,
      campaignSubtitle:
        typeof rawTvDisplay?.campaignSubtitle === 'string'
          ? rawTvDisplay.campaignSubtitle
          : fallback.tvDisplay.campaignSubtitle,
      titleCrestUrl: rawTvDisplay?.titleCrestUrl || TITLE_CREST_URL,
      travelBackdropUrl: rawTvDisplay?.travelBackdropUrl || TRAVEL_BACKDROP_URL,
      splashAudioUrl:
        typeof rawTvDisplay?.splashAudioUrl === 'string' &&
        /^\/uploads\/[a-zA-Z0-9._-]+\.mp3$/.test(rawTvDisplay.splashAudioUrl)
          ? rawTvDisplay.splashAudioUrl
          : null,
      splashAudioName:
        typeof rawTvDisplay?.splashAudioName === 'string' && rawTvDisplay.splashAudioName.trim()
          ? rawTvDisplay.splashAudioName.trim().slice(0, 80)
          : null,
      audioMuted: Boolean(rawTvDisplay?.audioMuted),
      startedAt: Date.now(),
    };

    const migratedScene = parsed.scene
      ? {
          ...parsed.scene,
          locationName: activeLoc.name,
          initiativeSession: null,
        }
      : {
          ...fallback.scene,
          locationName: activeLoc.name,
          initiativeSession: null,
        };

    const rawClock = parsed.gameClock;
    const gameClock: GameClockState =
      rawClock &&
      typeof rawClock.anchorGameMinutes === 'number' &&
      Number.isFinite(rawClock.anchorGameMinutes) &&
      typeof rawClock.anchorRealMs === 'number' &&
      Number.isFinite(rawClock.anchorRealMs)
        ? {
            anchorGameMinutes: Math.max(0, rawClock.anchorGameMinutes),
            anchorRealMs: rawClock.anchorRealMs,
            timeScale:
              typeof rawClock.timeScale === 'number' &&
              Number.isFinite(rawClock.timeScale) &&
              rawClock.timeScale >= 0
                ? rawClock.timeScale
                : DEFAULT_GAME_CLOCK_SCALE,
            paused: Boolean(rawClock.paused),
          }
        : createDefaultGameClock(Date.now());

    const nextState: FullGameState = {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      accounts,
      creationRequests,
      catalogs,
      disabledSpellSources: Array.isArray(parsed.disabledSpellSources)
        ? Array.from(
            new Set(
              parsed.disabledSpellSources
                .filter((s): s is string => typeof s === 'string')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          )
        : [],
      locations,
      activeLocationId: activeLoc.id,
      gameClock,
      tvDisplay,
      scene: migratedScene,
      map: { ...activeLoc.map },
      tokens: [],
      players: migratedPlayers,
      eventLog: Array.isArray(parsed.eventLog) ? parsed.eventLog : fallback.eventLog,
    };

    this.state = nextState;
    for (const pl of this.state.players) {
      this.syncPlayerEncumbrance(pl);
    }
    this.syncActiveLocationView();
    return this.state;
  }

  private loadFromDisk(): FullGameState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<FullGameState>;
        if (parsed && Array.isArray(parsed.players) && parsed.scene) {
          const migrated = this.migrateState(parsed);
          this.writeToDiskImmediate(migrated);
          return migrated;
        }
      }
    } catch (err) {
      console.error('Failed to load game-state.json, using default state:', err);
    }
    const fresh = createDefaultState();
    this.writeToDiskImmediate(fresh);
    return fresh;
  }

  private writeToDiskImmediate(snapshot: FullGameState) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpPath = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
      fs.renameSync(tmpPath, STATE_FILE);
    } catch (err) {
      console.error('Failed to persist game-state.json:', err);
    }
  }

  public scheduleSave() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.writeToDiskImmediate(this.state);
      this.saveTimer = null;
    }, 200);
  }

  public flushSave() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeToDiskImmediate(this.state);
  }

  public registerOrGetAccount(rawName: string): UserAccount | null {
    const cleanName = rawName.trim();
    if (!cleanName) return null;

    const existing = this.state.accounts.find(
      (a) => a.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) {
      return existing;
    }

    const created: UserAccount = {
      id: makeId('acc'),
      name: cleanName,
      createdAt: Date.now(),
    };
    this.state.accounts.push(created);
    this.bumpVersion();
    this.scheduleSave();
    return created;
  }

  private resolvePlayer(player: PlayerCharacter, connectedPlayerIds: Set<string>): PlayerCharacter {
    const classRef = this.state.catalogs.classes.find((c) => c.id === player.classId);
    const level = computeLevelFromXp(player.xp, this.state.catalogs.levels);
    const loc = this.getLocationById(player.locationId);
    const computedAc = computePlayerAc(player, this.state.catalogs);
    return {
      ...player,
      role: classRef?.name || player.role || 'Без класса',
      level,
      ac: computedAc,
      locationId: loc.id,
      locationName: loc.name,
      isConnected: connectedPlayerIds.has(player.id),
    };
  }

  private toPublicPlayer(player: PlayerCharacter, connectedPlayerIds: Set<string>): PublicPlayerInfo {
    const resolved = this.resolvePlayer(player, connectedPlayerIds);
    return {
      id: resolved.id,
      ownerAccountId: resolved.ownerAccountId,
      name: resolved.name,
      role: resolved.role,
      classId: resolved.classId,
      subclassId: resolved.subclassId,
      speciesId: resolved.speciesId,
      backgroundId: resolved.backgroundId,
      xp: resolved.xp,
      level: resolved.level,
      color: resolved.color,
      hp: resolved.hp,
      maxHp: resolved.maxHp,
      tempHp: resolved.tempHp,
      ac: resolved.ac,
      initiative: resolved.initiative,
      speed: resolved.speed ?? 30,
      exhaustionLevel: resolved.exhaustionLevel,
      deathSaves: resolved.deathSaves,
      conditions: resolved.conditions,
      isConnected: resolved.isConnected,
      locationId: resolved.locationId,
      locationName: resolved.locationName,
      locationNote: resolved.locationNote,
      posX: resolved.posX,
      posY: resolved.posY,
      portraitUrl: resolved.portraitUrl ?? null,
    };
  }

  public getPublicPlayers(connectedPlayerIds: Set<string>): PublicPlayerInfo[] {
    return this.state.players.map((p) => this.toPublicPlayer(p, connectedPlayerIds));
  }

  public projectForTv(connectedPlayerIds: Set<string>): TvGameState {
    const activeLoc = this.getLocationById(this.state.activeLocationId);
    const isTraveling = this.state.tvDisplay.phase === 'traveling';
    // Never leak new map tokens or hotspots while DM is still preparing during travel splash
    const visibleTokens = isTraveling
      ? []
      : this.state.tokens.filter((t) => t.visibleOnTv);
    const visibleHotspots = isTraveling
      ? []
      : activeLoc.hotspots.filter((h) => h.visibleOnTv);

    return {
      version: this.state.version,
      updatedAt: this.state.updatedAt,
      activeLocationId: activeLoc.id,
      locationKind: activeLoc.kind,
      locationAffectedByTimeOfDay: Boolean(activeLoc.affectedByTimeOfDay),
      locationAmbientAudioUrl: activeLoc.ambientAudioUrl ?? null,
      locationAmbientAudioName: activeLoc.ambientAudioName ?? null,
      gameClock: this.state.gameClock,
      tvDisplay: this.state.tvDisplay,
      scene: this.state.scene,
      map: this.state.map,
      hotspots: visibleHotspots,
      tokens: visibleTokens,
      players: this.getPublicPlayers(connectedPlayerIds),
      eventLog: this.state.eventLog.filter((e) => e.scope === 'public').slice(0, 20),
    };
  }

  public projectForPlayer(
    accountId: string | undefined,
    playerId: string | undefined,
    connectedPlayerIds: Set<string>
  ): PlayerGameState {
    const activeLoc = this.getLocationById(this.state.activeLocationId);
    const publicPlayers = this.getPublicPlayers(connectedPlayerIds);
    const currentAccount = accountId
      ? this.state.accounts.find((a) => a.id === accountId) ?? null
      : null;

    const myCharacters = currentAccount
      ? publicPlayers.filter((p) => p.ownerAccountId === currentAccount.id)
      : [];

    let self: PlayerCharacter | null = null;
    if (currentAccount && playerId) {
      const matched = this.state.players.find(
        (p) => p.id === playerId && p.ownerAccountId === currentAccount.id
      );
      if (matched) {
        self = this.resolvePlayer(matched, connectedPlayerIds);
      }
    }

    const myCreationRequest = currentAccount
      ? this.state.creationRequests.find((r) => r.accountId === currentAccount.id) ?? null
      : null;

    let queuePosition: number | null = null;
    if (myCreationRequest && myCreationRequest.status === 'queued') {
      const queuedOnly = this.state.creationRequests.filter((r) => r.status === 'queued');
      const idx = queuedOnly.findIndex((r) => r.id === myCreationRequest.id);
      queuePosition = idx >= 0 ? idx + 1 : null;
    }

    return {
      version: this.state.version,
      updatedAt: this.state.updatedAt,
      activeLocationId: activeLoc.id,
      locationKind: activeLoc.kind,
      locationAffectedByTimeOfDay: Boolean(activeLoc.affectedByTimeOfDay),
      gameClock: this.state.gameClock,
      tvDisplay: this.state.tvDisplay,
      catalogs: {
        ...this.state.catalogs,
        spells: this.state.catalogs.spells
          .filter((sp) => isSpellSourceEnabled(sp, this.state.disabledSpellSources))
          .map(sanitizeSpellForPlayer),
        feats: this.state.catalogs.feats.map(sanitizeFeatForPlayer),
        featureOptions: this.state.catalogs.featureOptions.map(sanitizeFeatureOptionForPlayer),
        classFeatures: this.state.catalogs.classFeatures.map(sanitizeClassFeatureForPlayer),
        subclassFeatures: this.state.catalogs.subclassFeatures.map(sanitizeSubclassFeatureForPlayer),
      },
      accounts: this.state.accounts,
      currentAccount,
      myCharacters,
      myCreationRequest,
      queuePosition,
      scene: this.state.scene,
      map: this.state.map,
      tokens:
        this.state.tvDisplay.phase === 'traveling'
          ? []
          : this.state.tokens.filter((t) => t.visibleOnTv),
      publicPlayers,
      self,
      availablePlayers: myCharacters,
      eventLog: this.state.eventLog
        .filter((e) => e.scope === 'public' || (self && e.targetPlayerId === self.id))
        .slice(0, 30),
    };
  }

  public projectForDm(connectedPlayerIds: Set<string>): FullGameState {
    return {
      ...this.state,
      players: this.state.players.map((p) => this.resolvePlayer(p, connectedPlayerIds)),
    };
  }

  public setMapImage(imageUrl: string, locationId?: string): boolean {
    const targetLoc = this.getLocationById(locationId || this.state.activeLocationId);
    targetLoc.map = {
      ...targetLoc.map,
      imageUrl,
    };
    this.syncActiveLocationView();
    this.bumpVersion();
    this.scheduleSave();
    return true;
  }

  public setLocationAudio(
    locationId: string,
    audioUrl: string | null,
    audioName: string | null
  ): boolean {
    const targetLoc = this.state.locations.find((l) => l.id === locationId);
    if (!targetLoc) return false;
    if (audioUrl !== null && !/^\/uploads\/[a-zA-Z0-9._-]+\.mp3$/.test(audioUrl)) {
      return false;
    }
    targetLoc.ambientAudioUrl = audioUrl;
    targetLoc.ambientAudioName = audioUrl ? (audioName?.trim().slice(0, 80) || 'audio.mp3') : null;
    this.bumpVersion();
    this.scheduleSave();
    return true;
  }

  public setSplashAudio(audioUrl: string | null, audioName: string | null): boolean {
    if (audioUrl !== null && !/^\/uploads\/[a-zA-Z0-9._-]+\.mp3$/.test(audioUrl)) {
      return false;
    }
    this.state.tvDisplay = {
      ...this.state.tvDisplay,
      splashAudioUrl: audioUrl,
      splashAudioName: audioUrl ? (audioName?.trim().slice(0, 80) || 'splash.mp3') : null,
    };
    this.bumpVersion();
    this.scheduleSave();
    return true;
  }

  public getPlayerWithContext(playerId: string) {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return null;
    const classRef = this.state.catalogs.classes.find((c) => c.id === player.classId);
    const speciesRef = this.state.catalogs.species.find((s) => s.id === player.speciesId);
    const backgroundRef = this.state.catalogs.backgrounds.find((b) => b.id === player.backgroundId);
    return { player, classRef, speciesRef, backgroundRef };
  }

  public setPlayerPortrait(playerId: string, portraitUrl: string | null): boolean {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return false;
    player.portraitUrl = portraitUrl;
    this.syncActiveLocationView();
    this.bumpVersion();
    this.scheduleSave();
    return true;
  }

  public getMonsterWithContext(monsterId: string) {
    const monster = this.state.catalogs.monsters.find((m) => m.id === monsterId);
    if (!monster) return null;
    return {
      monster,
      abilities: this.state.catalogs.abilities,
      skills: this.state.catalogs.skills,
    };
  }

  public setMonsterPortrait(monsterId: string, portraitUrl: string | null): boolean {
    const monster = this.state.catalogs.monsters.find((m) => m.id === monsterId);
    if (!monster) return false;
    monster.portraitUrl = portraitUrl;
    for (const loc of this.state.locations) {
      for (const tok of loc.tokens) {
        if (tok.monsterId === monsterId) {
          tok.portraitUrl = portraitUrl;
        }
      }
    }
    this.syncActiveLocationView();
    this.bumpVersion();
    this.scheduleSave();
    return true;
  }

  private bumpVersion() {
    this.state.version += 1;
    this.state.updatedAt = Date.now();
  }

  private appendEvent(entry: Omit<GameEventEntry, 'id' | 'timestamp'>) {
    const item: GameEventEntry = {
      ...entry,
      id: makeId('evt'),
      timestamp: Date.now(),
    };
    this.state.eventLog = [item, ...this.state.eventLog].slice(0, 60);
  }

  private syncPlayersDerivedFields(recomputeInitiative = false) {
    for (const player of this.state.players) {
      player.level = computeLevelFromXp(player.xp, this.state.catalogs.levels);
      const classRef = this.state.catalogs.classes.find((c) => c.id === player.classId);
      if (classRef) {
        player.role = classRef.name;
      }
      const loc = this.getLocationById(player.locationId);
      player.locationId = loc.id;
      player.locationName = loc.name;
      for (const ab of this.state.catalogs.abilities) {
        if (typeof player.abilities[ab.id] !== 'number') {
          player.abilities[ab.id] = 10;
        }
      }
      player.ac = computePlayerAc(player, this.state.catalogs);
      if (recomputeInitiative) {
        player.initiative = computePlayerInitiative(player.abilities, this.state.catalogs);
      }
      this.syncPlayerEncumbrance(player);
    }
    this.syncActiveLocationView();
  }

  private addConditionsIfMissing(player: PlayerCharacter, names: readonly string[]) {
    const existingLower = new Set(player.conditions.map((c) => c.trim().toLowerCase()));
    for (const name of names) {
      const lower = name.trim().toLowerCase();
      if (!existingLower.has(lower)) {
        player.conditions.push(name);
        existingLower.add(lower);
      }
    }
  }

  private removeConditions(player: PlayerCharacter, names: readonly string[]) {
    const dropSet = new Set(names.map((n) => n.trim().toLowerCase()));
    player.conditions = player.conditions.filter((c) => !dropSet.has(c.trim().toLowerCase()));
  }

  private syncPlayerEncumbrance(player: PlayerCharacter) {
    const enc = computeHeroEncumbrance(player, this.state.catalogs);
    this.removeConditions(player, ENCUMBRANCE_CONDITION_NAMES);
    if (enc.conditionName) {
      this.addConditionsIfMissing(player, [enc.conditionName]);
    }
  }

  private enforcePlayerAmmoAndContainerIntegrity(player: PlayerCharacter) {
    const ammoCatalog = this.state.catalogs.gearItems.filter((g) => g.kind === 'ammunition');
    for (const ammoRef of ammoCatalog) {
      const cap = getAmmoCapacityForPlayer(player.inventory, ammoRef, this.state.catalogs);
      if (Number.isFinite(cap.maxCapacity) && cap.currentQty > cap.maxCapacity) {
        let excess = cap.currentQty - cap.maxCapacity;
        for (let i = player.inventory.length - 1; i >= 0 && excess > 0; i -= 1) {
          const inv = player.inventory[i];
          const isAmmo =
            inv.catalogItemId === ammoRef.id ||
            inv.name.trim().toLowerCase() === ammoRef.name.trim().toLowerCase();
          if (!isAmmo) continue;
          if (inv.quantity <= excess) {
            excess -= inv.quantity;
            player.inventory.splice(i, 1);
          } else {
            inv.quantity -= excess;
            excess = 0;
          }
        }
      }
    }

    // Unequip any ranged weapon that requires a container/ammo if container was removed
    for (const inv of player.inventory) {
      if (!inv.equipped || inv.category !== 'weapon') continue;
      const ammoReq = resolveWeaponAmmoRequirement(inv, this.state.catalogs);
      if (ammoReq.required && ammoReq.ammoRef) {
        const cap = getAmmoCapacityForPlayer(player.inventory, ammoReq.ammoRef, this.state.catalogs);
        if (ammoReq.containerRef && cap.containerCount <= 0) {
          inv.equipped = false;
        }
      }
    }
  }

  private applyHeroZeroHp(player: PlayerCharacter) {
    player.hp = 0;
    player.deathSaves = {
      successes: 0,
      failures: 0,
      status: 'dying',
    };
    this.removeConditions(player, ['Стабилизирован']);
    this.addConditionsIfMissing(player, DYING_AUTO_CONDITIONS);
    this.appendEvent({
      scope: 'public',
      title: `${player.name} при смерти (0 HP)`,
      message: `${player.name} теряет сознание и падает. Наложены состояния: Умирающий, Бессознательный, Недееспособный и Опрокинутый.`,
      tone: 'danger',
    });
  }

  private applyHeroReviveFromZeroHp(player: PlayerCharacter) {
    player.deathSaves = undefined;
    this.removeConditions(player, [
      'Умирающий',
      'Стабилизирован',
      'Бессознательный',
      'Недееспособный',
    ]);
  }

  private advanceActiveTurnIfDead(deadTokenId: string) {
    if (this.state.scene.activeTurnTokenId !== deadTokenId) return;
    const alivePool = this.state.tokens
      .filter((t) => t.kind !== 'object' && t.combatStatus !== 'dead' && t.visibleOnTv)
      .sort((a, b) => {
        const aInit = a.playerId
          ? this.state.players.find((p) => p.id === a.playerId)?.initiative ?? a.initiative ?? 0
          : a.initiative ?? 0;
        const bInit = b.playerId
          ? this.state.players.find((p) => p.id === b.playerId)?.initiative ?? b.initiative ?? 0
          : b.initiative ?? 0;
        return bInit - aInit;
      });
    this.state.scene.activeTurnTokenId = alivePool[0]?.id ?? null;
  }

  private startInitiativeRollForActiveLocation(): boolean {
    const activeLoc = this.getLocationById(this.state.activeLocationId);
    if (activeLoc.kind !== 'tactical') return false;
    this.syncActiveLocationView();

    const combatants = this.state.tokens.filter(
      (t) => t.kind !== 'object' && t.combatStatus !== 'dead'
    );
    if (combatants.length === 0) return false;

    const entries: InitiativeEntry[] = combatants.map((tok) => {
      if (tok.kind === 'player' && tok.playerId) {
        const player = this.state.players.find((p) => p.id === tok.playerId);
        if (player) {
          const details = computePlayerInitiativeDetails(player, this.state.catalogs);
          return {
            tokenId: tok.id,
            kind: 'player',
            label: player.name,
            color: player.color,
            portraitUrl: player.portraitUrl ?? null,
            dexMod: details.dexMod,
            initiativeBonus: details.bonus,
            bonusBreakdown: details.breakdown,
            roll: null,
            total: null,
            playerId: player.id,
          };
        }
      }

      const linkedMonster = tok.monsterId
        ? this.state.catalogs.monsters.find((m) => m.id === tok.monsterId)
        : undefined;
      const dexMod = linkedMonster
        ? getAbilityModifier(
            linkedMonster.abilities?.dex ?? 10,
            this.state.catalogs.abilityModifiers
          )
        : 0;
      return {
        tokenId: tok.id,
        kind: tok.kind === 'npc' ? 'npc' : 'enemy',
        label: tok.label,
        color: tok.color,
        portraitUrl: linkedMonster?.portraitUrl ?? tok.portraitUrl ?? null,
        dexMod,
        initiativeBonus: dexMod,
        bonusBreakdown: `ЛОВ (${formatModifier(dexMod)})`,
        roll: null,
        total: null,
      };
    });

    this.state.scene.initiativeSession = {
      active: true,
      locationId: activeLoc.id,
      entries,
    };
    this.state.scene.mode = 'combat';
    this.state.scene.round = 1;
    this.state.scene.activeTurnTokenId = null;
    return true;
  }

  public applyAction(msg: ClientMessage): boolean {
    return this.tryApplyAction(msg).changed;
  }

  public tryApplyAction(msg: ClientMessage): { changed: boolean; error?: string } {
    if (msg.type === 'player:toggleEquip') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const item = player.inventory.find((i) => i.id === msg.itemId);
      if (!item) return { changed: false };

      if (!item.equipped) {
        const check = canPlayerEquipItem(player, item, this.state.catalogs);
        if (!check.allowed) {
          return { changed: false, error: check.reason };
        }
        // Keep at most 1 body armor and 1 shield equipped simultaneously
        if (item.category === 'armor') {
          const nextArmorCat = resolveInventoryArmorCategory(item, this.state.catalogs);
          const isNextShield = nextArmorCat === 'shield';
          for (const other of player.inventory) {
            if (other.id !== item.id && other.equipped && other.category === 'armor') {
              const otherCat = resolveInventoryArmorCategory(other, this.state.catalogs);
              const isOtherShield = otherCat === 'shield';
              if (isOtherShield === isNextShield) {
                other.equipped = false;
              }
            }
          }
        }
      }

      item.equipped = !item.equipped;
      player.ac = computePlayerAc(player, this.state.catalogs);
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:addInventoryItem') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const name = msg.item.name.trim();
      if (!name) return { changed: false };
      const qty = Math.max(1, Math.round(msg.item.quantity || 1));

      // Enforce container capacity for ammunition items
      const gearRef = resolveGearCatalogItem(
        { catalogItemId: msg.item.catalogItemId, name },
        this.state.catalogs
      );
      if (gearRef && gearRef.kind === 'ammunition') {
        const cap = getAmmoCapacityForPlayer(player.inventory, gearRef, this.state.catalogs);
        if (cap.containerRef && cap.containerCount <= 0) {
          return {
            changed: false,
            error: `Нельзя добавить «${gearRef.name}»: сначала добавьте в инвентарь контейнер «${cap.containerRef.name}» (вмещает до ${cap.containerRef.capacity ?? 20} шт.).`,
          };
        }
        if (Number.isFinite(cap.maxCapacity) && cap.currentQty + qty > cap.maxCapacity) {
          const free = Math.max(0, cap.maxCapacity - cap.currentQty);
          return {
            changed: false,
            error: `Превышен лимит контейнера «${cap.containerRef?.name ?? 'Контейнер'}»: сейчас ${cap.currentQty}/${cap.maxCapacity}, нельзя добавить ещё ${qty} (свободно ${free}).`,
          };
        }
      }

      if (msg.item.equipped) {
        const probeItem = {
          ...msg.item,
          id: '__probe__',
          name,
          quantity: qty,
          equipped: false,
        };
        const check = canPlayerEquipItem(player, probeItem, this.state.catalogs);
        if (!check.allowed) {
          return { changed: false, error: check.reason };
        }
      }
    }

    if (msg.type === 'dm:updateInventoryItem') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const item = player.inventory.find((i) => i.id === msg.itemId);
      if (!item) return { changed: false };

      if (msg.patch.equipped === true && !item.equipped) {
        const check = canPlayerEquipItem(player, item, this.state.catalogs);
        if (!check.allowed) {
          return { changed: false, error: check.reason };
        }
        // Keep at most 1 body armor and 1 shield equipped simultaneously
        if (item.category === 'armor') {
          const nextArmorCat = resolveInventoryArmorCategory(item, this.state.catalogs);
          const isNextShield = nextArmorCat === 'shield';
          for (const other of player.inventory) {
            if (other.id !== item.id && other.equipped && other.category === 'armor') {
              const otherCat = resolveInventoryArmorCategory(other, this.state.catalogs);
              const isOtherShield = otherCat === 'shield';
              if (isOtherShield === isNextShield) {
                other.equipped = false;
              }
            }
          }
        }
      }

      if (typeof msg.patch.quantity === 'number') {
        const nextQty = Math.max(1, Math.round(msg.patch.quantity));
        const gearRef = resolveGearCatalogItem(item, this.state.catalogs);
        if (gearRef && gearRef.kind === 'ammunition' && nextQty > item.quantity) {
          const cap = getAmmoCapacityForPlayer(player.inventory, gearRef, this.state.catalogs);
          const otherQty = Math.max(0, cap.currentQty - item.quantity);
          if (cap.containerRef && cap.containerCount <= 0) {
            return {
              changed: false,
              error: `Нельзя увеличить количество «${gearRef.name}»: в инвентаре нет контейнера «${cap.containerRef.name}».`,
            };
          }
          if (Number.isFinite(cap.maxCapacity) && otherQty + nextQty > cap.maxCapacity) {
            return {
              changed: false,
              error: `Превышен лимит контейнера «${cap.containerRef?.name ?? 'Контейнер'}»: максимум ${cap.maxCapacity} шт.`,
            };
          }
        }
      }
    }

    if (msg.type === 'player:spendAmmo') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const ammoRef = this.state.catalogs.gearItems.find((g) => g.id === msg.ammoItemId);
      if (!ammoRef) return { changed: false };
      const delta = typeof msg.delta === 'number' && Number.isFinite(msg.delta) ? Math.trunc(msg.delta) : -1;
      if (delta === 0) return { changed: false };

      const cap = getAmmoCapacityForPlayer(player.inventory, ammoRef, this.state.catalogs);
      if (delta < 0) {
        if (!cap.ammoInvItem || cap.currentQty <= 0) {
          return {
            changed: false,
            error: `Боеприпасы «${ammoRef.name}» закончились.`,
          };
        }
        const nextQty = cap.ammoInvItem.quantity + delta;
        if (nextQty <= 0) {
          player.inventory = player.inventory.filter((i) => i.id !== cap.ammoInvItem!.id);
        } else {
          cap.ammoInvItem.quantity = nextQty;
        }
      } else {
        if (cap.containerRef && cap.containerCount <= 0) {
          return {
            changed: false,
            error: `Нет контейнера «${cap.containerRef.name}» для хранения «${ammoRef.name}».`,
          };
        }
        if (Number.isFinite(cap.maxCapacity) && cap.currentQty + delta > cap.maxCapacity) {
          return {
            changed: false,
            error: `Контейнер «${cap.containerRef?.name ?? 'Контейнер'}» заполнен (${cap.currentQty}/${cap.maxCapacity}).`,
          };
        }
        if (cap.ammoInvItem) {
          cap.ammoInvItem.quantity += delta;
        } else {
          player.inventory.unshift({
            id: makeId('item'),
            name: ammoRef.name,
            quantity: delta,
            category: 'gear',
            description: ammoRef.description,
            equipped: false,
            catalogItemId: ammoRef.id,
            gearKind: ammoRef.kind,
            packQuantity: ammoRef.packQuantity,
            weight: ammoRef.weight,
            price: ammoRef.price,
          });
        }
      }

      this.syncPlayerEncumbrance(player);
      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'player:updateSpellSelections') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const profile = getHeroSpellcastingProfile(player);
      const sc = normalizePlayerSpellcasting(player.spellcasting);
      const unlocked = Boolean(sc.dmUnlockedPreparation);
      const spellMap = new Map(
        this.state.catalogs.spells
          .filter((s) => isSpellSourceEnabled(s, this.state.disabledSpellSources))
          .map((s) => [s.id, s])
      );
      const allowedLists = new Set(profile.allowedListClassIds);
      const maxCircle = Math.max(
        profile.maxSlotCircle,
        profile.mysticArcanumCircles.length > 0 ? Math.max(...profile.mysticArcanumCircles) : 0
      );

      if (profile.requiresSpellbook && !unlocked && (Array.isArray(msg.spellbookIds) || Array.isArray(msg.preparedSpellIds))) {
        if (!hasHeroSpellbookInInventory(player.inventory)) {
          return {
            changed: false,
            error: 'В инвентаре отсутствует Книга заклинаний (3 фнт.). Попросите ДМ выдать её.',
          };
        }
      }

      if (Array.isArray(msg.cantripIds)) {
        const nextCantrips = Array.from(new Set(msg.cantripIds)).filter((id) => {
          const sp = spellMap.get(id);
          if (!sp || sp.level !== 0) return false;
          return unlocked || sp.classIds.some((cid) => allowedLists.has(cid));
        });
        if (!unlocked && nextCantrips.length > profile.cantripsLimit) {
          return {
            changed: false,
            error: `Превышен лимит заговоров (${nextCantrips.length}/${profile.cantripsLimit}).`,
          };
        }
        sc.cantripIds = nextCantrips;
      }

      if (Array.isArray(msg.spellbookIds)) {
        const nextBook = Array.from(new Set(msg.spellbookIds)).filter((id) => {
          const sp = spellMap.get(id);
          if (!sp || sp.level < 1 || sp.level > 9) return false;
          if (unlocked) return true;
          return sp.level <= Math.max(1, maxCircle) && sp.classIds.some((cid) => allowedLists.has(cid));
        });
        const prevBookCount = sc.spellbookIds.filter((id) => spellMap.has(id)).length;
        if (
          !unlocked &&
          profile.minSpellbookExpected > 0 &&
          nextBook.length > profile.minSpellbookExpected &&
          nextBook.length > prevBookCount
        ) {
          return {
            changed: false,
            error: `Превышен лимит книги заклинаний для ${player.level}-го уровня (${nextBook.length}/${profile.minSpellbookExpected}). Свитки сверх лимита добавляет ДМ.`,
          };
        }
        sc.spellbookIds = nextBook;
        sc.preparedSpellIds = sc.preparedSpellIds.filter((id) => nextBook.includes(id));
      }

      if (Array.isArray(msg.preparedSpellIds)) {
        const alwaysSet = new Set(
          resolveAlwaysPreparedSpells(player, this.state.catalogs).map((e) => e.spellId)
        );
        const bookSet = new Set(sc.spellbookIds);
        const nextPrepared = Array.from(new Set(msg.preparedSpellIds)).filter((id) => {
          if (alwaysSet.has(id)) return false;
          const sp = spellMap.get(id);
          if (!sp || sp.level < 1 || sp.level > 9) return false;
          if (unlocked) return true;
          if (sp.level > maxCircle) return false;
          if (profile.requiresSpellbook) return bookSet.has(id);
          return sp.classIds.some((cid) => allowedLists.has(cid));
        });

        if (!unlocked && nextPrepared.length > profile.preparedLimit) {
          return {
            changed: false,
            error: `Превышен лимит подготовленных заклинаний (${nextPrepared.length}/${profile.preparedLimit}).`,
          };
        }

        if (!unlocked) {
          const prevSet = new Set(sc.preparedSpellIds);
          const removedCount = sc.preparedSpellIds.filter((id) => !nextPrepared.includes(id)).length;
          if (removedCount > 0) {
            const swapMode = sc.preparationSwapMode ?? 'full';
            if (swapMode === 'none') {
              return {
                changed: false,
                error: `Замена подготовленных заклинаний сейчас недоступна (${profile.swapRuleDescription}).`,
              };
            }
            if (swapMode === 'one') {
              const remaining = typeof sc.preparationSwapsRemaining === 'number' ? sc.preparationSwapsRemaining : 1;
              if (removedCount > remaining) {
                return {
                  changed: false,
                  error: `Можно заменить не более ${remaining} заклинания до следующего отдыха/уровня.`,
                };
              }
              sc.preparationSwapsRemaining = Math.max(0, remaining - removedCount);
              if (sc.preparationSwapsRemaining === 0) {
                sc.preparationSwapMode = 'none';
              }
            }
          } else if (sc.preparedSpellIds.length === 0 && prevSet.size === 0) {
            // Initial selection always allowed
          }
        }
        sc.preparedSpellIds = nextPrepared;
      }

      player.spellcasting = sc;
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:updatePlayerSpellcasting') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const cur = normalizePlayerSpellcasting(player.spellcasting);
      player.spellcasting = normalizePlayerSpellcasting({
        ...cur,
        ...msg.patch,
      });
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:grantMissingSpellComponents') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      const spell = this.state.catalogs.spells.find((s) => s.id === msg.spellId);
      if (!player || !spell) return { changed: false };
      const checks = checkSpellMaterialComponents(spell, player.inventory);
      const missing = checks.filter((c) => !c.satisfied);
      if (missing.length === 0) return { changed: false };

      for (const entry of missing) {
        const comp = entry.component;
        player.inventory.unshift({
          id: makeId('item'),
          name: comp.name,
          quantity: 1,
          category: 'gear',
          gearKind: 'material_component',
          description: `Материальный компонент для заклинания «${spell.name}».`,
          equipped: false,
          weight: '0 фнт.',
          price: typeof comp.costGp === 'number' && comp.costGp > 0 ? `${comp.costGp} зм` : '',
          costGp: comp.costGp ?? null,
          consumedOnCast: Boolean(comp.consumed),
        });
      }
      this.syncPlayerEncumbrance(player);
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:setDisabledSpellSources') {
      const normalized = Array.isArray(msg.disabledSources)
        ? Array.from(
            new Set(
              msg.disabledSources
                .filter((s): s is string => typeof s === 'string')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          )
        : [];
      this.state.disabledSpellSources = normalized;
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:castSpell') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      const spell = this.state.catalogs.spells.find((s) => s.id === msg.spellId);
      if (!player || !spell) return { changed: false };
      if (!msg.force && !isSpellSourceEnabled(spell, this.state.disabledSpellSources)) {
        return {
          changed: false,
          error: `Заклинание «${spell.name}» недоступно: источник «${spell.sourceName || 'Без источника'}» отключён.`,
        };
      }

      const profile = getHeroSpellcastingProfile(player);
      const sc = normalizePlayerSpellcasting(player.spellcasting);
      const handsUsage = computeEquippedHandsUsage(player.inventory, this.state.catalogs);
      const freeHands = Math.max(0, 2 - handsUsage.usedHands);
      const unprofArmor = findUnproficientEquippedArmor(player, this.state.catalogs);
      const isInCombat =
        this.state.scene.mode === 'combat' || Boolean(this.state.scene.activeTurnTokenId);

      const evalResult = evaluateSpellCast(player, spell, this.state.catalogs, {
        freeHands,
        wearingUnproficientArmor: Boolean(unprofArmor),
        unproficientArmorName: unprofArmor?.name ?? null,
        isInCombat,
      });

      const asRitual = Boolean(msg.asRitual);
      const force = Boolean(msg.force);

      if (!force) {
        if (asRitual) {
          if (!evalResult.canCastAsRitual) {
            return {
              changed: false,
              error: evalResult.blockers[0] || `Невозможно сотворить «${spell.name}» как ритуал.`,
            };
          }
        } else if (!evalResult.canCastWithSlotOrFree) {
          return {
            changed: false,
            error: evalResult.blockers[0] || `Невозможно сотворить «${spell.name}».`,
          };
        }
      }

      let castSlotLevel = spell.level;
      let spentSlot = false;
      let castModeLabel = spell.level === 0 ? 'заговор' : `${spell.level}-й круг`;

      if (spell.level > 0 && !asRitual) {
        if (msg.usePactSlot && profile.isPactMagic && profile.pactSlotLevel >= spell.level) {
          const spentPact = sc.spentPactSlots ?? 0;
          if (!force && spentPact >= profile.pactSlotsMax) {
            return { changed: false, error: 'Нет доступных ячеек Магии договора.' };
          }
          sc.spentPactSlots = Math.min(profile.pactSlotsMax, spentPact + 1);
          castSlotLevel = profile.pactSlotLevel;
          spentSlot = true;
          castModeLabel = `ячейка договора (${castSlotLevel}-й ур.)`;
        } else if (
          profile.mysticArcanumCircles.includes(spell.level) &&
          (!msg.slotLevel || msg.slotLevel === spell.level) &&
          !(profile.maxSlotsByLevel[spell.level] > 0)
        ) {
          const spentArc = new Set(sc.spentArcanumLevels ?? []);
          if (!force && spentArc.has(spell.level)) {
            return { changed: false, error: `Таинственный арканум ${spell.level}-го круга уже потрачен.` };
          }
          spentArc.add(spell.level);
          sc.spentArcanumLevels = Array.from(spentArc).sort((a, b) => a - b);
          castSlotLevel = spell.level;
          castModeLabel = `Таинственный арканум (${spell.level}-й круг)`;
        } else {
          const reqLevel =
            typeof msg.slotLevel === 'number' && Number.isFinite(msg.slotLevel)
              ? clamp(Math.round(msg.slotLevel), spell.level, 9)
              : evalResult.availableSlotLevels[0] ?? spell.level;
          const maxForCircle = profile.maxSlotsByLevel[reqLevel] ?? 0;
          const spentForCircle = sc.spentSlotsByLevel[reqLevel] ?? 0;
          if (!force && spentForCircle >= maxForCircle) {
            return { changed: false, error: `Нет свободных ячеек ${reqLevel}-го круга.` };
          }
          if (maxForCircle > 0) {
            sc.spentSlotsByLevel = {
              ...sc.spentSlotsByLevel,
              [reqLevel]: Math.min(maxForCircle, spentForCircle + 1),
            };
          }
          castSlotLevel = reqLevel;
          spentSlot = true;
          castModeLabel =
            reqLevel > spell.level
              ? `ячейка ${reqLevel}-го круга (усиление с ${spell.level}-го)`
              : `ячейка ${reqLevel}-го круга`;
        }
      } else if (asRitual) {
        castModeLabel = 'ритуал (+10 мин)';
      }

      // Consume any matched consumable M components
      for (const mc of evalResult.materialChecks) {
        if (mc.component.consumed && mc.satisfied && mc.matchedItemId) {
          const item = player.inventory.find((i) => i.id === mc.matchedItemId);
          if (item) {
            if (item.quantity <= 1) {
              player.inventory = player.inventory.filter((i) => i.id !== item.id);
            } else {
              item.quantity -= 1;
            }
          }
        }
      }

      // Update concentration
      if (spell.concentration) {
        sc.activeConcentration = {
          spellId: spell.id,
          spellName: spell.name,
          slotLevel: castSlotLevel,
          startedAt: Date.now(),
          durationText: spell.durationText,
        };
        sc.pendingConcentrationCheck = null;
      }

      if (spentSlot && isInCombat) {
        sc.slotSpellCastThisTurn = true;
      }

      if (asRitual && msg.advanceClockForRitual) {
        this.advanceGameClockMinutes(10);
      }

      player.spellcasting = sc;
      this.syncPlayerEncumbrance(player);

      // Public log WITHOUT enemy saving throw details!
      this.appendEvent({
        scope: 'public',
        title: `${player.name}: «${spell.name}»`,
        message: `${player.name} сотворяет «${spell.name}» (${castModeLabel}${spell.concentration ? ', концентрация' : ''}${force ? ', принудительно ДМ' : ''}).`,
        tone: 'neutral',
      });

      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:resolveConcentration') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const sc = normalizePlayerSpellcasting(player.spellcasting);
      if (!sc.activeConcentration && !sc.pendingConcentrationCheck) return { changed: false };
      const spellName = sc.activeConcentration?.spellName || sc.pendingConcentrationCheck?.spellName || 'заклинание';
      if (msg.outcome === 'drop') {
        sc.activeConcentration = null;
        sc.pendingConcentrationCheck = null;
        this.appendEvent({
          scope: 'public',
          title: `Концентрация потеряна: ${player.name}`,
          message: `${player.name} теряет концентрацию на «${spellName}».`,
          tone: 'danger',
        });
      } else {
        sc.pendingConcentrationCheck = null;
      }
      player.spellcasting = sc;
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:setSpellSlotSpent') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const profile = getHeroSpellcastingProfile(player);
      const sc = normalizePlayerSpellcasting(player.spellcasting);
      if (msg.isPact) {
        sc.spentPactSlots = clamp(Math.round(Number(msg.spent) || 0), 0, Math.max(0, profile.pactSlotsMax));
      } else {
        const lvl = clamp(Math.round(Number(msg.level) || 1), 1, 9);
        const max = profile.maxSlotsByLevel[lvl] ?? 0;
        sc.spentSlotsByLevel = {
          ...sc.spentSlotsByLevel,
          [lvl]: clamp(Math.round(Number(msg.spent) || 0), 0, max),
        };
      }
      player.spellcasting = sc;
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:applyArcaneRecovery') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false };
      const profile = getHeroSpellcastingProfile(player);
      if (!profile.hasArcaneRecovery) {
        return { changed: false, error: 'Магическое восстановление доступно только Волшебнику.' };
      }
      const sc = normalizePlayerSpellcasting(player.spellcasting);
      if (sc.arcaneRecoveryUsed) {
        return { changed: false, error: 'Магическое восстановление уже использовано после Долгого отдыха.' };
      }
      let totalLevels = 0;
      const nextSpent = { ...sc.spentSlotsByLevel };
      for (const [k, rawCount] of Object.entries(msg.recoverByLevel || {})) {
        const lvl = Number(k);
        const count = Math.max(0, Math.floor(Number(rawCount) || 0));
        if (count === 0) continue;
        if (!Number.isInteger(lvl) || lvl < 1 || lvl > 5) {
          return { changed: false, error: 'Восстанавливать можно только ячейки 1–5 кругов.' };
        }
        const curSpent = nextSpent[lvl] ?? 0;
        if (count > curSpent) {
          return { changed: false, error: `У героя нет ${count} потраченных ячеек ${lvl}-го круга.` };
        }
        totalLevels += lvl * count;
        nextSpent[lvl] = curSpent - count;
      }
      if (totalLevels <= 0) {
        return { changed: false, error: 'Выберите хотя бы одну ячейку для восстановления.' };
      }
      if (totalLevels > profile.arcaneRecoveryBudget) {
        return {
          changed: false,
          error: `Сумма уровней ячеек (${totalLevels}) превышает лимит (${profile.arcaneRecoveryBudget}).`,
        };
      }
      sc.spentSlotsByLevel = nextSpent;
      sc.arcaneRecoveryUsed = true;
      player.spellcasting = sc;
      this.appendEvent({
        scope: 'public',
        title: `Магическое восстановление: ${player.name}`,
        message: `${player.name} восстанавливает ячейки заклинаний (суммарно ${totalLevels} ур.).`,
        tone: 'neutral',
      });
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:triggerRest') {
      const targets =
        !msg.playerId || msg.playerId === 'all'
          ? this.state.players
          : this.state.players.filter((p) => p.id === msg.playerId);
      if (targets.length === 0) return { changed: false };

      for (const player of targets) {
        const profile = getHeroSpellcastingProfile(player);
        const sc = normalizePlayerSpellcasting(player.spellcasting);
        if (msg.restType === 'short') {
          if (profile.isPactMagic) {
            sc.spentPactSlots = 0;
          }
          sc.slotSpellCastThisTurn = false;
        } else {
          sc.spentSlotsByLevel = {};
          sc.spentPactSlots = 0;
          sc.spentArcanumLevels = [];
          sc.arcaneRecoveryUsed = false;
          sc.pendingConcentrationCheck = null;
          sc.slotSpellCastThisTurn = false;
          sc.preparationSwapMode = profile.longRestSwapRule;
          sc.preparationSwapsRemaining = profile.longRestSwapRule === 'one' ? 1 : null;
          if (player.deathSaves?.status !== 'dead') {
            player.hp = player.maxHp;
            if (player.deathSaves && player.deathSaves.status !== 'none') {
              this.applyHeroReviveFromZeroHp(player);
            }
          }
        }
        player.spellcasting = sc;
        player.featureState = applyRestToFeatureState(player, msg.restType);
        if (msg.restType === 'long') {
          player.conditions = (player.conditions ?? []).filter(
            (c) => c.trim().toLowerCase() !== 'ярость'
          );
        }
        player.ac = computePlayerAc(player, this.state.catalogs);
      }

      if (msg.advanceClock) {
        this.advanceGameClockMinutes(msg.restType === 'short' ? 60 : 480);
      }

      const who =
        !msg.playerId || msg.playerId === 'all'
          ? 'Вся группа'
          : targets[0].name;
      this.appendEvent({
        scope: 'public',
        title: msg.restType === 'short' ? 'Короткий отдых' : 'Долгий отдых',
        message:
          msg.restType === 'short'
            ? `${who}: завершён Короткий отдых${msg.advanceClock ? ' (+1 час)' : ''}.`
            : `${who}: завершён Долгий отдых${msg.advanceClock ? ' (+8 часов)' : ''}. Восстановлены хиты и ячейки заклинаний.`,
        tone: 'reward',
      });

      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'player:updateFeatureChoices') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false, error: 'Персонаж не найден.' };
      const fs = normalizePlayerFeatureState(player.featureState);
      const reqs = getHeroFeatureChoiceRequirements(player);
      const unlocked = Boolean(fs.dmUnlockedChoices);

      const validateSwap = (
        groupKey: string,
        prevIds: string[],
        nextIds: string[],
        maxCount: number
      ): { ok: true; nextAllowance?: 'none' | 'one' | 'full' } | { ok: false; error: string } => {
        if (nextIds.length > maxCount) {
          return { ok: false, error: `Превышен лимит выбора (${maxCount}).` };
        }
        const nextSet = new Set(nextIds);
        const removedCount = prevIds.filter((id) => !nextSet.has(id)).length;
        if (removedCount === 0 || unlocked) {
          return { ok: true };
        }
        const allowance = fs.swapAllowance?.[groupKey] ?? 'none';
        if (allowance === 'full') return { ok: true };
        if (allowance === 'one' && removedCount <= 1) {
          return { ok: true, nextAllowance: 'none' };
        }
        return {
          ok: false,
          error: 'Замена уже выбранных опций доступна после отдыха/повышения уровня или с разрешения ДМ.',
        };
      };

      if (Array.isArray(msg.fightingStyleIds)) {
        const spec = reqs.find((r) => r.groupKey === 'fighting_style');
        const limit = spec?.limit ?? 0;
        const validStyleIds = new Set(
          this.state.catalogs.feats.filter((f) => f.category === 'fighting_style').map((f) => f.id)
        );
        const deduped = Array.from(new Set(msg.fightingStyleIds.filter((id) => validStyleIds.has(id))));
        const check = validateSwap('fighting_style', fs.fightingStyleIds, deduped, limit);
        if (!check.ok) return { changed: false, error: check.error };
        fs.fightingStyleIds = deduped;
        if (check.nextAllowance) {
          fs.swapAllowance = { ...(fs.swapAllowance ?? {}), fighting_style: check.nextAllowance };
        }
      }

      if (Array.isArray(msg.weaponMasteryIds)) {
        const spec = reqs.find((r) => r.groupKey === 'weapon_mastery');
        const limit = spec?.limit ?? 0;
        const validWeaponIds = new Set(this.state.catalogs.weapons.map((w) => w.id));
        const deduped = Array.from(new Set(msg.weaponMasteryIds.filter((id) => validWeaponIds.has(id))));
        const check = validateSwap('weapon_mastery', fs.weaponMasteryIds, deduped, limit);
        if (!check.ok) return { changed: false, error: check.error };
        fs.weaponMasteryIds = deduped;
        if (check.nextAllowance) {
          fs.swapAllowance = { ...(fs.swapAllowance ?? {}), weapon_mastery: check.nextAllowance };
        }
      }

      if (typeof msg.groupKey === 'string' && Array.isArray(msg.optionIds)) {
        const spec = reqs.find((r) => r.groupKey === msg.groupKey);
        if (!spec) return { changed: false, error: 'Неизвестная группа выбора умений.' };
        const optsById = new Map(this.state.catalogs.featureOptions.map((o) => [o.id, o]));
        const deduped: string[] = [];
        for (const id of Array.from(new Set(msg.optionIds))) {
          const opt = optsById.get(id);
          if (!opt) continue;
          if (!unlocked && typeof opt.minLevel === 'number' && opt.minLevel > player.level) {
            return {
              changed: false,
              error: `Опция «${opt.name}» требует минимум ${opt.minLevel}-й уровень.`,
            };
          }
          deduped.push(id);
        }
        const prev = fs.selectedOptionsByGroup[msg.groupKey] ?? [];
        const check = validateSwap(msg.groupKey, prev, deduped, spec.limit);
        if (!check.ok) return { changed: false, error: check.error };
        fs.selectedOptionsByGroup[msg.groupKey] = deduped;
        if (check.nextAllowance) {
          fs.swapAllowance = { ...(fs.swapAllowance ?? {}), [msg.groupKey]: check.nextAllowance };
        }
        if (msg.groupKey === 'artificer_plans') {
          const allowed = new Set(deduped);
          fs.activeReplicaIds = (fs.activeReplicaIds ?? []).filter((id) => allowed.has(id));
        }
      }

      if (Array.isArray(msg.activeReplicaIds)) {
        const spec = reqs.find((r) => r.groupKey === 'artificer_plans');
        const activeLimit = spec?.activeSubLimit ?? 0;
        const known = new Set(fs.selectedOptionsByGroup['artificer_plans'] ?? []);
        const deduped = Array.from(new Set(msg.activeReplicaIds.filter((id) => known.has(id))));
        if (deduped.length > activeLimit) {
          return { changed: false, error: `Превышен лимит активных реплик (${activeLimit}).` };
        }
        fs.activeReplicaIds = deduped;
      }

      player.featureState = fs;
      player.ac = computePlayerAc(player, this.state.catalogs);
      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:updatePlayerFeatureState') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false, error: 'Персонаж не найден.' };
      const prev = normalizePlayerFeatureState(player.featureState);
      const next = normalizePlayerFeatureState({
        ...prev,
        ...msg.patch,
        selectedOptionsByGroup: msg.patch.selectedOptionsByGroup
          ? { ...prev.selectedOptionsByGroup, ...msg.patch.selectedOptionsByGroup }
          : prev.selectedOptionsByGroup,
        spentResources: msg.patch.spentResources
          ? { ...prev.spentResources, ...msg.patch.spentResources }
          : prev.spentResources,
        activeToggles: msg.patch.activeToggles
          ? { ...prev.activeToggles, ...msg.patch.activeToggles }
          : prev.activeToggles,
        swapAllowance: msg.patch.swapAllowance
          ? { ...prev.swapAllowance, ...msg.patch.swapAllowance }
          : prev.swapAllowance,
      });
      player.featureState = next;
      player.ac = computePlayerAc(player, this.state.catalogs);
      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:useFeature') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false, error: 'Персонаж не найден.' };
      const fs = normalizePlayerFeatureState(player.featureState);
      const cost = Math.max(1, Math.floor(Number(msg.cost) || 1));

      let spentSummary = '';
      if (msg.resourceKey) {
        const tracked = getHeroTrackedResources(player);
        const res = tracked.find((r) => r.key === msg.resourceKey);
        if (res) {
          const prevSpent = Math.max(0, Math.floor(Number(fs.spentResources[res.key]) || 0));
          const remaining = Math.max(0, res.max - prevSpent);
          if (!msg.force && remaining < cost) {
            return {
              changed: false,
              error: `Недостаточно ресурса «${res.name}» (${remaining}/${res.max}).`,
            };
          }
          const nextSpent = clamp(prevSpent + cost, 0, res.max);
          fs.spentResources[res.key] = nextSpent;
          spentSummary = ` (${res.name}: ${res.max - nextSpent}/${res.max})`;
        }
      }

      if (msg.toggleKey) {
        fs.activeToggles[msg.toggleKey] = true;
        if (msg.toggleKey === 'rage') {
          const hasRageCond = (player.conditions ?? []).some(
            (c) => c.trim().toLowerCase() === 'ярость'
          );
          if (!hasRageCond) {
            player.conditions = [...(player.conditions ?? []), 'Ярость'];
          }
          if (player.spellcasting?.activeConcentration) {
            player.spellcasting = {
              ...normalizePlayerSpellcasting(player.spellcasting),
              activeConcentration: null,
              pendingConcentrationCheck: null,
            };
          }
        }
      }

      player.featureState = fs;
      player.ac = computePlayerAc(player, this.state.catalogs);

      const featLabel =
        (msg.featureName || '').trim() ||
        this.state.catalogs.classFeatures.find((f) => f.id === msg.featureId)?.name ||
        this.state.catalogs.subclassFeatures.find((f) => f.id === msg.featureId)?.name ||
        this.state.catalogs.featureOptions.find((o) => o.id === msg.featureId)?.name ||
        'Умение';
      const notePart = msg.note?.trim() ? ` — ${msg.note.trim()}` : '';

      this.appendEvent({
        scope: 'public',
        title: `${player.name}: ${featLabel}`,
        message: `${player.name} применяет умение «${featLabel}»${spentSummary}${notePart}.`,
        tone: 'neutral',
      });

      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:setFeatureResourceSpent') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false, error: 'Персонаж не найден.' };
      const fs = normalizePlayerFeatureState(player.featureState);
      const res = getHeroTrackedResources(player).find((r) => r.key === msg.resourceKey);
      const maxVal = res ? res.max : 999;
      fs.spentResources[msg.resourceKey] = clamp(Math.floor(Number(msg.spent) || 0), 0, maxVal);
      player.featureState = fs;
      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    if (msg.type === 'dm:toggleFeatureState') {
      const player = this.state.players.find((p) => p.id === msg.playerId);
      if (!player) return { changed: false, error: 'Персонаж не найден.' };
      const fs = normalizePlayerFeatureState(player.featureState);
      const active = Boolean(msg.active);
      fs.activeToggles[msg.toggleKey] = active;
      if (msg.toggleKey === 'rage') {
        if (active) {
          if (!(player.conditions ?? []).some((c) => c.trim().toLowerCase() === 'ярость')) {
            player.conditions = [...(player.conditions ?? []), 'Ярость'];
          }
          if (player.spellcasting?.activeConcentration) {
            player.spellcasting = {
              ...normalizePlayerSpellcasting(player.spellcasting),
              activeConcentration: null,
              pendingConcentrationCheck: null,
            };
          }
        } else {
          player.conditions = (player.conditions ?? []).filter(
            (c) => c.trim().toLowerCase() !== 'ярость'
          );
        }
      }
      player.featureState = fs;
      player.ac = computePlayerAc(player, this.state.catalogs);
      this.syncActiveLocationView();
      this.bumpVersion();
      this.scheduleSave();
      return { changed: true };
    }

    const changed = this.applyActionInternal(msg);
    return { changed };
  }

  private ensureWizardSpellbook(player: PlayerCharacter): void {
    if (player.classId !== 'wizard') return;
    if (hasHeroSpellbookInInventory(player.inventory)) return;
    const bookRef =
      this.state.catalogs.gearItems.find((g) => g.id === SPELLBOOK_GEAR_ID) ??
      DEFAULT_SPELLCASTING_GEAR_ITEMS.find((g) => g.id === SPELLBOOK_GEAR_ID);
    player.inventory.push({
      id: makeId('item'),
      name: bookRef?.name || 'Книга заклинаний',
      quantity: 1,
      category: 'gear',
      gearKind: 'spellbook',
      catalogItemId: bookRef?.id || SPELLBOOK_GEAR_ID,
      description:
        bookRef?.description ||
        'Кожаный том на 100 чистых страниц весом 3 фунта. Необходим волшебнику для подготовки заклинаний и сотворения ритуалов из книги.',
      equipped: false,
      weight: bookRef?.weight || '3 фнт.',
      price: bookRef?.price || '50 зм',
    });
    this.syncPlayerEncumbrance(player);
  }

  private advanceGameClockMinutes(deltaMinutes: number): void {
    const now = Date.now();
    const currentTotal = computeCurrentGameMinutes(this.state.gameClock, now);
    const nextTotal = Math.max(0, currentTotal + deltaMinutes);
    this.state.gameClock = {
      ...this.state.gameClock,
      anchorGameMinutes: nextTotal,
      anchorRealMs: now,
    };
  }

  private shouldDropConcentrationFromConditions(conditions: string[]): boolean {
    return conditions.some((c) => {
      const low = c.trim().toLowerCase();
      return (
        low.includes('недееспособ') ||
        low.includes('бессознат') ||
        low.includes('парализ') ||
        low.includes('окаменев') ||
        low.includes('ошеломл') ||
        low.includes('умирающ') ||
        low.includes('мёртв') ||
        low.includes('мертв') ||
        low.includes('ярост')
      );
    });
  }

  private applyActionInternal(msg: ClientMessage): boolean {
    switch (msg.type) {
      case 'join':
      case 'account:register':
        return false;

      case 'dm:startGame': {
        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          phase: 'live',
          fromLocationName: undefined,
          toLocationId: undefined,
          toLocationName: undefined,
          toLocationKind: undefined,
          travelMessage: undefined,
          startedAt: Date.now(),
        };
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        if (activeLoc.kind === 'tactical') {
          this.startInitiativeRollForActiveLocation();
        }
        this.appendEvent({
          scope: 'public',
          title: 'Сессия началась',
          message: `Партия на локации «${activeLoc.name}».`,
          tone: 'neutral',
        });
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:showTitleSplash': {
        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          phase: 'title_splash',
          startedAt: Date.now(),
        };
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateCampaignTitle': {
        const cleanTitle = msg.campaignTitle.trim();
        if (!cleanTitle) return false;
        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          campaignTitle: cleanTitle,
          campaignSubtitle:
            typeof msg.campaignSubtitle === 'string'
              ? msg.campaignSubtitle.trim()
              : this.state.tvDisplay.campaignSubtitle,
        };
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:setAudioMuted': {
        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          audioMuted: Boolean(msg.muted),
        };
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:clearLocationAudio': {
        return this.setLocationAudio(msg.locationId, null, null);
      }

      case 'dm:clearSplashAudio': {
        return this.setSplashAudio(null, null);
      }

      case 'dm:beginLocationTransition': {
        const targetLoc = this.state.locations.find((l) => l.id === msg.targetLocationId);
        if (!targetLoc) return false;
        const prevLoc = this.getLocationById(this.state.activeLocationId);

        // Move heroes who were in prevLoc (preserves heroes deliberately stationed in other buildings!)
        if (msg.moveParty !== false && prevLoc.id !== targetLoc.id) {
          const playersToMove = this.state.players.filter((p) => p.locationId === prevLoc.id);
          playersToMove.forEach((p, idx) => {
            const spawn = getDefaultSpawnPosition(targetLoc, idx);
            p.locationId = targetLoc.id;
            p.locationName = targetLoc.name;
            p.posX = spawn.x;
            p.posY = spawn.y;
          });
        }

        this.state.activeLocationId = targetLoc.id;
        this.state.scene.locationName = targetLoc.name;
        this.state.scene.mode = targetLoc.kind === 'tactical' ? 'combat' : 'exploration';
        this.state.scene.activeTurnTokenId = null;

        const defaultMsg =
          targetLoc.kind === 'tactical'
            ? `Отряд приближается к полю боя: ${targetLoc.name}...`
            : `Партия направляется в локацию: ${targetLoc.name}...`;

        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          phase: 'traveling',
          fromLocationName: prevLoc.name,
          toLocationId: targetLoc.id,
          toLocationName: targetLoc.name,
          toLocationKind: targetLoc.kind,
          travelMessage: msg.travelMessage?.trim() || defaultMsg,
          startedAt: Date.now(),
        };

        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:confirmLocationReady': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        this.state.tvDisplay = {
          ...this.state.tvDisplay,
          phase: 'live',
          fromLocationName: undefined,
          toLocationId: undefined,
          toLocationName: undefined,
          toLocationKind: undefined,
          travelMessage: undefined,
          startedAt: Date.now(),
        };
        if (activeLoc.kind === 'tactical') {
          this.startInitiativeRollForActiveLocation();
        } else {
          this.state.scene.initiativeSession = null;
        }
        this.appendEvent({
          scope: 'public',
          title: `Прибытие: ${activeLoc.name}`,
          message:
            activeLoc.kind === 'tactical'
              ? 'Тактическая карта открыта. Бросайте инициативу (1к20 + мод. Ловкости)!'
              : activeLoc.description || `Партия вошла в локацию «${activeLoc.name}».`,
          tone: activeLoc.kind === 'tactical' ? 'danger' : 'neutral',
        });
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:upsertLocation': {
        const incoming = msg.location;
        const cleanName = incoming.name.trim();
        if (!cleanName) return false;

        if (incoming.id) {
          const existing = this.state.locations.find((l) => l.id === incoming.id);
          if (!existing) return false;
          existing.name = cleanName;
          existing.kind = incoming.kind === 'tactical' ? 'tactical' : 'city';
          if (typeof incoming.description === 'string') {
            existing.description = incoming.description.trim();
          }
          if ('parentLocationId' in incoming) {
            existing.parentLocationId =
              incoming.parentLocationId && incoming.parentLocationId !== existing.id
                ? incoming.parentLocationId
                : null;
          }
          if (typeof incoming.affectedByTimeOfDay === 'boolean') {
            existing.affectedByTimeOfDay = incoming.affectedByTimeOfDay;
          }
          if (typeof incoming.graphX === 'number') existing.graphX = Math.round(incoming.graphX);
          if (typeof incoming.graphY === 'number') existing.graphY = Math.round(incoming.graphY);
          if (incoming.map) {
            const cols =
              typeof incoming.map.cols === 'number'
                ? clamp(Math.round(incoming.map.cols), 6, 32)
                : existing.map.cols;
            const rows =
              typeof incoming.map.rows === 'number'
                ? clamp(Math.round(incoming.map.rows), 4, 24)
                : existing.map.rows;
            existing.map = {
              ...existing.map,
              ...incoming.map,
              cols,
              rows,
              lighting: normalizeMapLighting(incoming.map.lighting ?? existing.map.lighting, 'bright'),
            };
          }
          // Update player cached locationName
          for (const p of this.state.players) {
            if (p.locationId === existing.id) {
              p.locationName = existing.name;
            }
          }
        } else {
          const newId = makeId('loc');
          const parentLoc = incoming.parentLocationId
            ? this.state.locations.find((l) => l.id === incoming.parentLocationId)
            : null;
          const idx = this.state.locations.length;
          const newLoc: GameLocation = {
            id: newId,
            name: cleanName,
            kind: incoming.kind === 'tactical' ? 'tactical' : 'city',
            description: (incoming.description || '').trim(),
            parentLocationId: parentLoc ? parentLoc.id : null,
            affectedByTimeOfDay: Boolean(incoming.affectedByTimeOfDay),
            graphX:
              typeof incoming.graphX === 'number'
                ? Math.round(incoming.graphX)
                : parentLoc
                  ? parentLoc.graphX + 240
                  : 220 + (idx % 4) * 240,
            graphY:
              typeof incoming.graphY === 'number'
                ? Math.round(incoming.graphY)
                : parentLoc
                  ? parentLoc.graphY + ((idx % 3) - 1) * 140
                  : 160 + Math.floor(idx / 4) * 180,
            map: {
              imageUrl: incoming.map?.imageUrl ?? null,
              cols: clamp(Math.round(incoming.map?.cols || 16), 6, 32),
              rows: clamp(Math.round(incoming.map?.rows || 9), 4, 24),
              showGrid:
                typeof incoming.map?.showGrid === 'boolean'
                  ? incoming.map.showGrid
                  : incoming.kind === 'tactical',
              gridOpacity:
                typeof incoming.map?.gridOpacity === 'number' ? incoming.map.gridOpacity : 0.25,
              lighting: normalizeMapLighting(incoming.map?.lighting, 'bright'),
            },
            hotspots: parentLoc
              ? [
                  {
                    id: makeId('hs'),
                    label: `Назад: ${parentLoc.name}`,
                    category: 'portal',
                    x: 12,
                    y: 86,
                    targetLocationId: parentLoc.id,
                    description: `Вернуться в «${parentLoc.name}».`,
                    visibleOnTv: true,
                  },
                ]
              : [],
            tokens: [],
          };
          this.state.locations.push(newLoc);
        }

        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deleteLocation': {
        if (this.state.locations.length <= 1) return false;
        const exists = this.state.locations.some((l) => l.id === msg.locationId);
        if (!exists) return false;

        this.state.locations = this.state.locations.filter((l) => l.id !== msg.locationId);
        const fallbackLoc = this.state.locations[0];

        // Clean up links pointing to deleted location
        for (const loc of this.state.locations) {
          if (loc.parentLocationId === msg.locationId) {
            loc.parentLocationId = null;
          }
          for (const hs of loc.hotspots) {
            if (hs.targetLocationId === msg.locationId) {
              hs.targetLocationId = null;
            }
          }
        }

        // Relocate any players stationed in deleted location
        this.state.players.forEach((p, idx) => {
          if (p.locationId === msg.locationId) {
            const spawn = getDefaultSpawnPosition(fallbackLoc, idx);
            p.locationId = fallbackLoc.id;
            p.locationName = fallbackLoc.name;
            p.posX = spawn.x;
            p.posY = spawn.y;
          }
        });

        if (this.state.activeLocationId === msg.locationId) {
          this.state.activeLocationId = fallbackLoc.id;
        }

        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:moveLocationNode': {
        const loc = this.state.locations.find((l) => l.id === msg.locationId);
        if (!loc) return false;
        const nextX = clamp(Math.round(msg.graphX), 20, 2400);
        const nextY = clamp(Math.round(msg.graphY), 20, 1600);
        if (loc.graphX === nextX && loc.graphY === nextY) return false;
        loc.graphX = nextX;
        loc.graphY = nextY;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:upsertHotspot': {
        const loc = this.state.locations.find((l) => l.id === msg.locationId);
        if (!loc) return false;
        const cleanLabel = msg.hotspot.label.trim();
        if (!cleanLabel) return false;

        const normalized: LocationHotspot = {
          id: msg.hotspot.id || makeId('hs'),
          label: cleanLabel,
          category: msg.hotspot.category || 'other',
          x: roundCoord(clamp(Number(msg.hotspot.x) || 50, 2, 98), false),
          y: roundCoord(clamp(Number(msg.hotspot.y) || 50, 2, 98), false),
          targetLocationId: msg.hotspot.targetLocationId || null,
          description: (msg.hotspot.description || '').trim(),
          visibleOnTv: msg.hotspot.visibleOnTv !== false,
        };

        const idx = loc.hotspots.findIndex((h) => h.id === normalized.id);
        if (idx >= 0) {
          loc.hotspots[idx] = normalized;
        } else {
          loc.hotspots.push(normalized);
        }

        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deleteHotspot': {
        const loc = this.state.locations.find((l) => l.id === msg.locationId);
        if (!loc) return false;
        const before = loc.hotspots.length;
        loc.hotspots = loc.hotspots.filter((h) => h.id !== msg.hotspotId);
        if (loc.hotspots.length === before) return false;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:movePlayerToLocation': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        const targetLoc = this.state.locations.find((l) => l.id === msg.locationId);
        if (!player || !targetLoc) return false;

        if (player.locationId === targetLoc.id) {
          if (typeof msg.locationNote === 'string') {
            const nextNote = msg.locationNote.trim();
            if (player.locationNote !== nextNote) {
              player.locationNote = nextNote;
              this.bumpVersion();
              this.scheduleSave();
              return true;
            }
          }
          return false;
        }

        const existingInTarget = this.state.players.filter(
          (p) => p.locationId === targetLoc.id && p.id !== player.id
        ).length;
        const spawn = getDefaultSpawnPosition(targetLoc, existingInTarget);
        player.locationId = targetLoc.id;
        player.locationName = targetLoc.name;
        player.posX = spawn.x;
        player.posY = spawn.y;
        if (typeof msg.locationNote === 'string') {
          player.locationNote = msg.locationNote.trim();
        }

        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'player:requestCharacterCreation': {
        const account = this.state.accounts.find((a) => a.id === msg.accountId);
        if (!account) return false;
        const already = this.state.creationRequests.find((r) => r.accountId === account.id);
        if (already) return false;

        const req: CharacterCreationRequest = {
          id: makeId('req'),
          accountId: account.id,
          accountName: account.name,
          status: 'queued',
          createdAt: Date.now(),
          draft: createEmptyDraft(
            this.state.catalogs,
            this.state.players.length + this.state.creationRequests.length
          ),
        };
        this.state.creationRequests.push(req);
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'player:cancelCharacterCreation': {
        const before = this.state.creationRequests.length;
        this.state.creationRequests = this.state.creationRequests.filter(
          (r) => !(r.id === msg.requestId && r.accountId === msg.accountId)
        );
        if (this.state.creationRequests.length === before) return false;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:startCreationRequest': {
        const req = this.state.creationRequests.find((r) => r.id === msg.requestId);
        if (!req) return false;
        if (req.status === 'in_progress') return false;
        req.status = 'in_progress';
        for (const ab of this.state.catalogs.abilities) {
          if (!(ab.id in req.draft.abilities)) {
            req.draft.abilities[ab.id] = null;
          }
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateCreationDraft': {
        const req = this.state.creationRequests.find((r) => r.id === msg.requestId);
        if (!req) return false;
        const prevClassId = req.draft.classId;
        const prevBgId = req.draft.backgroundId;
        const { abilities, backgroundAbilityBonuses, ...rest } = msg.patch;

        const nextDraft: CharacterDraft = {
          ...req.draft,
          ...rest,
          abilities: abilities
            ? { ...req.draft.abilities, ...abilities }
            : req.draft.abilities,
          backgroundAbilityBonuses:
            backgroundAbilityBonuses !== undefined
              ? backgroundAbilityBonuses
              : req.draft.backgroundAbilityBonuses ?? {},
        };

        const classChanged = rest.classId !== undefined && rest.classId !== prevClassId;
        const bgChanged = rest.backgroundId !== undefined && rest.backgroundId !== prevBgId;

        // Clear subclass if class changed or draft level < 3
        const draftLevel = computeLevelFromXp(nextDraft.xp, this.state.catalogs.levels);
        if (classChanged || draftLevel < 3) {
          nextDraft.subclassId = undefined;
        } else if (nextDraft.subclassId) {
          const validSub = this.state.catalogs.subclasses.some(
            (sc) => sc.id === nextDraft.subclassId && sc.classId === nextDraft.classId
          );
          if (!validSub) nextDraft.subclassId = undefined;
        }

        if (bgChanged && backgroundAbilityBonuses === undefined) {
          nextDraft.backgroundAbilityBonuses = {};
        }
        nextDraft.backgroundAbilityBonuses = sanitizeBackgroundAbilityBonuses(
          nextDraft.backgroundAbilityBonuses,
          nextDraft.backgroundId,
          this.state.catalogs
        );

        // Auto-apply class default weapon & armor proficiencies when class changes
        if (classChanged && !Array.isArray(rest.proficiencyIds)) {
          const prevClassDefaults = new Set(
            getClassDefaultProficiencyIds(prevClassId, this.state.catalogs)
          );
          const nextClassDefaults = getClassDefaultProficiencyIds(
            nextDraft.classId,
            this.state.catalogs
          );
          const retained = nextDraft.proficiencyIds.filter((id) => !prevClassDefaults.has(id));
          nextDraft.proficiencyIds = Array.from(new Set([...nextClassDefaults, ...retained]));
        }

        // Enforce background locked skills & class skill restrictions
        const prevBgLocked = new Set(
          getBackgroundLockedSkillIds(prevBgId, this.state.catalogs)
        );
        const nextBgLocked = getBackgroundLockedSkillIds(
          nextDraft.backgroundId,
          this.state.catalogs
        );
        const nextBgLockedSet = new Set(nextBgLocked);
        const nextClassRef = this.state.catalogs.classes.find((c) => c.id === nextDraft.classId);
        const nextClassSelectable = new Set(
          getClassSelectableSkillIds(nextDraft.classId, nextDraft.backgroundId, this.state.catalogs)
        );

        let workingSkills = Array.isArray(nextDraft.proficientSkillIds)
          ? [...nextDraft.proficientSkillIds]
          : [];
        if (bgChanged && !Array.isArray(rest.proficientSkillIds)) {
          workingSkills = workingSkills.filter(
            (id) => !prevBgLocked.has(id) || nextBgLockedSet.has(id)
          );
        }

        const nonBgSkillsRaw = workingSkills.filter((id) => !nextBgLockedSet.has(id));
        const filteredNonBg = nextClassRef
          ? nonBgSkillsRaw
              .filter((id) => nextClassSelectable.has(id))
              .slice(0, nextClassRef.skillChoiceCount ?? 18)
          : nonBgSkillsRaw;

        nextDraft.proficientSkillIds = Array.from(new Set([...nextBgLocked, ...filteredNonBg]));
        nextDraft.expertiseSkillIds = (nextDraft.expertiseSkillIds ?? []).filter((id) =>
          nextDraft.proficientSkillIds.includes(id)
        );

        req.draft = nextDraft;
        if (req.status === 'queued') {
          req.status = 'in_progress';
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:finalizeCreationRequest': {
        const req = this.state.creationRequests.find((r) => r.id === msg.requestId);
        if (!req) return false;
        const cleanName = req.draft.name.trim();
        if (!cleanName) return false;

        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const classId = req.draft.classId || this.state.catalogs.classes[0]?.id || '';
        const classRef = this.state.catalogs.classes.find((c) => c.id === classId);
        const backgroundId = req.draft.backgroundId || this.state.catalogs.backgrounds[0]?.id || '';
        const bgRef = this.state.catalogs.backgrounds.find((b) => b.id === backgroundId);
        const speciesId = req.draft.speciesId || this.state.catalogs.species[0]?.id || '';
        const safeXp = Math.max(0, Math.floor(Number(req.draft.xp) || 0));
        const derivedLevel = computeLevelFromXp(safeXp, this.state.catalogs.levels);
        const safeMaxHp = Math.max(1, Math.round(Number(req.draft.maxHp) || 10));
        const safeGold = Math.max(0, Math.round(Number(req.draft.gold) || 0));

        const spawn = getDefaultSpawnPosition(
          activeLoc,
          this.state.players.filter((p) => p.locationId === activeLoc.id).length
        );
        const newId = makeId('player');
        const effectiveDraftAbilities = getEffectiveDraftAbilities(
          {
            abilities: req.draft.abilities,
            backgroundId,
            backgroundAbilityBonuses: req.draft.backgroundAbilityBonuses,
          },
          this.state.catalogs
        );
        const builtAbilities = buildDefaultAbilities(this.state.catalogs, effectiveDraftAbilities);
        const finalSubclassId =
          derivedLevel >= 3 &&
          req.draft.subclassId &&
          this.state.catalogs.subclasses.some(
            (sc) => sc.id === req.draft.subclassId && sc.classId === classId
          )
            ? req.draft.subclassId
            : undefined;
        const computedAc = computePlayerAc(
          {
            abilities: builtAbilities,
            inventory: [],
            classId,
            subclassId: finalSubclassId,
            level: derivedLevel,
          },
          this.state.catalogs
        );
        const computedInit = computePlayerInitiative(builtAbilities, this.state.catalogs);

        const bgLockedSkills = getBackgroundLockedSkillIds(backgroundId, this.state.catalogs);
        const allowedSkills = getHeroAllowedSkillIds(classId, backgroundId, this.state.catalogs);
        const draftSkills = Array.isArray(req.draft.proficientSkillIds)
          ? req.draft.proficientSkillIds.filter((id) => !allowedSkills || allowedSkills.has(id))
          : [];
        const finalSkills = Array.from(new Set([...bgLockedSkills, ...draftSkills]));
        const finalExpertise = Array.isArray(req.draft.expertiseSkillIds)
          ? req.draft.expertiseSkillIds.filter((id) => finalSkills.includes(id))
          : [];

        const finalProficiencies =
          Array.isArray(req.draft.proficiencyIds) && req.draft.proficiencyIds.length > 0
            ? [...req.draft.proficiencyIds]
            : getClassDefaultProficiencyIds(classId, this.state.catalogs);

        const featIds = bgRef?.featId ? [bgRef.featId] : [];

        const newPlayer: PlayerCharacter = {
          id: newId,
          ownerAccountId: req.accountId,
          name: cleanName,
          role: classRef?.name || 'Без класса',
          classId,
          subclassId: finalSubclassId,
          backgroundId,
          speciesId,
          xp: safeXp,
          level: derivedLevel,
          acknowledgedLevel: derivedLevel,
          color: req.draft.color || '#F59E0B',
          hp: safeMaxHp,
          maxHp: safeMaxHp,
          tempHp: 0,
          ac: computedAc,
          initiative: computedInit,
          conditions: [],
          isConnected: false,
          locationId: activeLoc.id,
          locationName: activeLoc.name,
          locationNote: '',
          posX: spawn.x,
          posY: spawn.y,
          gold: safeGold,
          abilities: builtAbilities,
          proficientSkillIds: finalSkills,
          expertiseSkillIds: finalExpertise,
          proficiencyIds: finalProficiencies,
          featIds,
          senses: (req.draft.senses || '').trim(),
          visions: normalizeEntityVisions(
            req.draft.visions,
            new Set(this.state.catalogs.visions.map((v) => v.id))
          ),
          inventory: [],
          spellcasting: normalizePlayerSpellcasting(undefined),
          featureState: normalizePlayerFeatureState(undefined),
          privateNote: (req.draft.privateNote || '').trim(),
        };

        this.ensureWizardSpellbook(newPlayer);
        this.state.players.push(newPlayer);
        this.state.creationRequests = this.state.creationRequests.filter((r) => r.id !== req.id);
        this.syncActiveLocationView();

        this.appendEvent({
          scope: 'public',
          title: `Новый персонаж: ${newPlayer.name}`,
          message: `${req.accountName} создал персонажа ${newPlayer.name} (${newPlayer.role}, Ур. ${newPlayer.level}).`,
          tone: 'reward',
        });

        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:rejectCreationRequest': {
        const before = this.state.creationRequests.length;
        this.state.creationRequests = this.state.creationRequests.filter(
          (r) => r.id !== msg.requestId
        );
        if (this.state.creationRequests.length === before) return false;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deleteAccount': {
        const before = this.state.accounts.length;
        this.state.accounts = this.state.accounts.filter((a) => a.id !== msg.accountId);
        if (this.state.accounts.length === before) return false;
        this.state.creationRequests = this.state.creationRequests.filter(
          (r) => r.accountId !== msg.accountId
        );
        for (const p of this.state.players) {
          if (p.ownerAccountId === msg.accountId) {
            p.ownerAccountId = undefined;
          }
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:moveToken': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const snapToGrid = activeLoc.kind === 'tactical';

        // Player token?
        if (msg.tokenId.startsWith('token-player-')) {
          const playerId = msg.tokenId.slice('token-player-'.length);
          const player = this.state.players.find(
            (p) => p.id === playerId && p.locationId === activeLoc.id
          );
          if (!player) return false;
          const maxX = Math.max(0, activeLoc.map.cols - 1);
          const maxY = Math.max(0, activeLoc.map.rows - 1);
          const nextX = clamp(roundCoord(msg.x, snapToGrid), 0, maxX);
          const nextY = clamp(roundCoord(msg.y, snapToGrid), 0, maxY);
          if (player.posX === nextX && player.posY === nextY) return false;
          player.posX = nextX;
          player.posY = nextY;
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        // Location NPC / Enemy / Object token
        const token = activeLoc.tokens.find((t) => t.id === msg.tokenId);
        if (!token) return false;
        const maxX = Math.max(0, activeLoc.map.cols - token.size);
        const maxY = Math.max(0, activeLoc.map.rows - token.size);
        const nextX = clamp(roundCoord(msg.x, snapToGrid), 0, maxX);
        const nextY = clamp(roundCoord(msg.y, snapToGrid), 0, maxY);
        if (token.x === nextX && token.y === nextY) return false;
        token.x = nextX;
        token.y = nextY;
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:upsertToken': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const snapToGrid = activeLoc.kind === 'tactical';
        const incoming = msg.token;
        if (incoming.kind === 'player' && incoming.playerId) {
          const player = this.state.players.find((p) => p.id === incoming.playerId);
          if (!player) return false;
          const maxX = Math.max(0, activeLoc.map.cols - 1);
          const maxY = Math.max(0, activeLoc.map.rows - 1);
          player.posX = clamp(roundCoord(incoming.x, snapToGrid), 0, maxX);
          player.posY = clamp(roundCoord(incoming.y, snapToGrid), 0, maxY);
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        const size = clamp(Math.round(incoming.size || 1), 1, 4);
        const maxX = Math.max(0, activeLoc.map.cols - size);
        const maxY = Math.max(0, activeLoc.map.rows - size);
        const tokenId = incoming.id || makeId('token');
        const idx = activeLoc.tokens.findIndex((t) => t.id === tokenId);
        const prevToken = idx >= 0 ? activeLoc.tokens[idx] : undefined;

        let nextCombatStatus = incoming.combatStatus ?? prevToken?.combatStatus ?? 'alive';
        let nextPendingZeroHp = incoming.pendingZeroHpChoice ?? prevToken?.pendingZeroHpChoice ?? false;
        let nextConditions = Array.isArray(incoming.conditions)
          ? [...incoming.conditions]
          : Array.isArray(prevToken?.conditions)
            ? [...prevToken.conditions]
            : [];
        const nextHp =
          typeof incoming.hp === 'number' && Number.isFinite(incoming.hp)
            ? Math.max(0, Math.round(incoming.hp))
            : incoming.hp;

        // Monster 0-HP workflow: strictly for monsters ('enemy'), never heroes
        if (incoming.kind === 'enemy' && typeof nextHp === 'number') {
          if (nextHp <= 0) {
            if (nextCombatStatus !== 'dead' && nextCombatStatus !== 'unconscious') {
              nextPendingZeroHp = true;
            }
          } else {
            nextPendingZeroHp = false;
            if (nextCombatStatus === 'dead' || nextCombatStatus === 'unconscious') {
              nextCombatStatus = 'alive';
              nextConditions = nextConditions.filter(
                (c) => c.trim().toLowerCase() !== 'бессознательный'
              );
            }
          }
        }

        const normalized: MapToken = {
          ...incoming,
          id: tokenId,
          x: clamp(roundCoord(incoming.x, snapToGrid), 0, maxX),
          y: clamp(roundCoord(incoming.y, snapToGrid), 0, maxY),
          size,
          hp: nextHp,
          combatStatus: incoming.kind === 'enemy' ? nextCombatStatus : undefined,
          pendingZeroHpChoice: incoming.kind === 'enemy' ? nextPendingZeroHp : undefined,
          conditions: nextConditions,
        };
        if (idx >= 0) {
          activeLoc.tokens[idx] = normalized;
        } else {
          activeLoc.tokens.push(normalized);
        }
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deleteToken': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const before = activeLoc.tokens.length;
        activeLoc.tokens = activeLoc.tokens.filter((t) => t.id !== msg.tokenId);
        if (activeLoc.tokens.length === before) return false;
        if (this.state.scene.activeTurnTokenId === msg.tokenId) {
          this.state.scene.activeTurnTokenId = null;
        }
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:upsertPlayer': {
        const incoming = msg.player;
        const cleanName = incoming.name.trim();
        if (!cleanName) return false;

        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const classId = incoming.classId || this.state.catalogs.classes[0]?.id || '';
        const classRef = this.state.catalogs.classes.find((c) => c.id === classId);
        const backgroundId = incoming.backgroundId || this.state.catalogs.backgrounds[0]?.id || '';
        const speciesId = incoming.speciesId || this.state.catalogs.species[0]?.id || '';
        const safeXp = Math.max(0, Math.floor(Number(incoming.xp) || 0));
        const derivedLevel = computeLevelFromXp(safeXp, this.state.catalogs.levels);

        if (incoming.id) {
          const existing = this.state.players.find((p) => p.id === incoming.id);
          if (!existing) return false;
          existing.name = cleanName;
          existing.ownerAccountId = incoming.ownerAccountId;
          existing.classId = classId;
          existing.role = classRef?.name || incoming.role?.trim() || existing.role;
          existing.backgroundId = backgroundId;
          existing.speciesId = speciesId;
          existing.xp = safeXp;
          existing.level = derivedLevel;
          existing.color = incoming.color || existing.color;
          existing.maxHp = Math.max(1, Math.round(incoming.maxHp || existing.maxHp));
          existing.hp = Math.min(existing.hp, existing.maxHp);
          if (incoming.abilities) {
            existing.abilities = buildDefaultAbilities(this.state.catalogs, incoming.abilities);
            existing.initiative = computePlayerInitiative(existing.abilities, this.state.catalogs);
          }
          if (typeof incoming.initiative === 'number' && Number.isFinite(incoming.initiative)) {
            existing.initiative = Math.round(incoming.initiative);
          }
          existing.ac = computePlayerAc(existing, this.state.catalogs);
          if (Array.isArray(incoming.proficientSkillIds)) {
            existing.proficientSkillIds = incoming.proficientSkillIds;
            existing.expertiseSkillIds = (existing.expertiseSkillIds ?? []).filter((id) =>
              existing.proficientSkillIds.includes(id)
            );
          }
          if (Array.isArray(incoming.expertiseSkillIds)) {
            const cleanExp = Array.from(new Set(incoming.expertiseSkillIds));
            existing.expertiseSkillIds = cleanExp;
            existing.proficientSkillIds = Array.from(
              new Set([...existing.proficientSkillIds, ...cleanExp])
            );
          }
          if (Array.isArray(incoming.proficiencyIds)) {
            existing.proficiencyIds = incoming.proficiencyIds;
          }
          if (typeof incoming.senses === 'string') {
            existing.senses = incoming.senses.trim();
          }
          if (Array.isArray(incoming.visions)) {
            existing.visions = normalizeEntityVisions(
              incoming.visions,
              new Set(this.state.catalogs.visions.map((v) => v.id))
            );
          }
          this.syncPlayerEncumbrance(existing);
        } else {
          const newId = makeId('player');
          const safeMaxHp = Math.max(1, Math.round(incoming.maxHp || 10));
          const spawn = getDefaultSpawnPosition(
            activeLoc,
            this.state.players.filter((p) => p.locationId === activeLoc.id).length
          );
          const builtAbilities = buildDefaultAbilities(this.state.catalogs, incoming.abilities);
          const newSubclassId =
            derivedLevel >= 3 &&
            incoming.subclassId &&
            this.state.catalogs.subclasses.some(
              (sc) => sc.id === incoming.subclassId && sc.classId === classId
            )
              ? incoming.subclassId
              : undefined;
          const computedAc = computePlayerAc(
            {
              abilities: builtAbilities,
              inventory: [],
              classId,
              subclassId: newSubclassId,
              level: derivedLevel,
            },
            this.state.catalogs
          );
          const validVisionIds = new Set(this.state.catalogs.visions.map((v) => v.id));
          const bgRef = this.state.catalogs.backgrounds.find((b) => b.id === backgroundId);
          const bgLockedSkills = getBackgroundLockedSkillIds(backgroundId, this.state.catalogs);
          const allowedSkills = getHeroAllowedSkillIds(classId, backgroundId, this.state.catalogs);
          const incomingSkills = Array.isArray(incoming.proficientSkillIds)
            ? incoming.proficientSkillIds.filter((id) => !allowedSkills || allowedSkills.has(id))
            : [];
          const initSkills = Array.from(new Set([...bgLockedSkills, ...incomingSkills]));
          const initProficiencies = Array.isArray(incoming.proficiencyIds)
            ? incoming.proficiencyIds
            : getClassDefaultProficiencyIds(classId, this.state.catalogs);
          const initFeats = Array.isArray(incoming.featIds)
            ? incoming.featIds
            : bgRef?.featId
              ? [bgRef.featId]
              : [];

          const newPlayer: PlayerCharacter = {
            id: newId,
            ownerAccountId: incoming.ownerAccountId || undefined,
            name: cleanName,
            role: classRef?.name || incoming.role?.trim() || 'Без класса',
            classId,
            subclassId: newSubclassId,
            backgroundId,
            speciesId,
            xp: safeXp,
            level: derivedLevel,
            acknowledgedLevel: derivedLevel,
            color: incoming.color || '#F59E0B',
            hp: safeMaxHp,
            maxHp: safeMaxHp,
            tempHp: 0,
            ac: computedAc,
            initiative:
              typeof incoming.initiative === 'number' && Number.isFinite(incoming.initiative)
                ? Math.round(incoming.initiative)
                : computePlayerInitiative(builtAbilities, this.state.catalogs),
            conditions: [],
            isConnected: false,
            locationId: activeLoc.id,
            locationName: activeLoc.name,
            locationNote: '',
            posX: spawn.x,
            posY: spawn.y,
            gold: 0,
            abilities: builtAbilities,
            proficientSkillIds: initSkills,
            expertiseSkillIds: Array.isArray(incoming.expertiseSkillIds)
              ? incoming.expertiseSkillIds.filter((id) => initSkills.includes(id))
              : [],
            proficiencyIds: initProficiencies,
            featIds: initFeats,
            senses: (incoming.senses || '').trim(),
            visions: Array.isArray(incoming.visions)
              ? normalizeEntityVisions(incoming.visions, validVisionIds)
              : validVisionIds.has('normal')
                ? [{ visionId: 'normal', rangeFt: null }]
                : [],
            privateNote: '',
            inventory: [],
            spellcasting: normalizePlayerSpellcasting(undefined),
            featureState: normalizePlayerFeatureState(undefined),
          };
          this.ensureWizardSpellbook(newPlayer);
          this.state.players.push(newPlayer);
        }
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deletePlayer': {
        const before = this.state.players.length;
        this.state.players = this.state.players.filter((p) => p.id !== msg.playerId);
        if (this.state.players.length === before) return false;
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateStats': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;

        if ('ownerAccountId' in msg) {
          player.ownerAccountId = msg.ownerAccountId || undefined;
        }
        if (typeof msg.name === 'string' && msg.name.trim()) {
          player.name = msg.name.trim();
        }
        if (typeof msg.color === 'string' && msg.color) {
          player.color = msg.color;
        }
        const prevClassId = player.classId;
        const prevBgId = player.backgroundId;
        if (typeof msg.classId === 'string') {
          player.classId = msg.classId;
          const classRef = this.state.catalogs.classes.find((c) => c.id === msg.classId);
          player.role = classRef?.name || 'Без класса';
          if (msg.classId !== prevClassId) {
            // Reset subclass if it doesn't belong to the newly picked class
            if (
              player.subclassId &&
              !this.state.catalogs.subclasses.some(
                (sc) => sc.id === player.subclassId && sc.classId === msg.classId
              )
            ) {
              player.subclassId = undefined;
            }
            if (!Array.isArray(msg.proficiencyIds)) {
              const prevDefaults = new Set(getClassDefaultProficiencyIds(prevClassId, this.state.catalogs));
              const nextDefaults = getClassDefaultProficiencyIds(msg.classId, this.state.catalogs);
              const retained = player.proficiencyIds.filter((id) => !prevDefaults.has(id));
              player.proficiencyIds = Array.from(new Set([...nextDefaults, ...retained]));
            }
            if (msg.classId === 'wizard') {
              this.ensureWizardSpellbook(player);
            }
          }
        }
        if (typeof msg.backgroundId === 'string') {
          const oldBg = this.state.catalogs.backgrounds.find((b) => b.id === prevBgId);
          const newBg = this.state.catalogs.backgrounds.find((b) => b.id === msg.backgroundId);
          player.backgroundId = msg.backgroundId;
          if (msg.backgroundId !== prevBgId) {
            const oldLocked = new Set(getBackgroundLockedSkillIds(prevBgId, this.state.catalogs));
            const newLocked = getBackgroundLockedSkillIds(msg.backgroundId, this.state.catalogs);
            if (!Array.isArray(msg.proficientSkillIds)) {
              const kept = player.proficientSkillIds.filter(
                (id) => !oldLocked.has(id) || newLocked.includes(id)
              );
              player.proficientSkillIds = Array.from(new Set([...newLocked, ...kept]));
              player.expertiseSkillIds = (player.expertiseSkillIds ?? []).filter((id) =>
                player.proficientSkillIds.includes(id)
              );
            }
            if (!Array.isArray(msg.featIds)) {
              const retainedFeats = (player.featIds ?? []).filter((id) => id !== oldBg?.featId);
              player.featIds = newBg?.featId
                ? Array.from(new Set([newBg.featId, ...retainedFeats]))
                : retainedFeats;
            }
          }
        }
        if (typeof msg.speciesId === 'string') {
          player.speciesId = msg.speciesId;
        }
        if (typeof msg.xp === 'number' && Number.isFinite(msg.xp)) {
          const prevLevel = player.level;
          player.xp = Math.max(0, Math.floor(msg.xp));
          player.level = computeLevelFromXp(player.xp, this.state.catalogs.levels);
          // Initialize acknowledgedLevel if not set yet so leveling up triggers DM checklist
          if (typeof player.acknowledgedLevel !== 'number') {
            player.acknowledgedLevel = prevLevel;
          }
          // If DM lowered XP below acknowledgedLevel, clamp acknowledgedLevel down too
          if (player.level < player.acknowledgedLevel) {
            player.acknowledgedLevel = player.level;
          }
          // Lock subclass if level dropped below 3
          if (player.level < 3) {
            player.subclassId = undefined;
          }
          // Unlock spell preparation swap when hero levels up
          if (player.level > prevLevel) {
            const prof = getHeroSpellcastingProfile(player);
            if (prof.isSpellcaster && prof.levelUpSwapRule !== 'none') {
              const sc = normalizePlayerSpellcasting(player.spellcasting);
              if (prof.levelUpSwapRule === 'full') {
                sc.preparationSwapMode = 'full';
                sc.preparationSwapsRemaining = null;
              } else if (sc.preparationSwapMode !== 'full') {
                sc.preparationSwapMode = 'one';
                sc.preparationSwapsRemaining = Math.max(1, sc.preparationSwapsRemaining ?? 0);
              }
              player.spellcasting = sc;
            }
            player.featureState = applyLevelUpToFeatureState(player);
          }
        }
        if ('subclassId' in msg) {
          const reqSub = typeof msg.subclassId === 'string' ? msg.subclassId.trim() : '';
          if (player.level < 3 || !reqSub) {
            player.subclassId = undefined;
          } else {
            const validSub = this.state.catalogs.subclasses.some(
              (sc) => sc.id === reqSub && sc.classId === player.classId
            );
            if (validSub) {
              player.subclassId = reqSub;
            }
          }
        }
        if (typeof msg.acknowledgedLevel === 'number' && Number.isFinite(msg.acknowledgedLevel)) {
          player.acknowledgedLevel = clamp(Math.floor(msg.acknowledgedLevel), 1, 20);
        }
        const prevHp = player.hp;
        if (typeof msg.maxHp === 'number') {
          player.maxHp = Math.max(1, Math.round(msg.maxHp));
          player.hp = Math.min(player.hp, player.maxHp);
        }
        if (typeof msg.hp === 'number') {
          player.hp = Math.max(0, Math.min(player.maxHp, Math.round(msg.hp)));
        }
        if (typeof msg.hp === 'number' || typeof msg.maxHp === 'number') {
          if (player.hp === 0 && (prevHp > 0 || !player.deathSaves || player.deathSaves.status === 'none')) {
            this.applyHeroZeroHp(player);
          } else if (
            player.hp > 0 &&
            (prevHp === 0 || (player.deathSaves && player.deathSaves.status !== 'none'))
          ) {
            this.applyHeroReviveFromZeroHp(player);
          }
          // Concentration check / auto-drop on HP decrease
          if (player.hp < prevHp && player.spellcasting?.activeConcentration) {
            const sc = normalizePlayerSpellcasting(player.spellcasting);
            const active = sc.activeConcentration!;
            if (player.hp === 0) {
              sc.activeConcentration = null;
              sc.pendingConcentrationCheck = null;
            } else {
              const dmg = prevHp - player.hp;
              sc.pendingConcentrationCheck = {
                spellId: active.spellId,
                spellName: active.spellName,
                damage: dmg,
                dc: computeConcentrationDc(dmg),
                createdAt: Date.now(),
              };
            }
            player.spellcasting = sc;
          }
        }
        if (typeof msg.tempHp === 'number') {
          player.tempHp = Math.max(0, Math.round(msg.tempHp));
        }
        if (typeof msg.ac === 'number') {
          player.ac = Math.max(1, Math.round(msg.ac));
        }
        if (typeof msg.initiative === 'number' && Number.isFinite(msg.initiative)) {
          player.initiative = Math.max(-10, Math.min(50, Math.round(msg.initiative)));
        }
        if (typeof msg.speed === 'number' && Number.isFinite(msg.speed)) {
          player.speed = clamp(Math.round(msg.speed), 0, 300);
        }
        if (typeof msg.exhaustionLevel === 'number' && Number.isFinite(msg.exhaustionLevel)) {
          player.exhaustionLevel =
            msg.exhaustionLevel <= 0 ? undefined : clamp(Math.round(msg.exhaustionLevel), 1, 6);
        }
        if (typeof msg.gold === 'number') {
          player.gold = Math.max(0, Math.round(msg.gold));
        }
        if (Array.isArray(msg.conditions)) {
          player.conditions = msg.conditions;
          const hasExhaustion = msg.conditions.some((c) =>
            c.trim().toLowerCase().includes('истощ')
          );
          if (hasExhaustion && (!player.exhaustionLevel || player.exhaustionLevel < 1)) {
            player.exhaustionLevel = 1;
          } else if (!hasExhaustion) {
            player.exhaustionLevel = undefined;
          }
          if (
            player.spellcasting?.activeConcentration &&
            this.shouldDropConcentrationFromConditions(msg.conditions)
          ) {
            const sc = normalizePlayerSpellcasting(player.spellcasting);
            sc.activeConcentration = null;
            sc.pendingConcentrationCheck = null;
            player.spellcasting = sc;
          }
        }
        if (typeof msg.privateNote === 'string') {
          player.privateNote = msg.privateNote;
        }
        if (typeof msg.locationNote === 'string') {
          player.locationNote = msg.locationNote;
        }
        if (typeof msg.locationId === 'string') {
          const targetLoc = this.state.locations.find((l) => l.id === msg.locationId);
          if (targetLoc && player.locationId !== targetLoc.id) {
            const countInTarget = this.state.players.filter(
              (p) => p.locationId === targetLoc.id && p.id !== player.id
            ).length;
            const spawn = getDefaultSpawnPosition(targetLoc, countInTarget);
            player.locationId = targetLoc.id;
            player.locationName = targetLoc.name;
            player.posX = spawn.x;
            player.posY = spawn.y;
          }
        }
        if (msg.abilities && typeof msg.abilities === 'object') {
          player.abilities = {
            ...player.abilities,
            ...Object.fromEntries(
              Object.entries(msg.abilities).map(([k, v]) => [
                k,
                Math.max(1, Math.min(30, Math.round(Number(v) || 10))),
              ])
            ),
          };
          if (typeof msg.initiative !== 'number') {
            player.initiative = computePlayerInitiative(player.abilities, this.state.catalogs);
          }
        }
        player.ac = computePlayerAc(player, this.state.catalogs);
        if (Array.isArray(msg.proficientSkillIds)) {
          const bgLocked = getBackgroundLockedSkillIds(player.backgroundId, this.state.catalogs);
          const allowed = getHeroAllowedSkillIds(
            player.classId,
            player.backgroundId,
            this.state.catalogs
          );
          const prevSet = new Set(player.proficientSkillIds);
          const filtered = msg.proficientSkillIds.filter(
            (id) => !allowed || allowed.has(id) || prevSet.has(id)
          );
          player.proficientSkillIds = Array.from(new Set([...bgLocked, ...filtered]));
          player.expertiseSkillIds = (player.expertiseSkillIds ?? []).filter((id) =>
            player.proficientSkillIds.includes(id)
          );
        }
        if (Array.isArray(msg.expertiseSkillIds)) {
          const allowed = getHeroAllowedSkillIds(
            player.classId,
            player.backgroundId,
            this.state.catalogs
          );
          const prevSet = new Set(player.proficientSkillIds);
          const cleanExp = Array.from(new Set(msg.expertiseSkillIds)).filter(
            (id) => !allowed || allowed.has(id) || prevSet.has(id)
          );
          player.expertiseSkillIds = cleanExp;
          player.proficientSkillIds = Array.from(
            new Set([...player.proficientSkillIds, ...cleanExp])
          );
        }
        if (Array.isArray(msg.proficiencyIds)) {
          player.proficiencyIds = msg.proficiencyIds;
        }
        if (Array.isArray(msg.featIds)) {
          player.featIds = Array.from(new Set(msg.featIds));
        }
        if (typeof msg.senses === 'string') {
          player.senses = msg.senses;
        }
        if (Array.isArray(msg.visions)) {
          player.visions = normalizeEntityVisions(
            msg.visions,
            new Set(this.state.catalogs.visions.map((v) => v.id))
          );
        }
        this.syncPlayerEncumbrance(player);
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:addInventoryItem': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const name = msg.item.name.trim();
        if (!name) return false;
        const qty = Math.max(1, Math.round(msg.item.quantity || 1));

        const existingSame = player.inventory.find(
          (i) => i.name.toLowerCase() === name.toLowerCase() && i.category === msg.item.category
        );
        if (existingSame) {
          existingSame.quantity += qty;
          if (msg.item.description) existingSame.description = msg.item.description;
          if (msg.item.catalogItemId) existingSame.catalogItemId = msg.item.catalogItemId;
          if (msg.item.weaponCategory) existingSame.weaponCategory = msg.item.weaponCategory;
          if (msg.item.weaponRangeType) existingSame.weaponRangeType = msg.item.weaponRangeType;
          if (typeof msg.item.reachFt === 'number') existingSame.reachFt = msg.item.reachFt;
          if (typeof msg.item.rangeNormalFt === 'number') existingSame.rangeNormalFt = msg.item.rangeNormalFt;
          if (typeof msg.item.rangeMaxFt === 'number') existingSame.rangeMaxFt = msg.item.rangeMaxFt;
          if (typeof msg.item.thrownNormalFt === 'number')
            existingSame.thrownNormalFt = msg.item.thrownNormalFt;
          if (typeof msg.item.thrownMaxFt === 'number')
            existingSame.thrownMaxFt = msg.item.thrownMaxFt;
          if (msg.item.versatileDamage) existingSame.versatileDamage = msg.item.versatileDamage;
          if (Array.isArray(msg.item.propertyIds)) existingSame.propertyIds = [...msg.item.propertyIds];
          if (msg.item.masteryId !== undefined) existingSame.masteryId = msg.item.masteryId;
          if (msg.item.ammoItemId !== undefined) existingSame.ammoItemId = msg.item.ammoItemId;
          if (msg.item.gearKind) existingSame.gearKind = msg.item.gearKind;
          if (typeof msg.item.packQuantity === 'number')
            existingSame.packQuantity = msg.item.packQuantity;
          if (msg.item.armorCategory) existingSame.armorCategory = msg.item.armorCategory;
          if (msg.item.damage) existingSame.damage = msg.item.damage;
          if (msg.item.properties) existingSame.properties = msg.item.properties;
          if (msg.item.mastery) existingSame.mastery = msg.item.mastery;
          if (typeof msg.item.acBase === 'number') existingSame.acBase = msg.item.acBase;
          if (msg.item.acAbilityId !== undefined) existingSame.acAbilityId = msg.item.acAbilityId;
          if (msg.item.acMaxBonus !== undefined) existingSame.acMaxBonus = msg.item.acMaxBonus;
          if (msg.item.armorClass) existingSame.armorClass = msg.item.armorClass;
          if (msg.item.strengthReq) existingSame.strengthReq = msg.item.strengthReq;
          if (msg.item.stealth) existingSame.stealth = msg.item.stealth;
          if (msg.item.weight) existingSame.weight = msg.item.weight;
          if (msg.item.price) existingSame.price = msg.item.price;
        } else {
          player.inventory.unshift({
            id: makeId('item'),
            name,
            quantity: qty,
            category: msg.item.category || 'gear',
            description: msg.item.description || '',
            equipped: Boolean(msg.item.equipped),
            catalogItemId: msg.item.catalogItemId,
            weaponCategory: msg.item.weaponCategory,
            weaponRangeType: msg.item.weaponRangeType,
            reachFt: msg.item.reachFt,
            rangeNormalFt: msg.item.rangeNormalFt,
            rangeMaxFt: msg.item.rangeMaxFt,
            thrownNormalFt: msg.item.thrownNormalFt,
            thrownMaxFt: msg.item.thrownMaxFt,
            versatileDamage: msg.item.versatileDamage,
            propertyIds: Array.isArray(msg.item.propertyIds) ? [...msg.item.propertyIds] : undefined,
            masteryId: msg.item.masteryId,
            ammoItemId: msg.item.ammoItemId,
            gearKind: msg.item.gearKind,
            packQuantity: msg.item.packQuantity,
            armorCategory: msg.item.armorCategory,
            damage: msg.item.damage,
            properties: msg.item.properties,
            mastery: msg.item.mastery,
            acBase: msg.item.acBase,
            acAbilityId: msg.item.acAbilityId,
            acMaxBonus: msg.item.acMaxBonus,
            armorClass: msg.item.armorClass,
            strengthReq: msg.item.strengthReq,
            stealth: msg.item.stealth,
            weight: msg.item.weight,
            price: msg.item.price,
          });
        }
        player.ac = computePlayerAc(player, this.state.catalogs);
        this.syncPlayerEncumbrance(player);

        this.appendEvent({
          scope: 'private',
          targetPlayerId: player.id,
          title: 'Получен предмет',
          message: `В инвентарь добавлено: ${name} (×${qty})`,
          tone: 'reward',
        });

        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateInventoryItem': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const item = player.inventory.find((i) => i.id === msg.itemId);
        if (!item) return false;
        if (typeof msg.patch.name === 'string' && msg.patch.name.trim())
          item.name = msg.patch.name.trim();
        if (typeof msg.patch.quantity === 'number')
          item.quantity = Math.max(1, Math.round(msg.patch.quantity));
        if (typeof msg.patch.description === 'string') item.description = msg.patch.description;
        if (typeof msg.patch.equipped === 'boolean') item.equipped = msg.patch.equipped;
        if (msg.patch.category) item.category = msg.patch.category;
        if (typeof msg.patch.weight === 'string') item.weight = msg.patch.weight.trim();
        if (typeof msg.patch.reachFt === 'number') item.reachFt = msg.patch.reachFt;
        if (typeof msg.patch.rangeNormalFt === 'number') item.rangeNormalFt = msg.patch.rangeNormalFt;
        if (typeof msg.patch.rangeMaxFt === 'number') item.rangeMaxFt = msg.patch.rangeMaxFt;
        this.enforcePlayerAmmoAndContainerIntegrity(player);
        player.ac = computePlayerAc(player, this.state.catalogs);
        this.syncPlayerEncumbrance(player);
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:removeInventoryItem': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const before = player.inventory.length;
        player.inventory = player.inventory.filter((i) => i.id !== msg.itemId);
        if (player.inventory.length === before) return false;
        this.enforcePlayerAmmoAndContainerIntegrity(player);
        player.ac = computePlayerAc(player, this.state.catalogs);
        this.syncPlayerEncumbrance(player);
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:setScene': {
        const prevTurnTokenId = this.state.scene.activeTurnTokenId;
        this.state.scene = {
          ...this.state.scene,
          ...msg.patch,
        };
        if (
          'activeTurnTokenId' in msg.patch &&
          msg.patch.activeTurnTokenId !== prevTurnTokenId
        ) {
          for (const p of this.state.players) {
            if (p.spellcasting?.slotSpellCastThisTurn) {
              p.spellcasting = {
                ...normalizePlayerSpellcasting(p.spellcasting),
                slotSpellCastThisTurn: false,
              };
            }
          }
        }
        if (typeof msg.patch.locationName === 'string' && msg.patch.locationName.trim()) {
          const activeLoc = this.getLocationById(this.state.activeLocationId);
          activeLoc.name = msg.patch.locationName.trim();
          for (const p of this.state.players) {
            if (p.locationId === activeLoc.id) {
              p.locationName = activeLoc.name;
            }
          }
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:startInitiativeRoll': {
        const started = this.startInitiativeRollForActiveLocation();
        if (!started) return false;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:setInitiativeEntry': {
        const session = this.state.scene.initiativeSession;
        if (!session || !session.active) return false;
        const entry = session.entries.find((e) => e.tokenId === msg.tokenId);
        if (!entry) return false;
        if (msg.roll !== undefined) {
          entry.roll =
            typeof msg.roll === 'number' && Number.isFinite(msg.roll)
              ? clamp(Math.round(msg.roll), 1, 20)
              : null;
        }
        entry.total =
          typeof msg.total === 'number' && Number.isFinite(msg.total)
            ? clamp(Math.round(msg.total), -10, 60)
            : null;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:autoRollMonstersInitiative': {
        const session = this.state.scene.initiativeSession;
        if (!session || !session.active) return false;
        let rolledAny = false;
        for (const entry of session.entries) {
          if (entry.kind !== 'player') {
            const d20 = Math.floor(Math.random() * 20) + 1;
            entry.roll = d20;
            entry.total = d20 + entry.initiativeBonus;
            rolledAny = true;
          }
        }
        if (!rolledAny) return false;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:completeInitiativeRoll': {
        const session = this.state.scene.initiativeSession;
        if (!session || !session.active) return false;
        const activeLoc = this.getLocationById(this.state.activeLocationId);

        for (const entry of session.entries) {
          const finalTotal =
            typeof entry.total === 'number' && Number.isFinite(entry.total)
              ? clamp(Math.round(entry.total), -10, 60)
              : 10 + entry.initiativeBonus;
          if (entry.playerId) {
            const pl = this.state.players.find((p) => p.id === entry.playerId);
            if (pl) pl.initiative = finalTotal;
          } else {
            const tok = activeLoc.tokens.find((t) => t.id === entry.tokenId);
            if (tok) tok.initiative = finalTotal;
          }
        }

        this.syncActiveLocationView();

        const aliveCombatants = this.state.tokens
          .filter((t) => t.kind !== 'object' && t.combatStatus !== 'dead')
          .sort((a, b) => {
            const aInit = a.playerId
              ? this.state.players.find((p) => p.id === a.playerId)?.initiative ?? a.initiative ?? 0
              : a.initiative ?? 0;
            const bInit = b.playerId
              ? this.state.players.find((p) => p.id === b.playerId)?.initiative ?? b.initiative ?? 0
              : b.initiative ?? 0;
            return bInit - aInit;
          });

        const visibleAlive = aliveCombatants.filter((t) => t.visibleOnTv);
        const firstToken = visibleAlive[0] ?? aliveCombatants[0] ?? null;

        this.state.scene.initiativeSession = null;
        this.state.scene.mode = 'combat';
        this.state.scene.round = 1;
        this.state.scene.activeTurnTokenId = firstToken?.id ?? null;

        const orderSummary = aliveCombatants
          .slice(0, 8)
          .map((t) => {
            const val = t.playerId
              ? this.state.players.find((p) => p.id === t.playerId)?.initiative ?? t.initiative ?? 0
              : t.initiative ?? 0;
            return `${t.label} (${val})`;
          })
          .join(' → ');

        this.appendEvent({
          scope: 'public',
          title: 'Бой начался — порядок инициативы',
          message: orderSummary || 'Все участники определили инициативу.',
          tone: 'danger',
        });

        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:cancelInitiativeRoll': {
        if (!this.state.scene.initiativeSession) return false;
        this.state.scene.initiativeSession = null;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:resolveMonsterZeroHp': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const token = activeLoc.tokens.find((t) => t.id === msg.tokenId && t.kind === 'enemy');
        if (!token) return false;
        token.hp = 0;
        token.pendingZeroHpChoice = false;
        token.combatStatus = msg.outcome;
        const currentConds = Array.isArray(token.conditions) ? [...token.conditions] : [];
        if (msg.outcome === 'unconscious') {
          if (!currentConds.some((c) => c.trim().toLowerCase() === 'бессознательный')) {
            currentConds.push('Бессознательный');
          }
          token.conditions = currentConds;
          this.appendEvent({
            scope: 'public',
            title: `${token.label} без сознания`,
            message: `${token.label} падает без сознания (0 HP).`,
            tone: 'neutral',
          });
        } else {
          token.conditions = currentConds.filter(
            (c) => c.trim().toLowerCase() !== 'бессознательный'
          );
          this.appendEvent({
            scope: 'public',
            title: `${token.label} повержен`,
            message: `${token.label} погибает и выбывает из порядка ходов.`,
            tone: 'reward',
          });
        }

        this.syncActiveLocationView();

        // If the dead monster currently held the active turn, advance to the next alive combatant
        if (msg.outcome === 'dead' && this.state.scene.activeTurnTokenId === token.id) {
          const alivePool = this.state.tokens
            .filter((t) => t.kind !== 'object' && t.combatStatus !== 'dead' && t.visibleOnTv)
            .sort((a, b) => {
              const aInit = a.playerId
                ? this.state.players.find((p) => p.id === a.playerId)?.initiative ?? a.initiative ?? 0
                : a.initiative ?? 0;
              const bInit = b.playerId
                ? this.state.players.find((p) => p.id === b.playerId)?.initiative ?? b.initiative ?? 0
                : b.initiative ?? 0;
              return bInit - aInit;
            });
          this.state.scene.activeTurnTokenId = alivePool[0]?.id ?? null;
        }

        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:recordDeathSave': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const currentRound = this.state.scene.round || 1;
        const prev: DeathSavesState = player.deathSaves ?? {
          successes: 0,
          failures: 0,
          status: player.hp === 0 ? 'dying' : 'none',
        };

        if (msg.outcome === 'reset') {
          if (player.hp === 0) {
            player.deathSaves = { successes: 0, failures: 0, status: 'dying' };
            this.removeConditions(player, ['Стабилизирован']);
            this.addConditionsIfMissing(player, DYING_AUTO_CONDITIONS);
          } else {
            this.applyHeroReviveFromZeroHp(player);
          }
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        if (msg.outcome === 'nat20') {
          player.hp = Math.max(1, player.hp);
          this.applyHeroReviveFromZeroHp(player);
          this.appendEvent({
            scope: 'public',
            title: `${player.name} — Натуральная 20!`,
            message: `${player.name} восстанавливает 1 Хит и приходит в сознание (остаётся Опрокинутым).`,
            tone: 'reward',
          });
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        if (msg.outcome === 'stabilize') {
          player.hp = 0;
          player.deathSaves = {
            successes: 3,
            failures: prev.failures,
            status: 'stabilized',
            lastRollRound: prev.lastRollRound,
          };
          this.removeConditions(player, ['Умирающий']);
          this.addConditionsIfMissing(player, [
            'Стабилизирован',
            'Бессознательный',
            'Недееспособный',
            'Опрокинутый',
          ]);
          this.appendEvent({
            scope: 'public',
            title: `${player.name} стабилизирован`,
            message: `${player.name} стабилизирован (0 HP, без сознания). Спасброски от смерти больше не требуются.`,
            tone: 'reward',
          });
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        if (msg.outcome === 'success') {
          const nextSuccesses = Math.min(3, prev.successes + 1);
          if (nextSuccesses >= 3) {
            player.deathSaves = {
              successes: 3,
              failures: prev.failures,
              status: 'stabilized',
              lastRollRound: currentRound,
            };
            this.removeConditions(player, ['Умирающий']);
            this.addConditionsIfMissing(player, [
              'Стабилизирован',
              'Бессознательный',
              'Недееспособный',
              'Опрокинутый',
            ]);
            this.appendEvent({
              scope: 'public',
              title: `${player.name} стабилизирован (3/3)`,
              message: `${player.name} набрал 3 успешных спасброска от смерти и стабилизирован.`,
              tone: 'reward',
            });
          } else {
            player.deathSaves = {
              successes: nextSuccesses,
              failures: prev.failures,
              status: 'dying',
              lastRollRound: currentRound,
            };
            this.removeConditions(player, ['Стабилизирован']);
            this.addConditionsIfMissing(player, DYING_AUTO_CONDITIONS);
            this.appendEvent({
              scope: 'public',
              title: `Спасбросок от смерти: ${player.name}`,
              message: `Успех (${nextSuccesses}/3 успехов, ${prev.failures}/3 провалов).`,
              tone: 'neutral',
            });
          }
          this.syncActiveLocationView();
          this.bumpVersion();
          this.scheduleSave();
          return true;
        }

        // Failure / Nat 1 / Damage while at 0 HP
        const isDamage = msg.outcome === 'damage_1' || msg.outcome === 'damage_2';
        const failDelta = msg.outcome === 'nat1' || msg.outcome === 'damage_2' ? 2 : 1;
        const baseSuccesses = prev.status === 'stabilized' && isDamage ? 0 : prev.successes;
        const nextFailures = Math.min(3, prev.failures + failDelta);

        if (nextFailures >= 3) {
          player.hp = 0;
          player.deathSaves = {
            successes: baseSuccesses,
            failures: 3,
            status: 'dead',
            lastRollRound: isDamage ? prev.lastRollRound : currentRound,
          };
          this.removeConditions(player, ['Умирающий', 'Стабилизирован']);
          this.appendEvent({
            scope: 'public',
            title: `${player.name} погиб`,
            message: `${player.name} получил 3 провала спасбросков от смерти и погиб.`,
            tone: 'danger',
          });
          this.syncActiveLocationView();
          this.advanceActiveTurnIfDead(`token-player-${player.id}`);
        } else {
          player.hp = 0;
          player.deathSaves = {
            successes: baseSuccesses,
            failures: nextFailures,
            status: 'dying',
            lastRollRound: isDamage ? prev.lastRollRound : currentRound,
          };
          this.removeConditions(player, ['Стабилизирован']);
          this.addConditionsIfMissing(player, DYING_AUTO_CONDITIONS);
          const reason =
            msg.outcome === 'nat1'
              ? 'Натуральная 1 (+2 провала)'
              : msg.outcome === 'damage_2'
                ? 'Критический урон при 0 HP (+2 провала)'
                : msg.outcome === 'damage_1'
                  ? 'Урон при 0 HP (+1 провал)'
                  : 'Провал (+1 провал)';
          this.appendEvent({
            scope: 'public',
            title: `Спасбросок от смерти: ${player.name}`,
            message: `${reason} — ${baseSuccesses}/3 успехов, ${nextFailures}/3 провалов.`,
            tone: 'danger',
          });
          this.syncActiveLocationView();
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateGameClock': {
        const now = Date.now();
        const currentTotal = computeCurrentGameMinutes(this.state.gameClock, now);
        let nextTotal = currentTotal;

        const currentDay = Math.floor(Math.floor(currentTotal) / 1440) + 1;
        const currentMinuteOfDay = ((Math.floor(currentTotal) % 1440) + 1440) % 1440;

        if (typeof msg.setDay === 'number' || typeof msg.setMinuteOfDay === 'number') {
          const targetDay =
            typeof msg.setDay === 'number' && Number.isFinite(msg.setDay)
              ? Math.max(1, Math.floor(msg.setDay))
              : currentDay;
          const targetMod =
            typeof msg.setMinuteOfDay === 'number' && Number.isFinite(msg.setMinuteOfDay)
              ? clamp(Math.floor(msg.setMinuteOfDay), 0, 1439)
              : currentMinuteOfDay;
          nextTotal = (targetDay - 1) * 1440 + targetMod;
        }

        if (typeof msg.addMinutes === 'number' && Number.isFinite(msg.addMinutes)) {
          nextTotal = Math.max(0, nextTotal + msg.addMinutes);
        }

        const nextScale =
          typeof msg.timeScale === 'number' && Number.isFinite(msg.timeScale) && msg.timeScale >= 0
            ? clamp(msg.timeScale, 0, 120)
            : this.state.gameClock.timeScale;

        this.state.gameClock = {
          anchorGameMinutes: nextTotal,
          anchorRealMs: now,
          timeScale: nextScale,
          paused: typeof msg.paused === 'boolean' ? msg.paused : this.state.gameClock.paused,
        };
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:setTokenConditions': {
        const activeLoc = this.getLocationById(this.state.activeLocationId);
        const token = activeLoc.tokens.find((t) => t.id === msg.tokenId);
        if (!token) return false;
        token.conditions = Array.from(
          new Set((msg.conditions || []).map((c) => c.trim()).filter(Boolean))
        );
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:triggerEvent': {
        const title = msg.title.trim();
        const message = msg.message.trim();
        if (!title && !message) return false;
        const now = Date.now();
        this.appendEvent({
          scope: msg.scope,
          targetPlayerId: msg.targetPlayerId,
          title: title || 'Игровое событие',
          message,
          tone: msg.tone || 'neutral',
        });
        if (msg.scope === 'public' && msg.showBannerOnTv !== false) {
          this.state.scene.activeEvent = {
            id: makeId('banner'),
            title: title || 'Событие',
            description: message,
            tone: msg.tone || 'neutral',
            timestamp: now,
          };
        }
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:clearBanner': {
        if (!this.state.scene.activeEvent) return false;
        this.state.scene.activeEvent = null;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:updateMap': {
        const targetLoc = this.getLocationById(msg.locationId || this.state.activeLocationId);
        const nextCols =
          typeof msg.patch.cols === 'number'
            ? clamp(Math.round(msg.patch.cols), 6, 32)
            : targetLoc.map.cols;
        const nextRows =
          typeof msg.patch.rows === 'number'
            ? clamp(Math.round(msg.patch.rows), 4, 24)
            : targetLoc.map.rows;
        targetLoc.map = {
          ...targetLoc.map,
          ...msg.patch,
          cols: nextCols,
          rows: nextRows,
          lighting: normalizeMapLighting(msg.patch.lighting ?? targetLoc.map.lighting, 'bright'),
        };
        targetLoc.tokens = targetLoc.tokens.map((t) => ({
          ...t,
          x: clamp(t.x, 0, Math.max(0, nextCols - t.size)),
          y: clamp(t.y, 0, Math.max(0, nextRows - t.size)),
        }));
        for (const p of this.state.players) {
          if (p.locationId === targetLoc.id) {
            p.posX = clamp(p.posX, 0, Math.max(0, nextCols - 1));
            p.posY = clamp(p.posY, 0, Math.max(0, nextRows - 1));
          }
        }
        this.syncActiveLocationView();
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:upsertCatalogItem': {
        let shouldRecomputeInit = false;
        if (msg.catalog === 'abilities') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('ab'),
            name: cleanName,
            shortName: (msg.item.shortName || cleanName.slice(0, 3)).trim().toUpperCase(),
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.abilities;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'abilityModifiers') {
          const rawMin = clamp(Math.round(Number(msg.item.minScore) || 1), 1, 30);
          const rawMax = clamp(Math.round(Number(msg.item.maxScore) || rawMin), 1, 30);
          const minScore = Math.min(rawMin, rawMax);
          const maxScore = Math.max(rawMin, rawMax);
          const modifier = clamp(Math.round(Number(msg.item.modifier) || 0), -10, 15);
          const normalized = {
            id: msg.item.id || makeId('mod'),
            minScore,
            maxScore,
            modifier,
          };
          const list = this.state.catalogs.abilityModifiers;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
          this.state.catalogs.abilityModifiers = sortAbilityModifiers(list);
          shouldRecomputeInit = true;
        } else if (msg.catalog === 'classes') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const validAbilityIds = new Set(this.state.catalogs.abilities.map((a) => a.id));
          const validSkillIds = new Set(this.state.catalogs.skills.map((s) => s.id));
          const validProfIds = new Set(this.state.catalogs.proficiencies.map((p) => p.id));
          const existingCls = msg.item.id
            ? this.state.catalogs.classes.find((x) => x.id === msg.item.id)
            : undefined;
          const hitDie =
            typeof msg.item.hitDie === 'number' && Number.isFinite(msg.item.hitDie) && msg.item.hitDie >= 4
              ? clamp(Math.round(msg.item.hitDie), 4, 20)
              : existingCls?.hitDie ?? 8;
          const pbArr =
            Array.isArray(msg.item.proficiencyBonusByLevel) &&
            msg.item.proficiencyBonusByLevel.length === 20
              ? msg.item.proficiencyBonusByLevel.map((v) => clamp(Math.round(Number(v) || 2), 1, 12))
              : existingCls?.proficiencyBonusByLevel ?? [
                  2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6,
                ];
          const normalizedResources = Array.isArray(msg.item.classResources)
            ? msg.item.classResources
                .filter((r) => r && r.name && r.name.trim())
                .map((r) => ({
                  id: r.id || makeId('cres'),
                  name: r.name.trim(),
                  values: Array.from({ length: 20 }, (_, i) =>
                    String(r.values?.[i] ?? '—').trim() || '—'
                  ),
                }))
            : existingCls?.classResources ?? [];

          const normalized = {
            id: msg.item.id || makeId('cls'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
            hitDie,
            hpPerLevelHint:
              (msg.item.hpPerLevelHint || '').trim() ||
              `1к${hitDie} (или ${Math.floor(hitDie / 2) + 1}) + ваш модификатор Телосложения (суммарно минимум 1)`,
            proficiencyBonusByLevel: pbArr,
            classResources: normalizedResources,
            savingThrowAbilityIds: Array.isArray(msg.item.savingThrowAbilityIds)
              ? Array.from(new Set(msg.item.savingThrowAbilityIds)).filter((id) =>
                  validAbilityIds.has(id)
                )
              : [],
            skillChoiceCount: clamp(Math.round(Number(msg.item.skillChoiceCount ?? 2)), 0, 18),
            anySkillAllowed: Boolean(msg.item.anySkillAllowed),
            allowedSkillIds: Array.isArray(msg.item.allowedSkillIds)
              ? Array.from(new Set(msg.item.allowedSkillIds)).filter((id) => validSkillIds.has(id))
              : [],
            weaponProficiencyIds: Array.isArray(msg.item.weaponProficiencyIds)
              ? Array.from(new Set(msg.item.weaponProficiencyIds)).filter((id) =>
                  validProfIds.has(id)
                )
              : [],
            weaponProficiencyNote: (msg.item.weaponProficiencyNote || '').trim() || undefined,
            armorProficiencyIds: Array.isArray(msg.item.armorProficiencyIds)
              ? Array.from(new Set(msg.item.armorProficiencyIds)).filter((id) =>
                  validProfIds.has(id)
                )
              : [],
          };
          const list = this.state.catalogs.classes;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'subclasses') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const fallbackClass = this.state.catalogs.classes[0]?.id ?? '';
          const normalized = {
            id: msg.item.id || makeId('sub'),
            classId: msg.item.classId || fallbackClass,
            name: cleanName,
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.subclasses;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'classFeatures') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const fallbackClass = this.state.catalogs.classes[0]?.id ?? '';
          const existing = msg.item.id
            ? this.state.catalogs.classFeatures.find((x) => x.id === msg.item.id)
            : undefined;
          const normalized = {
            id: msg.item.id || makeId('cfeat'),
            classId: msg.item.classId || fallbackClass,
            level: clamp(Math.round(Number(msg.item.level) || 1), 1, 20),
            name: cleanName,
            description: (msg.item.description || '').trim(),
            automatedSummary:
              msg.item.automatedSummary ??
              existing?.automatedSummary ??
              AUTOMATED_CLASS_FEATURE_SUMMARIES[msg.item.id],
          };
          const list = this.state.catalogs.classFeatures;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'subclassFeatures') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const subRef = this.state.catalogs.subclasses.find((s) => s.id === msg.item.subclassId);
          if (!subRef) return false;
          const existing = msg.item.id
            ? this.state.catalogs.subclassFeatures.find((x) => x.id === msg.item.id)
            : undefined;
          const normalized = {
            id: msg.item.id || makeId('scfeat'),
            classId: subRef.classId,
            subclassId: subRef.id,
            level: clamp(Math.round(Number(msg.item.level) || 3), 1, 20),
            name: cleanName,
            description: (msg.item.description || '').trim(),
            automatedSummary:
              msg.item.automatedSummary ??
              existing?.automatedSummary ??
              AUTOMATED_SUBCLASS_FEATURE_SUMMARIES[msg.item.id],
          };
          const list = this.state.catalogs.subclassFeatures;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'backgrounds') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const validAbilityIds = new Set(this.state.catalogs.abilities.map((a) => a.id));
          const validSkillIds = new Set(this.state.catalogs.skills.map((s) => s.id));
          const validFeatIds = new Set(this.state.catalogs.feats.map((f) => f.id));
          const normalized = {
            id: msg.item.id || makeId('bg'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
            abilityIds: Array.isArray(msg.item.abilityIds)
              ? Array.from(new Set(msg.item.abilityIds))
                  .filter((id) => validAbilityIds.has(id))
                  .slice(0, 3)
              : [],
            featId:
              msg.item.featId && validFeatIds.has(msg.item.featId) ? msg.item.featId : null,
            skillIds: Array.isArray(msg.item.skillIds)
              ? Array.from(new Set(msg.item.skillIds)).filter((id) => validSkillIds.has(id))
              : [],
          };
          const list = this.state.catalogs.backgrounds;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'feats') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const validCategories: FeatCategory[] = [
            'origin',
            'general',
            'fighting_style',
            'epic_boon',
            'dragonmark',
            'dark_gift',
          ];
          const category: FeatCategory =
            msg.item.category && validCategories.includes(msg.item.category)
              ? msg.item.category
              : 'general';
          const rawDesc = (msg.item.description || '').trim();
          const dmDesc = (msg.item.dmDescription || '').trim() || undefined;
          const playerDesc =
            (msg.item.playerDescription || '').trim() ||
            (dmDesc ? buildPlayerSafeFeatureText(dmDesc) : undefined);
          const list = this.state.catalogs.feats;
          const existing = msg.item.id ? list.find((x) => x.id === msg.item.id) : undefined;
          const normalized = {
            ...existing,
            id: msg.item.id || makeId('feat'),
            name: cleanName,
            nameEn: (msg.item.nameEn || '').trim() || existing?.nameEn,
            category,
            sourceName: (msg.item.sourceName || '').trim() || existing?.sourceName,
            prerequisite: (msg.item.prerequisite || '').trim() || undefined,
            minLevel:
              typeof msg.item.minLevel === 'number' && Number.isFinite(msg.item.minLevel)
                ? clamp(Math.floor(msg.item.minLevel), 1, 20)
                : undefined,
            repeatable:
              typeof msg.item.repeatable === 'boolean'
                ? msg.item.repeatable
                : existing?.repeatable,
            description: rawDesc,
            dmDescription: dmDesc,
            playerDescription: playerDesc,
            saveAbilityId: (msg.item.saveAbilityId || '').trim() || undefined,
            automatedSummary:
              msg.item.automatedSummary !== undefined
                ? msg.item.automatedSummary
                : existing?.automatedSummary ?? AUTOMATED_FEAT_SUMMARIES[msg.item.id || ''],
          };
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'featureOptions') {
          const cleanName = (msg.item.name || '').trim();
          if (!cleanName) return false;
          const validKinds: FeatureOptionKind[] = [
            'invocation',
            'metamagic',
            'maneuver',
            'artificer_plan',
            'class_choice',
            'cunning_strike',
            'brutal_strike',
          ];
          const kind: FeatureOptionKind =
            msg.item.kind && validKinds.includes(msg.item.kind) ? msg.item.kind : 'class_choice';
          const validActionTypes: FeatureActionType[] = [
            'action',
            'bonus',
            'reaction',
            'passive',
            'special',
            'free',
          ];
          const rawDesc = (msg.item.description || '').trim();
          const dmDesc = (msg.item.dmDescription || '').trim() || undefined;
          const playerDesc =
            (msg.item.playerDescription || '').trim() ||
            buildPlayerSafeFeatureText(dmDesc || rawDesc);
          const list = this.state.catalogs.featureOptions;
          const existing = msg.item.id ? list.find((x) => x.id === msg.item.id) : undefined;
          const normalized = {
            ...existing,
            id: msg.item.id || makeId('fopt'),
            kind,
            classId: (msg.item.classId || '').trim() || undefined,
            subclassId: (msg.item.subclassId || '').trim() || undefined,
            groupKey: (msg.item.groupKey || '').trim() || undefined,
            name: cleanName,
            nameEn: (msg.item.nameEn || '').trim() || undefined,
            sourceName: (msg.item.sourceName || '').trim() || undefined,
            minLevel:
              typeof msg.item.minLevel === 'number' && Number.isFinite(msg.item.minLevel)
                ? clamp(Math.floor(msg.item.minLevel), 1, 20)
                : undefined,
            prerequisite: (msg.item.prerequisite || '').trim() || undefined,
            resourceKey: (msg.item.resourceKey || '').trim() || undefined,
            resourceCost:
              typeof msg.item.resourceCost === 'number' && Number.isFinite(msg.item.resourceCost)
                ? Math.max(0, Math.floor(msg.item.resourceCost))
                : undefined,
            resourceCostLabel: (msg.item.resourceCostLabel || '').trim() || undefined,
            actionType:
              msg.item.actionType && validActionTypes.includes(msg.item.actionType)
                ? msg.item.actionType
                : undefined,
            saveAbilityId: (msg.item.saveAbilityId || '').trim() || undefined,
            description: rawDesc,
            dmDescription: dmDesc,
            playerDescription: playerDesc,
          };
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'species') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('sp'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.species;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'levels') {
          const levelNum = Math.max(1, Math.round(Number(msg.item.level) || 1));
          const minXp = Math.max(0, Math.floor(Number(msg.item.minXp) || 0));
          const normalized = {
            id: msg.item.id || makeId('lvl'),
            level: levelNum,
            minXp,
          };
          const list = this.state.catalogs.levels;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
          this.state.catalogs.levels = sortLevels(list);
        } else if (msg.catalog === 'skills') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const fallbackAbility = this.state.catalogs.abilities[0]?.id ?? '';
          const normalized = {
            id: msg.item.id || makeId('skl'),
            name: cleanName,
            abilityId: msg.item.abilityId || fallbackAbility,
            usageExample: (msg.item.usageExample || '').trim(),
          };
          const list = this.state.catalogs.skills;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'proficiencies') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('prof'),
            name: cleanName,
            category: msg.item.category || 'other',
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.proficiencies;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'visions') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('vis'),
            name: cleanName,
            behavior: normalizeVisionBehavior(msg.item.behavior),
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.visions;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'conditions') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const existing = msg.item.id
            ? this.state.catalogs.conditions.find((x) => x.id === msg.item.id)
            : undefined;
          const normalized = {
            id: msg.item.id || makeId('cond'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
            automationKey: msg.item.automationKey ?? existing?.automationKey,
            automatedSummary: msg.item.automatedSummary ?? existing?.automatedSummary,
          };
          const list = this.state.catalogs.conditions;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'weaponProperties') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('prop'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.weaponProperties;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'weaponMasteries') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const normalized = {
            id: msg.item.id || makeId('mst'),
            name: cleanName,
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.weaponMasteries;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'gearItems') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const validKinds: GearItemKind[] = [
            'ammunition',
            'container',
            'spellbook',
            'spellcasting_focus',
            'material_component',
            'equipment',
          ];
          const kind: GearItemKind = validKinds.includes(msg.item.kind)
            ? msg.item.kind
            : 'equipment';
          const validFocusTypes: SpellcastingFocusType[] = [
            'arcane',
            'holy_symbol',
            'druidic',
            'instrument',
            'artisan_tools',
          ];
          const focusType: SpellcastingFocusType | null =
            kind === 'spellcasting_focus' &&
            msg.item.focusType &&
            validFocusTypes.includes(msg.item.focusType)
              ? msg.item.focusType
              : null;
          const costGp =
            typeof msg.item.costGp === 'number' && Number.isFinite(msg.item.costGp) && msg.item.costGp > 0
              ? msg.item.costGp
              : null;
          const normalized = {
            id: msg.item.id || makeId('gear'),
            name: cleanName,
            kind,
            price: (msg.item.price || '').trim(),
            weight: (msg.item.weight || '').trim(),
            packQuantity:
              kind === 'ammunition'
                ? clamp(Math.round(Number(msg.item.packQuantity) || 20), 1, 1000)
                : undefined,
            containerId:
              kind === 'ammunition' && msg.item.containerId ? String(msg.item.containerId) : null,
            compatibleWeaponIds:
              kind === 'ammunition' && Array.isArray(msg.item.compatibleWeaponIds)
                ? Array.from(new Set(msg.item.compatibleWeaponIds.filter(Boolean)))
                : undefined,
            capacity:
              kind === 'container'
                ? clamp(Math.round(Number(msg.item.capacity) || 20), 1, 10000)
                : undefined,
            storedAmmoId:
              kind === 'container' && msg.item.storedAmmoId ? String(msg.item.storedAmmoId) : null,
            focusType,
            costGp: kind === 'material_component' ? costGp : undefined,
            consumedOnCast:
              kind === 'material_component' ? Boolean(msg.item.consumedOnCast) : undefined,
            description: (msg.item.description || '').trim(),
          };
          const list = this.state.catalogs.gearItems;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'spells') {
          const cleanName = (msg.item.name || '').trim();
          if (!cleanName) return false;
          const id = msg.item.id || makeId('spell');
          const dmDescription = (msg.item.dmDescription || '').trim();
          const rawPlayerDesc = (msg.item.playerDescription || '').trim();
          const playerDescription = rawPlayerDesc || buildPlayerSafeSpellDescription(dmDescription);
          const validCastKinds: SpellCastingTimeKind[] = [
            'action',
            'bonus',
            'reaction',
            'minute',
            'hour',
            'special',
          ];
          const validRangeKinds: SpellRangeKind[] = [
            'self',
            'touch',
            'feet',
            'mile',
            'sight',
            'unlimited',
            'special',
          ];
          const validAoeShapes: SpellAoeShape[] = [
            'sphere',
            'cone',
            'cube',
            'line',
            'cylinder',
            'emanation',
          ];
          const validResKinds: SpellResolutionKind[] = [
            'none',
            'melee_attack',
            'ranged_attack',
            'save',
          ];
          const normalized: SpellRef = {
            id,
            sourceUrl: (msg.item.sourceUrl || '').trim() || undefined,
            sourceName: (msg.item.sourceName || '').trim() || undefined,
            name: cleanName,
            nameEn: (msg.item.nameEn || '').trim() || undefined,
            level: clamp(Math.round(Number(msg.item.level) || 0), 0, 9),
            school: (msg.item.school || 'Воплощение').trim(),
            castingTimeKind: validCastKinds.includes(msg.item.castingTimeKind)
              ? msg.item.castingTimeKind
              : 'action',
            castingTimeText: (msg.item.castingTimeText || 'Действие').trim(),
            ritual: Boolean(msg.item.ritual),
            rangeKind: validRangeKinds.includes(msg.item.rangeKind)
              ? msg.item.rangeKind
              : 'feet',
            rangeFt:
              typeof msg.item.rangeFt === 'number' && Number.isFinite(msg.item.rangeFt)
                ? Math.max(0, Math.round(msg.item.rangeFt))
                : null,
            rangeText: (msg.item.rangeText || '').trim() || 'На себя',
            aoeShape:
              msg.item.aoeShape && validAoeShapes.includes(msg.item.aoeShape)
                ? msg.item.aoeShape
                : null,
            aoeSizeFt:
              msg.item.aoeShape &&
              typeof msg.item.aoeSizeFt === 'number' &&
              Number.isFinite(msg.item.aoeSizeFt) &&
              msg.item.aoeSizeFt > 0
                ? Math.round(msg.item.aoeSizeFt)
                : null,
            aoeWidthFt:
              msg.item.aoeShape === 'line' &&
              typeof msg.item.aoeWidthFt === 'number' &&
              Number.isFinite(msg.item.aoeWidthFt) &&
              msg.item.aoeWidthFt > 0
                ? Math.round(msg.item.aoeWidthFt)
                : null,
            componentV: Boolean(msg.item.componentV),
            componentS: Boolean(msg.item.componentS),
            componentM: Boolean(msg.item.componentM),
            materialText: msg.item.componentM ? (msg.item.materialText || '').trim() || undefined : undefined,
            materialComponents:
              msg.item.componentM && Array.isArray(msg.item.materialComponents)
                ? msg.item.materialComponents
                    .filter((mc) => mc && typeof mc.name === 'string' && mc.name.trim())
                    .map((mc, i) => ({
                      id: mc.id || `${id}-mat-${i + 1}`,
                      name: mc.name.trim(),
                      costGp:
                        typeof mc.costGp === 'number' && Number.isFinite(mc.costGp) && mc.costGp > 0
                          ? mc.costGp
                          : null,
                      consumed: Boolean(mc.consumed),
                    }))
                : undefined,
            durationText: (msg.item.durationText || 'Мгновенная').trim(),
            concentration: Boolean(msg.item.concentration),
            classIds: Array.isArray(msg.item.classIds)
              ? Array.from(new Set(msg.item.classIds.filter(Boolean)))
              : [],
            subclassIds: Array.isArray(msg.item.subclassIds)
              ? Array.from(new Set(msg.item.subclassIds.filter(Boolean)))
              : undefined,
            subclassLabels: Array.isArray(msg.item.subclassLabels)
              ? msg.item.subclassLabels.filter(Boolean)
              : undefined,
            resolutionKind: validResKinds.includes(msg.item.resolutionKind)
              ? msg.item.resolutionKind
              : 'none',
            saveAbilityId: msg.item.saveAbilityId ? String(msg.item.saveAbilityId) : null,
            damageDice: (msg.item.damageDice || '').trim() || undefined,
            damageType: (msg.item.damageType || '').trim() || undefined,
            isHealing: Boolean(msg.item.isHealing) || undefined,
            upcastText: (msg.item.upcastText || '').trim() || undefined,
            upcastDicePerSlot: (msg.item.upcastDicePerSlot || '').trim() || undefined,
            cantripScalingText: (msg.item.cantripScalingText || '').trim() || undefined,
            playerDescription,
            dmDescription,
          };
          const list = this.state.catalogs.spells;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
          list.sort((a, b) =>
            a.level !== b.level ? a.level - b.level : a.name.localeCompare(b.name, 'ru')
          );
        } else if (msg.catalog === 'weapons') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const rangeType = msg.item.rangeType === 'ranged' ? ('ranged' as const) : ('melee' as const);
          const validPropIds = new Set(this.state.catalogs.weaponProperties.map((p) => p.id));
          const propertyIds = Array.isArray(msg.item.propertyIds)
            ? Array.from(new Set(msg.item.propertyIds.filter((id) => validPropIds.has(id))))
            : inferWeaponPropertyIdsFromText(msg.item.properties);
          const inferred = inferWeaponReachRange(rangeType, msg.item.properties);
          const baseReachFt =
            rangeType === 'melee'
              ? clamp(
                  Math.round(
                    typeof msg.item.reachFt === 'number' &&
                      Number.isFinite(msg.item.reachFt) &&
                      msg.item.reachFt >= 0
                      ? msg.item.reachFt
                      : inferred.reachFt ?? 5
                  ),
                  0,
                  100
                )
              : undefined;
          const reachFt =
            rangeType === 'melee' && baseReachFt !== undefined
              ? propertyIds.includes('prop-reach') && baseReachFt < 10
                ? baseReachFt + 5
                : baseReachFt
              : undefined;
          const rangeNormalFt =
            rangeType === 'ranged'
              ? clamp(
                  Math.round(
                    typeof msg.item.rangeNormalFt === 'number' &&
                      Number.isFinite(msg.item.rangeNormalFt) &&
                      msg.item.rangeNormalFt >= 0
                      ? msg.item.rangeNormalFt
                      : inferred.rangeNormalFt ?? 80
                  ),
                  0,
                  2000
                )
              : undefined;
          const rangeMaxFt =
            rangeType === 'ranged'
              ? clamp(
                  Math.max(
                    rangeNormalFt ?? 0,
                    Math.round(
                      typeof msg.item.rangeMaxFt === 'number' &&
                        Number.isFinite(msg.item.rangeMaxFt) &&
                        msg.item.rangeMaxFt >= 0
                        ? msg.item.rangeMaxFt
                        : inferred.rangeMaxFt ?? (rangeNormalFt ?? 80) * 4
                    )
                  ),
                  0,
                  4000
                )
              : undefined;
          const versatileDamage = propertyIds.includes('prop-versatile')
            ? (msg.item.versatileDamage || '').trim() || undefined
            : undefined;
          const thrownNormalFt = propertyIds.includes('prop-thrown')
            ? clamp(Math.round(Number(msg.item.thrownNormalFt) || 20), 5, 1000)
            : undefined;
          const thrownMaxFt = propertyIds.includes('prop-thrown')
            ? clamp(
                Math.max(thrownNormalFt ?? 20, Math.round(Number(msg.item.thrownMaxFt) || 60)),
                5,
                2000
              )
            : undefined;
          const masteryRef = msg.item.masteryId
            ? this.state.catalogs.weaponMasteries.find((m) => m.id === msg.item.masteryId) ?? null
            : null;
          const ammoItemId = propertyIds.includes('prop-ammunition')
            ? msg.item.ammoItemId || null
            : null;
          const summaryProps =
            propertyIds.length > 0
              ? formatWeaponPropertiesSummary(
                  {
                    propertyIds,
                    properties: (msg.item.properties || '').trim(),
                    versatileDamage,
                    rangeType,
                    rangeNormalFt,
                    rangeMaxFt,
                    thrownNormalFt,
                    thrownMaxFt,
                  },
                  this.state.catalogs
                )
              : (msg.item.properties || '').trim();

          const normalized = {
            id: msg.item.id || makeId('wpn'),
            category: msg.item.category === 'martial' ? ('martial' as const) : ('simple' as const),
            rangeType,
            name: cleanName,
            damage: (msg.item.damage || '').trim(),
            versatileDamage,
            reachFt,
            rangeNormalFt,
            rangeMaxFt,
            thrownNormalFt,
            thrownMaxFt,
            propertyIds,
            properties: summaryProps,
            masteryId: masteryRef?.id ?? null,
            mastery: masteryRef?.name ?? (msg.item.mastery || '').trim(),
            ammoItemId,
            weight: (msg.item.weight || '').trim(),
            price: (msg.item.price || '').trim(),
          };
          const list = this.state.catalogs.weapons;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'armors') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const cat: ArmorCategory =
            msg.item.category === 'shield'
              ? 'shield'
              : msg.item.category === 'heavy'
                ? 'heavy'
                : msg.item.category === 'medium'
                  ? 'medium'
                  : 'light';
          const acBase = clamp(Math.round(Number(msg.item.acBase) || (cat === 'shield' ? 2 : 10)), 0, 30);
          const acAbilityId = msg.item.acAbilityId ? String(msg.item.acAbilityId) : null;
          const acMaxBonus =
            acAbilityId && typeof msg.item.acMaxBonus === 'number' && Number.isFinite(msg.item.acMaxBonus)
              ? clamp(Math.round(msg.item.acMaxBonus), 0, 20)
              : null;
          const armorClass = formatArmorClassFormula(
            { category: cat, acBase, acAbilityId, acMaxBonus },
            this.state.catalogs.abilities
          );
          const normalized = {
            id: msg.item.id || makeId('arm'),
            category: cat,
            name: cleanName,
            acBase,
            acAbilityId,
            acMaxBonus,
            armorClass,
            strengthReq: (msg.item.strengthReq || '—').trim() || '—',
            stealth: (msg.item.stealth || '—').trim() || '—',
            weight: (msg.item.weight || '').trim(),
            price: (msg.item.price || '').trim(),
          };
          const list = this.state.catalogs.armors;
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else if (msg.catalog === 'monsters') {
          const cleanName = msg.item.name.trim();
          if (!cleanName) return false;
          const builtAbilities = buildDefaultAbilities(this.state.catalogs, msg.item.abilities);
          const normalizedTraits = Array.isArray(msg.item.traits)
            ? msg.item.traits
                .filter((tr) => tr && tr.name && tr.name.trim())
                .map((tr) => ({
                  id: tr.id || makeId('trt'),
                  name: tr.name.trim(),
                  description: (tr.description || '').trim(),
                }))
            : [];
          const normalizedActions = Array.isArray(msg.item.actions)
            ? msg.item.actions
                .filter((act) => act && act.name && act.name.trim())
                .map((act) => {
                  const attackType =
                    act.attackType === 'melee' || act.attackType === 'ranged'
                      ? act.attackType
                      : null;
                  const reachFt =
                    attackType === 'melee' &&
                    typeof act.reachFt === 'number' &&
                    Number.isFinite(act.reachFt) &&
                    act.reachFt >= 0
                      ? clamp(Math.round(act.reachFt), 0, 200)
                      : null;
                  const rangeNormalFt =
                    attackType === 'ranged' &&
                    typeof act.rangeNormalFt === 'number' &&
                    Number.isFinite(act.rangeNormalFt) &&
                    act.rangeNormalFt >= 0
                      ? clamp(Math.round(act.rangeNormalFt), 0, 2000)
                      : null;
                  const rangeMaxFt =
                    attackType === 'ranged' &&
                    typeof act.rangeMaxFt === 'number' &&
                    Number.isFinite(act.rangeMaxFt) &&
                    act.rangeMaxFt >= 0
                      ? clamp(Math.max(rangeNormalFt ?? 0, Math.round(act.rangeMaxFt)), 0, 4000)
                      : null;
                  return {
                    id: act.id || makeId('act'),
                    name: act.name.trim(),
                    description: (act.description || '').trim(),
                    attackType,
                    reachFt,
                    rangeNormalFt,
                    rangeMaxFt,
                  };
                })
            : [];
          const list = this.state.catalogs.monsters;
          const existingMonster = msg.item.id ? list.find((x) => x.id === msg.item.id) : undefined;
          const portraitUrl =
            msg.item.portraitUrl !== undefined
              ? msg.item.portraitUrl
              : existingMonster?.portraitUrl ?? null;
          const validVisionIds = new Set(this.state.catalogs.visions.map((v) => v.id));
          const normalized = {
            id: msg.item.id || makeId('mon'),
            name: cleanName,
            ac: clamp(Math.round(Number(msg.item.ac) || 10), 1, 40),
            maxHp: Math.max(1, Math.round(Number(msg.item.maxHp) || 1)),
            hpFormula: (msg.item.hpFormula || '').trim() || undefined,
            initiative: clamp(
              Math.round(
                typeof msg.item.initiative === 'number' && Number.isFinite(msg.item.initiative)
                  ? msg.item.initiative
                  : computePlayerInitiative(builtAbilities, this.state.catalogs)
              ),
              -10,
              50
            ),
            speed: clamp(Math.round(Number(msg.item.speed) || 30), 0, 300),
            abilities: builtAbilities,
            proficientSkillIds: Array.from(
              new Set([
                ...(Array.isArray(msg.item.proficientSkillIds) ? msg.item.proficientSkillIds : []),
                ...(Array.isArray(msg.item.expertiseSkillIds) ? msg.item.expertiseSkillIds : []),
              ])
            ),
            expertiseSkillIds: Array.isArray(msg.item.expertiseSkillIds)
              ? Array.from(new Set(msg.item.expertiseSkillIds))
              : [],
            immunities: (msg.item.immunities || '').trim() || undefined,
            resistances: (msg.item.resistances || '').trim() || undefined,
            senses: (msg.item.senses || '').trim() || undefined,
            visions: normalizeEntityVisions(msg.item.visions, validVisionIds),
            traits: normalizedTraits,
            xpReward: Math.max(0, Math.floor(Number(msg.item.xpReward) || 0)),
            actions: normalizedActions,
            portraitUrl,
          };
          const idx = list.findIndex((x) => x.id === normalized.id);
          if (idx >= 0) list[idx] = normalized;
          else list.push(normalized);
        } else {
          return false;
        }

        this.syncPlayersDerivedFields(shouldRecomputeInit);
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:deleteCatalogItem': {
        const key: CatalogKey = msg.catalog;
        const list = this.state.catalogs[key] as Array<{ id: string }>;
        if (!Array.isArray(list)) return false;
        const before = list.length;
        const next = list.filter((item) => item.id !== msg.itemId);
        if (next.length === before) return false;

        (this.state.catalogs as unknown as Record<string, unknown>)[key] = next;

        if (key === 'abilities') {
          const fallbackAbility = this.state.catalogs.abilities[0]?.id ?? '';
          for (const skill of this.state.catalogs.skills) {
            if (skill.abilityId === msg.itemId) skill.abilityId = fallbackAbility;
          }
          for (const p of this.state.players) {
            delete p.abilities[msg.itemId];
          }
          for (const req of this.state.creationRequests) {
            delete req.draft.abilities[msg.itemId];
          }
        } else if (key === 'skills') {
          for (const p of this.state.players) {
            p.proficientSkillIds = p.proficientSkillIds.filter((id) => id !== msg.itemId);
            p.expertiseSkillIds = (p.expertiseSkillIds ?? []).filter((id) => id !== msg.itemId);
          }
          for (const req of this.state.creationRequests) {
            req.draft.proficientSkillIds = req.draft.proficientSkillIds.filter(
              (id) => id !== msg.itemId
            );
            req.draft.expertiseSkillIds = (req.draft.expertiseSkillIds ?? []).filter(
              (id) => id !== msg.itemId
            );
          }
          for (const m of this.state.catalogs.monsters) {
            m.proficientSkillIds = m.proficientSkillIds.filter((id) => id !== msg.itemId);
            m.expertiseSkillIds = (m.expertiseSkillIds ?? []).filter((id) => id !== msg.itemId);
          }
        } else if (key === 'proficiencies') {
          for (const p of this.state.players) {
            p.proficiencyIds = p.proficiencyIds.filter((id) => id !== msg.itemId);
          }
          for (const req of this.state.creationRequests) {
            req.draft.proficiencyIds = req.draft.proficiencyIds.filter((id) => id !== msg.itemId);
          }
        } else if (key === 'visions') {
          for (const p of this.state.players) {
            p.visions = (p.visions ?? []).filter((v) => v.visionId !== msg.itemId);
          }
          for (const req of this.state.creationRequests) {
            req.draft.visions = (req.draft.visions ?? []).filter((v) => v.visionId !== msg.itemId);
          }
          for (const m of this.state.catalogs.monsters) {
            m.visions = (m.visions ?? []).filter((v) => v.visionId !== msg.itemId);
          }
        } else if (key === 'conditions') {
          const removed = (list as Array<{ id: string; name?: string }>).find(
            (c) => c.id === msg.itemId
          );
          if (removed?.name) {
            const targetLower = removed.name.trim().toLowerCase();
            for (const p of this.state.players) {
              p.conditions = p.conditions.filter((c) => c.trim().toLowerCase() !== targetLower);
            }
            for (const loc of this.state.locations) {
              for (const tok of loc.tokens) {
                if (Array.isArray(tok.conditions)) {
                  tok.conditions = tok.conditions.filter(
                    (c) => c.trim().toLowerCase() !== targetLower
                  );
                }
              }
            }
          }
        } else if (key === 'classes') {
          const fallbackClass = this.state.catalogs.classes[0]?.id ?? '';
          for (const p of this.state.players) {
            if (p.classId === msg.itemId) {
              p.classId = fallbackClass;
              p.subclassId = undefined;
            }
          }
          this.state.catalogs.subclasses = this.state.catalogs.subclasses.filter(
            (sc) => sc.classId !== msg.itemId
          );
          this.state.catalogs.classFeatures = this.state.catalogs.classFeatures.filter(
            (f) => f.classId !== msg.itemId
          );
          this.state.catalogs.subclassFeatures = this.state.catalogs.subclassFeatures.filter(
            (f) => f.classId !== msg.itemId
          );
        } else if (key === 'subclasses') {
          for (const p of this.state.players) {
            if (p.subclassId === msg.itemId) p.subclassId = undefined;
          }
          this.state.catalogs.subclassFeatures = this.state.catalogs.subclassFeatures.filter(
            (f) => f.subclassId !== msg.itemId
          );
        } else if (key === 'spells') {
          for (const p of this.state.players) {
            if (!p.spellcasting) continue;
            const sc = normalizePlayerSpellcasting(p.spellcasting);
            sc.cantripIds = sc.cantripIds.filter((id) => id !== msg.itemId);
            sc.spellbookIds = sc.spellbookIds.filter((id) => id !== msg.itemId);
            sc.preparedSpellIds = sc.preparedSpellIds.filter((id) => id !== msg.itemId);
            sc.extraAlwaysPreparedIds = (sc.extraAlwaysPreparedIds ?? []).filter(
              (id) => id !== msg.itemId
            );
            if (sc.activeConcentration?.spellId === msg.itemId) {
              sc.activeConcentration = null;
            }
            if (sc.pendingConcentrationCheck?.spellId === msg.itemId) {
              sc.pendingConcentrationCheck = null;
            }
            p.spellcasting = sc;
          }
        } else if (key === 'backgrounds') {
          const fallbackBg = this.state.catalogs.backgrounds[0]?.id ?? '';
          for (const p of this.state.players) {
            if (p.backgroundId === msg.itemId) p.backgroundId = fallbackBg;
          }
        } else if (key === 'feats') {
          for (const bg of this.state.catalogs.backgrounds) {
            if (bg.featId === msg.itemId) bg.featId = null;
          }
          for (const p of this.state.players) {
            if (Array.isArray(p.featIds)) {
              p.featIds = p.featIds.filter((id) => id !== msg.itemId);
            }
            if (p.featureState) {
              const fs = normalizePlayerFeatureState(p.featureState);
              fs.fightingStyleIds = fs.fightingStyleIds.filter((id) => id !== msg.itemId);
              fs.asiChoices = (fs.asiChoices ?? []).map((c) =>
                c.featId === msg.itemId ? { ...c, featId: undefined } : c
              );
              p.featureState = fs;
            }
          }
        } else if (key === 'featureOptions') {
          for (const p of this.state.players) {
            if (!p.featureState) continue;
            const fs = normalizePlayerFeatureState(p.featureState);
            for (const gKey of Object.keys(fs.selectedOptionsByGroup)) {
              fs.selectedOptionsByGroup[gKey] = fs.selectedOptionsByGroup[gKey].filter(
                (id) => id !== msg.itemId
              );
            }
            fs.activeReplicaIds = (fs.activeReplicaIds ?? []).filter((id) => id !== msg.itemId);
            p.featureState = fs;
          }
        } else if (key === 'species') {
          const fallbackSp = this.state.catalogs.species[0]?.id ?? '';
          for (const p of this.state.players) {
            if (p.speciesId === msg.itemId) p.speciesId = fallbackSp;
          }
        } else if (key === 'weaponProperties') {
          for (const w of this.state.catalogs.weapons) {
            if (Array.isArray(w.propertyIds)) {
              w.propertyIds = w.propertyIds.filter((id) => id !== msg.itemId);
              w.properties = formatWeaponPropertiesSummary(w, this.state.catalogs);
            }
          }
        } else if (key === 'weaponMasteries') {
          for (const w of this.state.catalogs.weapons) {
            if (w.masteryId === msg.itemId) {
              w.masteryId = null;
              w.mastery = '';
            }
          }
        } else if (key === 'gearItems') {
          for (const w of this.state.catalogs.weapons) {
            if (w.ammoItemId === msg.itemId) w.ammoItemId = null;
          }
          for (const g of this.state.catalogs.gearItems) {
            if (g.containerId === msg.itemId) g.containerId = null;
            if (g.storedAmmoId === msg.itemId) g.storedAmmoId = null;
          }
        }

        this.syncPlayersDerivedFields(key === 'abilityModifiers');
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:resetCatalogs': {
        this.state.catalogs = createDefaultCatalogs();
        this.syncPlayersDerivedFields(true);
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'dm:resetSession': {
        this.state = createDefaultState();
        this.writeToDiskImmediate(this.state);
        return true;
      }

      case 'player:toggleEquip': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const item = player.inventory.find((i) => i.id === msg.itemId);
        if (!item) return false;
        item.equipped = !item.equipped;
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      case 'player:useConsumable': {
        const player = this.state.players.find((p) => p.id === msg.playerId);
        if (!player) return false;
        const item = player.inventory.find((i) => i.id === msg.itemId);
        if (!item) return false;
        const usedName = item.name;
        if (item.quantity > 1) {
          item.quantity -= 1;
        } else {
          player.inventory = player.inventory.filter((i) => i.id !== msg.itemId);
        }
        this.syncPlayerEncumbrance(player);
        this.syncActiveLocationView();
        this.appendEvent({
          scope: 'public',
          title: `${player.name} использовал предмет`,
          message: `Использовано: ${usedName}`,
          tone: 'neutral',
        });
        this.bumpVersion();
        this.scheduleSave();
        return true;
      }

      default:
        return false;
    }
  }
}
