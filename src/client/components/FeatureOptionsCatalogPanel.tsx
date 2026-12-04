import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import {
  buildPlayerSafeFeatureText,
  FEATURE_ACTION_TYPE_LABELS,
  FEATURE_OPTION_KIND_LABELS,
} from '../../shared/featureRules';
import type {
  AbilityRef,
  ClassRef,
  ClientMessage,
  FeatureActionType,
  FeatureOptionKind,
  FeatureOptionRef,
} from '../../shared/types';

interface FeatureOptionsCatalogPanelProps {
  options: FeatureOptionRef[];
  classes: ClassRef[];
  abilities: AbilityRef[];
  send: (msg: ClientMessage) => void;
}

const KIND_ORDER: FeatureOptionKind[] = [
  'invocation',
  'metamagic',
  'maneuver',
  'artificer_plan',
  'class_choice',
  'cunning_strike',
  'brutal_strike',
];

const PAGE_SIZE = 30;

export const FeatureOptionsCatalogPanel: React.FC<FeatureOptionsCatalogPanelProps> = ({
  options,
  classes,
  abilities,
  send,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | FeatureOptionKind>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form drafts
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [kind, setKind] = useState<FeatureOptionKind>('invocation');
  const [classId, setClassId] = useState('');
  const [groupKey, setGroupKey] = useState('');
  const [minLevel, setMinLevel] = useState('');
  const [prerequisite, setPrerequisite] = useState('');
  const [costText, setCostText] = useState('');
  const [actionType, setActionType] = useState<'' | FeatureActionType>('');
  const [saveAbilityId, setSaveAbilityId] = useState('');
  const [dmDescription, setDmDescription] = useState('');
  const [playerDescription, setPlayerDescription] = useState('');

  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const abilityById = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);

  const countsByKind = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of options) {
      map[o.kind] = (map[o.kind] ?? 0) + 1;
    }
    return map;
  }, [options]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options
      .filter((o) => {
        if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
        if (classFilter !== 'all' && (o.classId || '') !== classFilter) return false;
        if (!q) return true;
        return (
          o.name.toLowerCase().includes(q) ||
          (o.nameEn || '').toLowerCase().includes(q) ||
          (o.prerequisite || '').toLowerCase().includes(q) ||
          o.description.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ka = KIND_ORDER.indexOf(a.kind);
        const kb = KIND_ORDER.indexOf(b.kind);
        if (ka !== kb) return ka - kb;
        const la = a.minLevel ?? 0;
        const lb = b.minLevel ?? 0;
        if (la !== lb) return la - lb;
        return a.name.localeCompare(b.name, 'ru');
      });
  }, [options, kindFilter, classFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setNameEn('');
    setKind(kindFilter === 'all' ? 'invocation' : kindFilter);
    setClassId(classFilter === 'all' ? '' : classFilter);
    setGroupKey('');
    setMinLevel('');
    setPrerequisite('');
    setCostText('');
    setActionType('');
    setSaveAbilityId('');
    setDmDescription('');
    setPlayerDescription('');
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = (opt: FeatureOptionRef) => {
    setEditingId(opt.id);
    setName(opt.name);
    setNameEn(opt.nameEn || '');
    setKind(opt.kind);
    setClassId(opt.classId || '');
    setGroupKey(opt.groupKey || '');
    setMinLevel(typeof opt.minLevel === 'number' ? String(opt.minLevel) : '');
    setPrerequisite(opt.prerequisite || '');
    setCostText(opt.resourceCostLabel || '');
    setActionType(opt.actionType || '');
    setSaveAbilityId(opt.saveAbilityId || '');
    setDmDescription(opt.dmDescription || opt.description || '');
    setPlayerDescription(opt.playerDescription || '');
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const lvlNum = minLevel.trim() ? Number(minLevel) : undefined;
    const cleanDm = dmDescription.trim();
    const cleanPlayer = playerDescription.trim() || buildPlayerSafeFeatureText(cleanDm);
    send({
      type: 'dm:upsertCatalogItem',
      catalog: 'featureOptions',
      item: {
        id: editingId ?? '',
        kind,
        classId: classId || undefined,
        groupKey: groupKey.trim() || undefined,
        name: name.trim(),
        nameEn: nameEn.trim() || undefined,
        minLevel: typeof lvlNum === 'number' && Number.isFinite(lvlNum) ? lvlNum : undefined,
        prerequisite: prerequisite.trim() || undefined,
        resourceCostLabel: costText.trim() || undefined,
        actionType: actionType || undefined,
        saveAbilityId: saveAbilityId || undefined,
        description: cleanDm,
        dmDescription: cleanDm || undefined,
        playerDescription: cleanPlayer || undefined,
      },
    });
    resetForm();
    setShowForm(false);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="p-3.5 rounded-xl bg-[#131A26] border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск по названию, требованию, описанию..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/70"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
          >
            <option value="all">Все классы</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={startCreate}
            className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Добавить опцию</span>
          </button>
        </div>

        {/* Kind tabs */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setKindFilter('all');
              setPage(1);
            }}
            className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
              kindFilter === 'all'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'bg-[#0B0F17] text-slate-300 border border-slate-800 hover:border-slate-700'
            }`}
          >
            Все ({options.length})
          </button>
          {KIND_ORDER.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKindFilter(k);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                kindFilter === k
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'bg-[#0B0F17] text-slate-300 border border-slate-800 hover:border-slate-700'
              }`}
            >
              {FEATURE_OPTION_KIND_LABELS[k]} ({countsByKind[k] ?? 0})
            </button>
          ))}
        </div>
      </div>

      {/* Add / Edit form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 rounded-xl bg-[#131A26] border border-amber-500/40 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-amber-300">
              {editingId ? 'Редактирование опции' : 'Новая классовая опция'}
            </h3>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-12 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Название (рус.)"
              className="sm:col-span-5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="text"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder="Name (EN, опционально)"
              className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            />
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as FeatureOptionKind)}
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            >
              {KIND_ORDER.map((k) => (
                <option key={k} value={k}>
                  {FEATURE_OPTION_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid sm:grid-cols-12 gap-3">
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            >
              <option value="">Класс: любой</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={20}
              value={minLevel}
              onChange={(e) => setMinLevel(e.target.value)}
              placeholder="Мин. ур."
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="text"
              value={prerequisite}
              onChange={(e) => setPrerequisite(e.target.value)}
              placeholder="Требования (напр. 5+ ур. Колдуна)"
              className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="text"
              value={costText}
              onChange={(e) => setCostText(e.target.value)}
              placeholder="Стоимость (напр. 1 ЕЧ / 1к6)"
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <div className="grid sm:grid-cols-12 gap-3 items-center">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as '' | FeatureActionType)}
              className="sm:col-span-6 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            >
              <option value="">Действие: не указано</option>
              {(Object.keys(FEATURE_ACTION_TYPE_LABELS) as FeatureActionType[]).map((a) => (
                <option key={a} value={a}>
                  {FEATURE_ACTION_TYPE_LABELS[a]}
                </option>
              ))}
            </select>
            <select
              value={saveAbilityId}
              onChange={(e) => setSaveAbilityId(e.target.value)}
              className="sm:col-span-6 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
            >
              <option value="">Спасбросок цели (ДМ): нет</option>
              {abilities.map((ab) => (
                <option key={ab.id} value={ab.id}>
                  {ab.shortName} ({ab.name})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-300">
              Полное описание (для ДМ, включая спасброски врагов)
            </label>
            <textarea
              rows={4}
              value={dmDescription}
              onChange={(e) => setDmDescription(e.target.value)}
              placeholder="Полный текст правила..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-300">
                Описание для игрока (без спасбросков врагов; если пусто — очистится автоматически)
              </label>
              <button
                type="button"
                onClick={() => setPlayerDescription(buildPlayerSafeFeatureText(dmDescription))}
                className="text-[11px] text-amber-400 hover:text-amber-300 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>Авто-очистка</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={playerDescription}
              onChange={(e) => setPlayerDescription(e.target.value)}
              placeholder="Оставьте пустым для авто-очистки текста..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 resize-y"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{editingId ? 'Сохранить' : 'Добавить'}</span>
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="rounded-xl bg-[#131A26] border border-slate-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>Найдено записей: {filtered.length}</span>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2 py-1 rounded bg-[#0B0F17] border border-slate-800 disabled:opacity-40 text-slate-200"
              >
                ←
              </button>
              <span className="tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-1 rounded bg-[#0B0F17] border border-slate-800 disabled:opacity-40 text-slate-200"
              >
                →
              </button>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-800/80">
          {pageItems.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              По выбранным фильтрам опций не найдено.
            </div>
          )}
          {pageItems.map((opt) => {
            const expanded = expandedId === opt.id;
            const clsName = opt.classId ? classById.get(opt.classId)?.name : undefined;
            const saveAb = opt.saveAbilityId ? abilityById.get(opt.saveAbilityId) : undefined;
            const metaParts = [
              FEATURE_OPTION_KIND_LABELS[opt.kind],
              clsName,
              opt.minLevel ? `от ${opt.minLevel} ур.` : null,
              opt.resourceCostLabel || null,
              opt.actionType ? FEATURE_ACTION_TYPE_LABELS[opt.actionType] : null,
              saveAb ? `спасбросок цели: ${saveAb.shortName} (ДМ)` : null,
            ].filter(Boolean);

            return (
              <div key={opt.id} className="px-4 py-3 hover:bg-slate-800/25 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : opt.id)}
                    className="flex-1 text-left min-w-0 space-y-0.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100">{opt.name}</span>
                      {opt.nameEn && (
                        <span className="text-xs text-slate-500 truncate">{opt.nameEn}</span>
                      )}
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {metaParts.join(' · ')}
                    </div>
                    {opt.prerequisite && (
                      <div className="text-[11px] text-amber-300/85">
                        Требование: {opt.prerequisite}
                      </div>
                    )}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(opt)}
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                      aria-label="Редактировать"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        send({ type: 'dm:deleteCatalogItem', catalog: 'featureOptions', itemId: opt.id })
                      }
                      className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-slate-800 transition-colors"
                      aria-label="Удалить"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {expanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-800/70 space-y-2 text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {opt.dmDescription || opt.description || 'Описание отсутствует.'}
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
