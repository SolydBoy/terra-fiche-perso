import { useState } from 'react'
import { useCharacterStore } from '../../store/characterStore'
import { useItemsStore } from '../../store/itemsStore'
import { StatBar } from '../ui/StatBar'
import { getBarColor } from '../../engine/stats'
import { MOUNT_SLOTS } from '../../engine/items'
import type { MountDef, MountSlot } from '../../engine/items'
import type { Monture, StatBreakdown } from '../../engine/types'
import { syncFromNotion } from '../../lib/syncNotion'
import {
  FATIGUE_MAX, MOUNT_NIGHTS, animauxPalier, lienJours, MOUNT_TRAITS, TERRAINS,
  getMountState, hasMountTrait, isFamiliere,
} from '../../engine/travel'
import { animauxLevel, cargoStatus, mountEquippedIds, resolveMount } from '../../engine/mounts'

// ── Petits composants ─────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold mb-3
                   border-b border-zinc-700/60 pb-1">
      {children}
    </h2>
  )
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-[#1a1a1a] border border-zinc-800 rounded-xl p-4 ${className}`}>
      {children}
    </div>
  )
}

function Row({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="py-1 border-b border-zinc-800/60 last:border-0">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono text-zinc-200">{value}</span>
      </div>
      {sub && <p className="text-[10px] text-zinc-600 text-right">{sub}</p>}
    </div>
  )
}

/** « Fiche 0 + Barde de cuir T1 +2 » — affiché seulement s'il y a plus d'une source. */
function sourcesText(b: StatBreakdown): string | undefined {
  if (b.sources.length <= 1) return undefined
  return b.sources.map((s, i) => `${i === 0 ? '' : s.value >= 0 ? '+ ' : '− '}${s.label} ${i === 0 ? s.value : Math.abs(s.value)}`).join(' ')
}

function newInstance(def: MountDef, previous?: Monture): Monture {
  return {
    defId:         def.id,
    nom:           previous?.nom || def.name,
    fatigue:       previous?.fatigue ?? 0,
    pvCurrent:     previous?.pvCurrent ?? def.pv,
    joursEnsemble: previous?.joursEnsemble ?? 0,
    notes:         previous?.notes,
    equipped:      previous?.equipped,
  }
}

// ── Catalogue (base Notion « Montures ») ──────────────────────────────────────

function SyncMountsButton() {
  const { refresh } = useItemsStore()
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')

  async function sync() {
    setState('loading')
    try {
      await syncFromNotion(['montures', 'harnachement'])
      refresh()
      setState('idle')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setState('error')
    }
  }

  return (
    <div className="space-y-1">
      <button
        onClick={sync}
        disabled={state === 'loading'}
        className="px-3 py-1.5 text-xs rounded-lg border border-orange-700 text-orange-300
                   hover:bg-orange-900/20 disabled:opacity-50 transition-colors"
      >
        {state === 'loading' ? 'Synchronisation…' : '⟳ Synchroniser Montures + Harnachement'}
      </button>
      {state === 'error' && <p className="text-[10px] text-red-400">{error}</p>}
    </div>
  )
}

