import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildPlayerSafeSpellDescription,
  formatSpellAoeShort,
  formatSpellComponentsShort,
  getNormalizedSpellSource,
  isSpellSourceEnabled,
  SPELL_AOE_LABELS,
  SPELL_CASTING_TIME_LABELS,
  SPELL_SCHOOLS,
} from '../../shared/spellcastingRules';
import type {
  AbilityRef,
  ClassRef,
  ClientMessage,
  SpellAoeShape,
  SpellCastingTimeKind,
  SpellMaterialComponentRef,
  SpellRangeKind,
  SpellRef,
  SpellResolutionKind,
} from '../../shared/types';

interface SpellCatalogPanelProps {
  spells: SpellRef[];
  classes: ClassRef[];
  abilities: AbilityRef[];
  disabledSources?: string[];
  send: (msg: ClientMessage) => void;
}

const PAGE_SIZE = 50;

function createEmptySpellDraft(): SpellRef {
  return {
    id: '',
    sourceName: 'Пользовательское',
    name: '',
    nameEn: '',
    level: 1,
    school: 'Воплощение',
    castingTimeKind: 'action',
    castingTimeText: 'Действие',
    ritual: false,
    rangeKind: 'feet',
    rangeFt: 60,
    rangeText: '60 футов',
    aoeShape: null,
    aoeSizeFt: null,
    aoeWidthFt: null,
    componentV: true,
    componentS: true,
    componentM: false,
    materialText: '',
    materialComponents: [],
    durationText: 'Мгновенная',
    concentration: false,
    classIds: ['wizard'],
    resolutionKind: 'none',
    saveAbilityId: null,
    damageDice: '',
    damageType: '',
    isHealing: false,
    upcastText: '',
    upcastDicePerSlot: '',
    cantripScalingText: '',
    playerDescription: '',
    dmDescription: '',
  };
}

export function SpellCatalogPanel({
  spells,
  classes,
  abilities,
  disabledSources = [],
  send,
}: SpellCatalogPanelProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [onlyConc, setOnlyConc] = useState(false);
  const [onlyRitual, setOnlyRitual] = useState(false);
  const [onlyCompM, setOnlyCompM] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<SpellRef>(() => createEmptySpellDraft());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const abilityMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);

  const disabledSet = useMemo(() => new Set(disabledSources), [disabledSources]);

  const sourceEntries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of spells) {
      const key = getNormalizedSpellSource(s);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (a.name === "Player's Handbook 2024") return -1;
        if (b.name === "Player's Handbook 2024") return 1;
        return b.count - a.count || a.name.localeCompare(b.name, 'ru');
      });
  }, [spells]);

  const sources = useMemo(() => sourceEntries.map((e) => e.name), [sourceEntries]);

  const enabledSpellCount = useMemo(
    () => spells.filter((s) => isSpellSourceEnabled(s, disabledSources)).length,
    [spells, disabledSources]
  );

  const toggleSourceEnabled = (sourceName: string) => {
    const next = new Set(disabledSources);
    if (next.has(sourceName)) next.delete(sourceName);
    else next.add(sourceName);
    send({ type: 'dm:setDisabledSpellSources', disabledSources: Array.from(next) });
  };

  const setOnlyPhb2024 = () => {
    const next = sourceEntries
      .map((e) => e.name)
      .filter((name) => name !== "Player's Handbook 2024");
    send({ type: 'dm:setDisabledSpellSources', disabledSources: next });
  };

  const enableAllSources = () => {
    send({ type: 'dm:setDisabledSpellSources', disabledSources: [] });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return spells.filter((sp) => {
      if (levelFilter !== 'all' && sp.level !== Number(levelFilter)) return false;
      if (schoolFilter !== 'all' && sp.school !== schoolFilter) return false;
      if (classFilter !== 'all' && !sp.classIds.includes(classFilter)) return false;
      if (sourceFilter !== 'all' && getNormalizedSpellSource(sp) !== sourceFilter) return false;
      if (onlyConc && !sp.concentration) return false;
      if (onlyRitual && !sp.ritual) return false;
      if (onlyCompM && !sp.componentM) return false;
      if (q) {
        const hay = `${sp.name} ${sp.nameEn || ''} ${sp.school} ${sp.materialText || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [spells, search, levelFilter, schoolFilter, classFilter, sourceFilter, onlyConc, onlyRitual, onlyCompM]);

  const visibleSpells = filtered.slice(0, visibleCount);

  const openNew = () => {
    setDraft(createEmptySpellDraft());
    setEditorOpen(true);
  };

  const openEdit = (sp: SpellRef) => {
    setDraft({
      ...createEmptySpellDraft(),
      ...sp,
      classIds: [...(sp.classIds || [])],
      materialComponents: (sp.materialComponents || []).map((mc) => ({ ...mc })),
    });
    setEditorOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    const cleanedPlayer =
      draft.playerDescription.trim() || buildPlayerSafeSpellDescription(draft.dmDescription);
    send({
      type: 'dm:upsertCatalogItem',
      catalog: 'spells',
      item: {
        ...draft,
        name: draft.name.trim(),
        playerDescription: cleanedPlayer,
        dmDescription: draft.dmDescription.trim(),
      },
    });
    setEditorOpen(false);
  };

  const addMaterialRow = () => {
    const next: SpellMaterialComponentRef = {
      id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      costGp: null,
      consumed: false,
    };
    setDraft((prev) => ({
      ...prev,
      componentM: true,
      materialComponents: [...(prev.materialComponents || []), next],
    }));
  };

  const updateMaterialRow = (idx: number, patch: Partial<SpellMaterialComponentRef>) => {
    setDraft((prev) => {
      const rows = [...(prev.materialComponents || [])];
      rows[idx] = { ...rows[idx], ...patch };
      return { ...prev, materialComponents: rows };
    });
  };

  const removeMaterialRow = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      materialComponents: (prev.materialComponents || []).filter((_, i) => i !== idx),
    }));
  };

  const toggleClassId = (cid: string) => {
    setDraft((prev) => {
      const has = prev.classIds.includes(cid);
      return {
        ...prev,
        classIds: has ? prev.classIds.filter((x) => x !== cid) : [...prev.classIds, cid],
      };
    });
  };

  return (
    <div className="space-y-4">
      {/* Source Availability Controls */}
      <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-200">
              Доступные источники заклинаний в игре
            </h3>
            <p className="text-[11px] text-slate-400">
              Отключённые источники скрыты у всех игроков и недоступны для выбора и сотворения · активно{' '}
              <span className="text-amber-300 font-mono">{enabledSpellCount}</span> из{' '}
              <span className="font-mono">{spells.length}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {sourceEntries.some((e) => e.name === "Player's Handbook 2024") && (
              <button
                type="button"
                onClick={setOnlyPhb2024}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-amber-500/60 text-[11px] text-amber-300 font-medium transition-colors"
              >
                Только PHB 2024
              </button>
            )}
            {disabledSources.length > 0 && (
              <button
                type="button"
                onClick={enableAllSources}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-emerald-500/60 text-[11px] text-emerald-300 font-medium transition-colors"
              >
                Включить все
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {sourceEntries.map((entry) => {
            const isDisabled = disabledSet.has(entry.name);
            return (
              <button
                key={entry.name}
                type="button"
                onClick={() => toggleSourceEnabled(entry.name)}
                aria-pressed={!isDisabled}
                className={`px-3 py-1.5 rounded-lg border text-xs inline-flex items-center gap-2 transition-colors ${
                  isDisabled
                    ? 'bg-[#0B0F17]/70 border-slate-800 text-slate-500 line-through hover:border-slate-700'
                    : 'bg-emerald-500/10 border-emerald-500/40 text-slate-100 hover:bg-emerald-500/15'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                    isDisabled
                      ? 'border-slate-700 bg-slate-900'
                      : 'border-emerald-400 bg-emerald-500 text-slate-950'
                  }`}
                >
                  {!isDisabled && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
                <span>{entry.name}</span>
                <span className="text-[11px] font-mono opacity-75 no-underline">
                  ({entry.count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Toolbar & Filters */}
      <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Поиск заклинаний (RU / EN, школа, компонент)..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-amber-500/60"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-mono">
              {filtered.length} / {spells.length}
            </span>
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Добавить заклинание
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200"
          >
            <option value="all">Все уровни</option>
            <option value="0">Заговоры (0)</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
              <option key={lvl} value={String(lvl)}>
                {lvl}-й круг
              </option>
            ))}
          </select>

          <select
            value={schoolFilter}
            onChange={(e) => {
              setSchoolFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200"
          >
            <option value="all">Все школы</option>
            {SPELL_SCHOOLS.map((sch) => (
              <option key={sch} value={sch}>
                {sch}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200"
          >
            <option value="all">Все классы</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200"
          >
            <option value="all">Все источники</option>
            {sources.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyConc}
              onChange={(e) => setOnlyConc(e.target.checked)}
              className="accent-amber-500"
            />
            Только концентрация
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyRitual}
              onChange={(e) => setOnlyRitual(e.target.checked)}
              className="accent-amber-500"
            />
            Только ритуалы
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyCompM}
              onChange={(e) => setOnlyCompM(e.target.checked)}
              className="accent-amber-500"
            />
            С М-компонентом
          </label>
          {(search || levelFilter !== 'all' || schoolFilter !== 'all' || classFilter !== 'all' || sourceFilter !== 'all' || onlyConc || onlyRitual || onlyCompM) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setLevelFilter('all');
                setSchoolFilter('all');
                setClassFilter('all');
                setSourceFilter('all');
                setOnlyConc(false);
                setOnlyRitual(false);
                setOnlyCompM(false);
                setVisibleCount(PAGE_SIZE);
              }}
              className="text-amber-400 hover:text-amber-300 ml-auto"
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      </div>

      {/* Add / Edit Form */}
      {editorOpen && (
        <form
          onSubmit={handleSave}
          className="p-4 rounded-xl bg-[#131A26] border border-amber-500/40 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              {draft.id ? `Редактирование: ${draft.name}` : 'Новое заклинание'}
            </h3>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-[11px] text-slate-400 mb-1">Название (RU) *</label>
              <input
                type="text"
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-slate-400 mb-1">Название (EN)</label>
              <input
                type="text"
                value={draft.nameEn || ''}
                onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Источник</label>
              <input
                type="text"
                value={draft.sourceName || ''}
                onChange={(e) => setDraft({ ...draft, sourceName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Круг (0–9)</label>
              <select
                value={draft.level}
                onChange={(e) => setDraft({ ...draft, level: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value={0}>0 (Заговор)</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                  <option key={l} value={l}>
                    {l}-й круг
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Школа</label>
              <select
                value={draft.school}
                onChange={(e) => setDraft({ ...draft, school: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                {SPELL_SCHOOLS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Тип времени</label>
              <select
                value={draft.castingTimeKind}
                onChange={(e) =>
                  setDraft({ ...draft, castingTimeKind: e.target.value as SpellCastingTimeKind })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                {Object.entries(SPELL_CASTING_TIME_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-slate-400 mb-1">Время сотворения (текст)</label>
              <input
                type="text"
                value={draft.castingTimeText}
                onChange={(e) => setDraft({ ...draft, castingTimeText: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Тип дистанции</label>
              <select
                value={draft.rangeKind}
                onChange={(e) => setDraft({ ...draft, rangeKind: e.target.value as SpellRangeKind })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value="self">На себя</option>
                <option value="touch">Касание</option>
                <option value="feet">Футы</option>
                <option value="mile">Мили</option>
                <option value="sight">Видимость</option>
                <option value="unlimited">Неограничена</option>
                <option value="special">Особая</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Футы</label>
              <input
                type="number"
                value={draft.rangeFt ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, rangeFt: e.target.value === '' ? null : Number(e.target.value) })
                }
                placeholder="60"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-slate-400 mb-1">Дистанция (текст)</label>
              <input
                type="text"
                value={draft.rangeText}
                onChange={(e) => setDraft({ ...draft, rangeText: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-slate-400 mb-1">Длительность</label>
              <input
                type="text"
                value={draft.durationText}
                onChange={(e) => setDraft({ ...draft, durationText: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>

            {/* AoE */}
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Область (AoE)</label>
              <select
                value={draft.aoeShape || ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    aoeShape: (e.target.value || null) as SpellAoeShape | null,
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value="">Нет</option>
                {Object.entries(SPELL_AOE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Размер AoE (фт.)</label>
              <input
                type="number"
                value={draft.aoeSizeFt ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    aoeSizeFt: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                disabled={!draft.aoeShape}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100 disabled:opacity-40"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Ширина линии</label>
              <input
                type="number"
                value={draft.aoeWidthFt ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    aoeWidthFt: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                disabled={draft.aoeShape !== 'line'}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100 disabled:opacity-40"
              />
            </div>

            {/* Resolution & Save */}
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Разрешение</label>
              <select
                value={draft.resolutionKind}
                onChange={(e) =>
                  setDraft({ ...draft, resolutionKind: e.target.value as SpellResolutionKind })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value="none">Без броска</option>
                <option value="melee_attack">Рукопашная атака</option>
                <option value="ranged_attack">Дальнобойная атака</option>
                <option value="save">Спасбросок цели (только ДМ)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Спасбросок (ДМ)</label>
              <select
                value={draft.saveAbilityId || ''}
                onChange={(e) => setDraft({ ...draft, saveAbilityId: e.target.value || null })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value="">—</option>
                {abilities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.shortName}
                  </option>
                ))}
              </select>
            </div>

            {/* Damage / Healing / Upcast */}
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Кости (напр. 8к6)</label>
              <input
                type="text"
                value={draft.damageDice || ''}
                onChange={(e) => setDraft({ ...draft, damageDice: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-400 mb-1">Тип урона</label>
              <input
                type="text"
                value={draft.damageType || ''}
                onChange={(e) => setDraft({ ...draft, damageType: e.target.value })}
                placeholder="Огнём, Холодом..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">+ за круг</label>
              <input
                type="text"
                value={draft.upcastDicePerSlot || ''}
                onChange={(e) => setDraft({ ...draft, upcastDicePerSlot: e.target.value })}
                placeholder="1к6"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] text-slate-400 mb-1">Текст усиления / масштабирования</label>
              <input
                type="text"
                value={draft.level === 0 ? draft.cantripScalingText || '' : draft.upcastText || ''}
                onChange={(e) =>
                  draft.level === 0
                    ? setDraft({ ...draft, cantripScalingText: e.target.value })
                    : setDraft({ ...draft, upcastText: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
          </div>

          {/* Flags & Components */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200 pt-1">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.componentV}
                onChange={(e) => setDraft({ ...draft, componentV: e.target.checked })}
                className="accent-amber-500"
              />
              Вербальный (В)
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.componentS}
                onChange={(e) => setDraft({ ...draft, componentS: e.target.checked })}
                className="accent-amber-500"
              />
              Соматический (С)
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.componentM}
                onChange={(e) => setDraft({ ...draft, componentM: e.target.checked })}
                className="accent-amber-500"
              />
              Материальный (М)
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.concentration}
                onChange={(e) => setDraft({ ...draft, concentration: e.target.checked })}
                className="accent-amber-500"
              />
              Концентрация
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.ritual}
                onChange={(e) => setDraft({ ...draft, ritual: e.target.checked })}
                className="accent-amber-500"
              />
              Ритуал
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(draft.isHealing)}
                onChange={(e) => setDraft({ ...draft, isHealing: e.target.checked })}
                className="accent-emerald-500"
              />
              Исцеление / врем. ХП
            </label>
          </div>

          {draft.componentM && (
            <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-amber-300">
                  Материальные компоненты (строгая проверка по инвентарю)
                </span>
                <button
                  type="button"
                  onClick={addMaterialRow}
                  className="text-[11px] text-amber-400 hover:text-amber-300 inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Добавить реагент
                </button>
              </div>
              <input
                type="text"
                value={draft.materialText || ''}
                onChange={(e) => setDraft({ ...draft, materialText: e.target.value })}
                placeholder="Общее описание М-компонентов (как в книге)"
                className="w-full px-2.5 py-1.5 rounded-md bg-[#131A26] border border-slate-800 text-xs text-slate-200"
              />
              {(draft.materialComponents || []).map((mc, idx) => (
                <div key={mc.id || idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={mc.name}
                    onChange={(e) => updateMaterialRow(idx, { name: e.target.value })}
                    placeholder="Название предмета"
                    className="col-span-6 px-2.5 py-1 rounded bg-[#131A26] border border-slate-800 text-xs text-slate-100"
                  />
                  <input
                    type="number"
                    value={mc.costGp ?? ''}
                    onChange={(e) =>
                      updateMaterialRow(idx, {
                        costGp: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    placeholder="Цена зм"
                    className="col-span-2 px-2 py-1 rounded bg-[#131A26] border border-slate-800 text-xs font-mono text-amber-300"
                  />
                  <label className="col-span-3 inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(mc.consumed)}
                      onChange={(e) => updateMaterialRow(idx, { consumed: e.target.checked })}
                      className="accent-rose-500"
                    />
                    Расходуется
                  </label>
                  <button
                    type="button"
                    onClick={() => removeMaterialRow(idx)}
                    className="col-span-1 text-slate-500 hover:text-rose-400 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Class checklist */}
          <div>
            <div className="text-[11px] text-slate-400 mb-1.5">Списки классов:</div>
            <div className="flex flex-wrap gap-1.5">
              {classes.map((c) => {
                const active = draft.classIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleClassId(c.id)}
                    className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                      active
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Descriptions */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-amber-300 mb-1">
                Полное описание (только для ДМ, со спасбросками)
              </label>
              <textarea
                rows={5}
                value={draft.dmDescription}
                onChange={(e) => setDraft({ ...draft, dmDescription: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 leading-relaxed"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-slate-300">
                  Описание для игрока (без спасбросков врагов)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      playerDescription: buildPlayerSafeSpellDescription(prev.dmDescription),
                    }))
                  }
                  className="text-[11px] text-amber-400 hover:text-amber-300"
                >
                  Авто-очистить
                </button>
              </div>
              <textarea
                rows={5}
                value={draft.playerDescription}
                onChange={(e) => setDraft({ ...draft, playerDescription: e.target.value })}
                placeholder="Оставьте пустым для автоматической очистки при сохранении"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200 leading-relaxed"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
            >
              <Check className="w-3.5 h-3.5" />
              Сохранить
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="divide-y divide-slate-800/80 rounded-xl bg-[#131A26] border border-slate-800 overflow-hidden">
        {visibleSpells.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <BookOpen className="w-6 h-6 mx-auto mb-2 opacity-50" />
            Заклинания по выбранным фильтрам не найдены.
          </div>
        ) : (
          visibleSpells.map((sp) => {
            const isExpanded = expandedId === sp.id;
            const aoeShort = formatSpellAoeShort(sp);
            const saveAb = sp.saveAbilityId ? abilityMap.get(sp.saveAbilityId)?.shortName : null;
            const clsNames = sp.classIds
              .map((cid) => classMap.get(cid)?.name)
              .filter(Boolean)
              .join(', ');
            const isSourceDisabled = !isSpellSourceEnabled(sp, disabledSources);
            const metaParts = [
              sp.level === 0 ? 'Заговор' : `${sp.level}-й круг`,
              sp.school,
              sp.castingTimeText,
              sp.rangeText,
              aoeShort || null,
              formatSpellComponentsShort(sp),
              sp.concentration ? 'Концентрация' : null,
              sp.ritual ? 'Ритуал' : null,
              isSourceDisabled ? 'источник отключён' : null,
            ].filter(Boolean);

            return (
              <div
                key={sp.id}
                className={`p-3 hover:bg-slate-800/30 transition-colors ${
                  isSourceDisabled ? 'opacity-55' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : sp.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span
                        className={`text-sm font-semibold ${
                          isSourceDisabled ? 'text-slate-400 line-through' : 'text-slate-100'
                        }`}
                      >
                        {sp.name}
                      </span>
                      {sp.nameEn && (
                        <span className="text-xs text-slate-500">{sp.nameEn}</span>
                      )}
                      {sp.damageDice && (
                        <span className="text-xs font-mono text-amber-300">
                          {sp.damageDice}
                          {sp.isHealing ? ' исц.' : sp.damageType ? ` ${sp.damageType.toLowerCase()}` : ''}
                        </span>
                      )}
                      {saveAb && (
                        <span className="text-[11px] text-rose-300">Спас. {saveAb}</span>
                      )}
                      {isSourceDisabled && (
                        <span className="text-[11px] text-rose-400">Отключён</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 leading-snug">
                      {metaParts.join(' · ')}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {sp.sourceUrl && (
                      <a
                        href={sp.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Открыть на next.dnd.su"
                        className="p-1.5 rounded text-slate-500 hover:text-amber-300 hover:bg-slate-800"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(sp)}
                      title="Редактировать"
                      className="p-1.5 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === sp.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          send({ type: 'dm:deleteCatalogItem', catalog: 'spells', itemId: sp.id });
                          setConfirmDeleteId(null);
                        }}
                        className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-medium"
                      >
                        Удалить?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sp.id)}
                        title="Удалить"
                        className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2 text-xs">
                    <div className="text-slate-400">
                      <span className="text-slate-500">Длительность:</span> {sp.durationText}
                      {clsNames && (
                        <>
                          {' · '}
                          <span className="text-slate-500">Классы:</span> {clsNames}
                        </>
                      )}
                      {sp.sourceName && (
                        <>
                          {' · '}
                          <span className="text-slate-500">Источник:</span> {sp.sourceName}
                        </>
                      )}
                    </div>
                    {sp.componentM && sp.materialText && (
                      <div className="text-amber-200/90">
                        <span className="text-slate-400">М-компоненты:</span> {sp.materialText}
                      </div>
                    )}
                    <div className="grid sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                        <div className="text-[11px] font-medium text-amber-300 mb-1">
                          Полное описание (ДМ)
                        </div>
                        <p className="text-slate-200 whitespace-pre-line leading-relaxed">
                          {sp.dmDescription}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                        <div className="text-[11px] font-medium text-slate-400 mb-1">
                          Что видит игрок (без спасбросков)
                        </div>
                        <p className="text-slate-300 whitespace-pre-line leading-relaxed">
                          {sp.playerDescription}
                        </p>
                      </div>
                    </div>
                    {(sp.upcastText || sp.cantripScalingText) && (
                      <div className="text-slate-300">
                        <span className="text-amber-300 font-medium">
                          {sp.level === 0 ? 'Улучшение заговора: ' : 'На более высоких кругах: '}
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

      {visibleCount < filtered.length && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="px-4 py-2 rounded-lg bg-[#131A26] border border-slate-700 hover:border-amber-500/50 text-xs text-slate-200"
          >
            Показать ещё ({filtered.length - visibleCount} осталось)
          </button>
        </div>
      )}
    </div>
  );
}