function MountPicker({ onPick, current }: { onPick: (def: MountDef) => void; current?: string }) {
  const { mounts } = useItemsStore()

  if (mounts.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-xs text-zinc-500">
          Aucune fiche de monture chargée. Elles viennent de la base Notion « Montures » (Equipement).
        </p>
        <SyncMountsButton />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {mounts.map((m) => (
          <button
            key={m.id}
            onClick={() => onPick(m)}
            className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors ${
              m.id === current
                ? 'border-orange-500 bg-orange-900/20'
                : 'border-zinc-700 hover:border-orange-600 hover:bg-orange-900/10'
            }`}
          >
            <span className="text-xs font-bold text-zinc-200">{m.name}</span>
            <span className="text-[10px] text-zinc-500">
              {[m.tier, m.types.join(', ')].filter(Boolean).join(' · ')} · Con {m.constitution} · Doc {m.docilite}
            </span>
            {m.description && <span className="text-[10px] text-zinc-600 line-clamp-2">{m.description}</span>}
          </button>
        ))}
      </div>
      <SyncMountsButton />
    </div>
  )
}

// ── Harnachement ──────────────────────────────────────────────────────────────

function HarnessSlot({ slot, label, hint }: { slot: MountSlot; label: string; hint: string }) {
  const { character, equipMountItem, unequipMountItem } = useCharacterStore()
  const { items, mounts } = useItemsStore()
  const view = resolveMount(character, items, mounts)!
  const current = view.equipped[slot]

  // Harnachement de cet emplacement présent dans l'inventaire et pas déjà équipé
  const equippedIds = mountEquippedIds(character)
  const candidates = (character.inventory ?? []).flatMap((inst) => {
    const def = items.find((d) => d.id === inst.itemId)
    return def?.mountSlot === slot && !equippedIds.has(inst.id) ? [{ inst, def }] : []
  })

  return (
    <div className="flex items-center gap-2 py-1.5 border-b border-zinc-800/60 last:border-0">
      <span className="w-16 shrink-0 text-[11px] text-zinc-500">{label}</span>
      {current ? (
        <>
          <span className="flex-1 text-xs text-zinc-200 truncate">
            {current.def.name}
            {current.def.effects?.armor ? <span className="text-zinc-500"> · armure +{current.def.effects.armor}</span> : null}
          </span>
          <button
            onClick={() => unequipMountItem(slot)}
            className="text-[10px] px-2 py-0.5 rounded border border-zinc-600 text-zinc-400
                       hover:text-zinc-200 hover:border-zinc-500 transition-colors"
          >
            Retirer
          </button>
        </>
      ) : candidates.length > 0 ? (
        <select
          value=""
          onChange={(e) => e.target.value && equipMountItem(e.target.value)}
          className="flex-1 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-300"
        >
          <option value="">— Équiper depuis l'inventaire…</option>
          {candidates.map(({ inst, def }) => (
            <option key={inst.id} value={inst.id}>{def.name}</option>
          ))}
        </select>
      ) : (
        <span className="flex-1 text-[10px] text-zinc-600 italic">{hint} — aucun dans l'inventaire</span>
      )}
    </div>
  )
}

// ── Chargement ────────────────────────────────────────────────────────────────

function CargoCard() {
  const { character, setMountLoaded } = useCharacterStore()
  const { items, mounts } = useItemsStore()
  const view = resolveMount(character, items, mounts)!
  const { cargo } = view
  const status = cargoStatus(view)

  const equippedOnChar = new Set([
    ...Object.values(character.equipped ?? {}),
    ...(character.equippedList ?? []),
  ])
  const mountIds = mountEquippedIds(character)
  const loadable = (character.inventory ?? []).flatMap((inst) => {
    const def = items.find((d) => d.id === inst.itemId)
    if (!def || inst.onMount || def.mountSlot || equippedOnChar.has(inst.id) || mountIds.has(inst.id)) return []
    return [{ inst, def }]
  })

  return (
    <Card>
      <SectionTitle>Chargement</SectionTitle>
      <StatBar
        label="Poids (kg)"
        current={cargo.kg}
        max={cargo.capacity.total}
        barColor={status === 'ok' ? 'bg-emerald-500' : status === 'surcharge' ? 'bg-orange-500' : 'bg-red-600'}
        breakdown={cargo.capacity}
        warning={
          status === 'surcharge' ? 'Surchargée : +4 au DC de son jet d\'endurance'
          : status === 'refus' ? 'Plus de 150 % : elle refuse d\'avancer'
          : null
        }
      />

      {!view.canLoad && (
        <p className="mt-2 text-[10px] text-orange-400">Équipe un bât ou des sacoches pour pouvoir la charger.</p>
      )}

      <ul className="mt-3 space-y-1">
        {cargo.entries.map(({ inst, def, kg }) => (
          <li key={inst.id} className="flex items-center gap-2 text-xs">
            <span className="flex-1 text-zinc-300 truncate">
              {def.name}{inst.quantity > 1 ? ` ×${inst.quantity}` : ''}
            </span>
            <span className="text-[10px] text-zinc-500 font-mono">{kg} kg</span>
            <button
              onClick={() => setMountLoaded(inst.id, false)}
              className="text-[10px] px-2 py-0.5 rounded border border-zinc-700 text-zinc-500
                         hover:text-zinc-200 hover:border-zinc-500 transition-colors"
            >
              Décharger
            </button>
          </li>
        ))}
        {cargo.entries.length === 0 && (
          <li className="text-[11px] text-zinc-600 italic">Rien de chargé.</li>
        )}
      </ul>

      {view.canLoad && loadable.length > 0 && (
        <select
          value=""
          onChange={(e) => e.target.value && setMountLoaded(e.target.value, true)}
          className="mt-3 w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-300"
        >
          <option value="">+ Charger un objet de l'inventaire…</option>
          {loadable.map(({ inst, def }) => (
            <option key={inst.id} value={inst.id}>
              {def.name}{inst.quantity > 1 ? ` ×${inst.quantity}` : ''} ({(def.weight * inst.quantity).toFixed(1)} kg)
            </option>
          ))}
        </select>
      )}
      <p className="mt-2 text-[10px] text-zinc-600">
        Ce qui est chargé ne compte plus dans l'encombrement ni dans les places du personnage.
      </p>
    </Card>
  )
}

// ── Onglet ────────────────────────────────────────────────────────────────────

export function MountTab() {
  const { character, updateField } = useCharacterStore()
  const { items, mounts } = useItemsStore()
  const [picking, setPicking] = useState(false)
  const [copied, setCopied]   = useState(false)

  const view = resolveMount(character, items, mounts)

  // Pas de monture
  if (!view) {
    return (
      <Card>
        <SectionTitle>Choisir une monture</SectionTitle>
        <MountPicker onPick={(def) => updateField('monture', newInstance(def))} />
      </Card>
    )
  }

  const { instance: m, def } = view
  const set = <K extends keyof Monture>(key: K, value: Monture[K]) =>
    updateField('monture', { ...m, [key]: value })

  // Monture sans fiche (ancienne sauvegarde ou fiche supprimée de Notion)
  if (!def || picking) {
    return (
      <Card>
        <SectionTitle>{def ? 'Changer de fiche' : `Fiche de ${m.nom || 'la monture'} introuvable`}</SectionTitle>
        <p className="text-xs text-zinc-500 mb-3">
          {def
            ? 'Le nom, la fatigue, le lien et le harnachement sont conservés.'
            : 'Choisis la fiche correspondante. Le nom, la fatigue et le lien sont conservés.'}
        </p>
        <MountPicker current={m.defId} onPick={(d) => { updateField('monture', newInstance(d, m)); setPicking(false) }} />
        {def && (
          <button onClick={() => setPicking(false)} className="mt-3 text-[11px] text-zinc-500 hover:text-zinc-300">
            ← Annuler
          </button>
        )}
      </Card>
    )
  }

  const state      = getMountState(m.fatigue)
  const pvCurrent  = Math.min(m.pvCurrent ?? view.pvMax, view.pvMax)
  const jours      = m.joursEnsemble ?? 0
  const animauxLvl = animauxLevel(character)
  const menager    = animauxPalier(animauxLvl)
  const lien       = lienJours(animauxLvl)
  const familiere  = isFamiliere(m, animauxLvl)
  const animauxCmd = `/gr 1d20+${animauxLvl} animaux`
  const traits     = MOUNT_TRAITS.filter((t) => hasMountTrait(def, t.id))
  const soif       = hasMountTrait(def, 'sobre') ? Math.round(def.consommation.soif / 2) : def.consommation.soif

  function copyAnimaux() {
    navigator.clipboard.writeText(animauxCmd)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const capabilities = [
    { ok: view.canRide, label: 'Montable',  why: def.types.includes('Selle') ? 'il manque une selle' : 'pas une bête de selle' },
    { ok: view.canLoad, label: 'Chargeable', why: 'il manque un bât ou des sacoches' },
    { ok: view.canPull, label: 'Attelable',  why: def.types.includes('Trait') ? 'il manque un harnais' : 'pas une bête de trait' },
  ]

  return (
    <div className="space-y-3">

      {/* ── Identité ── */}
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[180px] block text-[10px] text-zinc-500 space-y-1">
            <span>Nom</span>
            <input
              value={m.nom}
              onChange={(e) => set('nom', e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200
                         focus:border-orange-600 outline-none"
            />
          </label>
          <div className="text-xs space-y-1">
            <p className="text-[10px] text-zinc-500">Fiche</p>
            <p className="text-zinc-200">
              {def.name}
              <span className="text-zinc-500"> · {[def.tier, def.types.join(', '), def.valeur].filter(Boolean).join(' · ')}</span>
              {def.url && (
                <a href={def.url} target="_blank" rel="noreferrer"
                   className="ml-2 text-[10px] text-zinc-500 hover:text-zinc-300" title="Fiche Notion">↗</a>
              )}
            </p>
          </div>
          <button onClick={() => setPicking(true)}
                  className="text-[10px] text-zinc-500 hover:text-orange-400 transition-colors pb-1.5">
            Changer de fiche
          </button>
          <button
            onClick={() => {
              if (!confirm(`Retirer ${m.nom || 'la monture'} de la fiche ? Les objets chargés et le harnachement reviennent dans l'inventaire.`)) return
              updateField('inventory', (character.inventory ?? []).map(({ onMount: _onMount, ...i }) => i))
              updateField('monture', undefined)
            }}
            className="text-[10px] text-zinc-600 hover:text-red-400 transition-colors pb-1.5"
          >
            Retirer
          </button>
        </div>
        {def.description && <p className="mt-2 text-[11px] text-zinc-500">{def.description}</p>}
      </Card>

      {/* ── État + Caractéristiques ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Card>
          <SectionTitle>État</SectionTitle>
          <div className="space-y-4">
            <StatBar
              label="Vie"
              current={pvCurrent}
              max={view.pvMax}
              barColor={getBarColor('hp', pvCurrent, view.pvMax)}
              onUpdate={(v) => set('pvCurrent', v)}
            />
            <StatBar
              label="Fatigue de route"
              current={m.fatigue}
              max={FATIGUE_MAX}
              barColor={getBarColor('fatigue', m.fatigue, FATIGUE_MAX)}
              warning={m.fatigue > 0 ? `${state.label} — ${state.effect}` : null}
              onUpdate={(v) => set('fatigue', v)}
            />
          </div>
          <div className="mt-4 rounded-lg border border-zinc-800 bg-[#0f0f0f] px-3 py-2 space-y-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-zinc-400">Lien avec le cavalier</span>
              <span className="ml-auto font-mono text-zinc-300">{Math.min(jours, lien)}/{lien} jours</span>
              <div className="flex items-center gap-1">
                <button onClick={() => set('joursEnsemble', Math.max(0, jours - 1))}
                  className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]">−</button>
                <button onClick={() => set('joursEnsemble', jours + 1)}
                  className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]">+</button>
              </div>
            </div>
            <p className={`text-[10px] ${familiere ? 'text-emerald-400' : 'text-zinc-600'}`}>
              {familiere
                ? 'Familière : Docilité −2 pour ce cavalier, elle vient quand il l\'appelle.'
                : `Chaque journée de voyage monté compte. Familière à ${lien} jours (10 − palier Animaux, min 5).`}
            </p>
          </div>
        </Card>

        <Card>
          <SectionTitle>Caractéristiques</SectionTitle>
          <Row label="Constitution (jet d'endurance)" value={def.constitution}
            sub={menager ? `+${menager} en route : Ménager (Animaux ${animauxLvl})` : undefined} />
          <Row label="Docilité (DC Animaux)" value={view.docilite.total} sub={sourcesText(view.docilite)} />
          <Row label="Armure" value={view.armure.total} sub={sourcesText(view.armure)} />
          <Row label="PV max" value={view.pvMax} />
          <div className="mt-3 rounded-lg border border-zinc-800 bg-[#0f0f0f] px-3 py-2 space-y-1.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-zinc-400">Contrôler la monture</span>
              <span className="ml-auto text-[11px] font-mono text-zinc-300">
                d20+{animauxLvl} contre {view.docilite.total}
              </span>
              <button
                onClick={copyAnimaux}
                title={animauxCmd}
                className={`px-2 py-0.5 rounded border text-[10px] transition-colors ${
                  copied ? 'border-emerald-700 text-emerald-400' : 'border-zinc-700 text-zinc-500 hover:border-zinc-500'
                }`}
              >
                {copied ? '✓ copié' : '🎲 copier'}
              </button>
            </div>
            <p className="text-[10px] text-zinc-600">
              {hasMountTrait(def, 'bete-guerre')
                ? 'Bête de guerre : ne panique pas en combat.'
                : 'En combat, jet à chaque tour où elle est menacée. Échec : elle se cabre ou fuit, le cavalier fait Acrobaties DC 12 ou tombe.'}
            </p>
          </div>
        </Card>
      </div>

      {/* ── Harnachement + Chargement ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Card>
          <SectionTitle>Harnachement</SectionTitle>
          {MOUNT_SLOTS.map((s) => <HarnessSlot key={s.id} slot={s.id} label={s.label} hint={s.hint} />)}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {capabilities.map((c) => (
              <span
                key={c.label}
                title={c.ok ? undefined : c.why}
                className={`text-[10px] px-2 py-0.5 rounded-full border ${
                  c.ok ? 'border-emerald-700 text-emerald-400' : 'border-zinc-700 text-zinc-600'
                }`}
              >
                {c.ok ? '✓' : '✗'} {c.label}{c.ok ? '' : ` — ${c.why}`}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-zinc-600">
            Le harnachement vient de la base Notion « Harnachement » : ajoute-le à l'inventaire comme un objet, puis équipe-le ici.
          </p>
        </Card>

        <CargoCard />
      </div>

      {/* ── Fiche de voyage ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card>
          <SectionTitle>Vitesse (allure normale)</SectionTitle>
          {TERRAINS.map((t) => (
            <Row key={t.id} label={t.label} value={def.vitesse[t.id] !== null ? `${def.vitesse[t.id]} km` : 'impraticable'} />
          ))}
        </Card>
        <Card>
          <SectionTitle>Charge</SectionTitle>
          <Row label="En selle (cavalier compris)" value={`${def.charge.selle} kg`} />
          <Row label="En bât" value={`${def.charge.bat} kg`} />
          <Row label="Tractée" value={`${def.charge.trait} kg`} />
        </Card>
        <Card>
          <SectionTitle>Entretien</SectionTitle>
          <Row label="Faim par jour" value={def.consommation.faim} />
          <Row label="Soif par jour" value={soif} sub={hasMountTrait(def, 'sobre') ? 'Sobre : divisée par 2' : undefined} />
          <Row label="Pâture" value={def.pature ? 'oui' : 'non'} />
          <div className="mt-2 space-y-0.5">
            {MOUNT_NIGHTS.map((n) => (
              <p key={n.id} className="text-[10px] text-zinc-600 flex justify-between">
                <span>{n.label}</span>
                <span className="font-mono">{n.delta > 0 ? `+${n.delta}` : n.delta === 0 ? '±0' : n.delta}</span>
              </p>
            ))}
          </div>
        </Card>
      </div>

      {/* ── Traits ── */}
      <Card>
        <SectionTitle>Traits</SectionTitle>
        {traits.length > 0 ? (
          <ul className="space-y-1">
            {traits.map((t) => (
              <li key={t.id} className="text-[11px] text-zinc-400">
                <span className="text-orange-300 font-semibold">{t.label}</span> — {t.effect}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-zinc-600 italic">Aucun trait.</p>
        )}
      </Card>

      {/* ── Notes ── */}
      <Card>
        <SectionTitle>Notes</SectionTitle>
        <textarea
          value={m.notes ?? ''}
          onChange={(e) => set('notes', e.target.value)}
          rows={3}
          placeholder="Caractère, origine, blessures…"
          className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1.5 text-xs text-zinc-200
                     focus:border-orange-600 outline-none resize-y"
        />
      </Card>
    </div>
  )
}
