import { useState } from 'react'
import { useCharacterStore } from '../../store/characterStore'
import { useItemsStore } from '../../store/itemsStore'
import { computeAllBonuses } from '../../engine/traits'
import { calcInventoryWeight } from '../../engine/stats'
import type { Monture } from '../../engine/types'
import {
  ALLURES, TERRAINS, DAILY_FAIM, DAILY_SOIF, FATIGUE_MAX,
  getAllure, getTerrain, getFatigueState, getMountState, getCharacterFatigue,
  clampFatigue, hungerThirstMalus, encumbranceMalus, isImmobilised,
  mountTerrain, mountAllowedAllures, hasMountTrait, mountDistance,
  buildCheck, isSuccess,
} from '../../engine/travel'
import { cargoStatus, resolveMount } from '../../engine/mounts'
import type { MountView } from '../../engine/mounts'
import type { AllureId, TerrainId, EnduranceCheck, RollModifier } from '../../engine/travel'

type Phase = 'setup' | 'resolve'

const TERRAIN_STYLE: Record<TerrainId, { icon: string; cls: string; selectedCls: string }> = {
  facile:    { icon: '🛣', cls: 'border-emerald-800 text-emerald-400 hover:bg-emerald-900/20', selectedCls: 'border-emerald-500 bg-emerald-900/30 text-emerald-200' },
  difficile: { icon: '🌲', cls: 'border-yellow-800 text-yellow-400 hover:bg-yellow-900/20',   selectedCls: 'border-yellow-500 bg-yellow-900/30 text-yellow-200' },
  hostile:   { icon: '⛰',  cls: 'border-red-900 text-red-400 hover:bg-red-900/20',            selectedCls: 'border-red-600 bg-red-900/30 text-red-200' },
}

const FATIGUE_TEXT = ['text-emerald-400', 'text-yellow-400', 'text-orange-400', 'text-red-400', 'text-red-500']

// ── Dé animé ──────────────────────────────────────────────────────────────────

function DiceRoller({ die, label, onRolled }: { die: number; label?: string; onRolled: (v: number) => void }) {
  const [display, setDisplay] = useState<number | null>(null)
  const [rolling, setRolling] = useState(false)
  const [done, setDone]       = useState(false)

  function handleRoll() {
    if (rolling || done) return
    const result = Math.floor(Math.random() * die) + 1
    setRolling(true)
    const start = Date.now()
    const id = setInterval(() => {
      setDisplay(Math.floor(Math.random() * die) + 1)
      if (Date.now() - start >= 900) {
        clearInterval(id)
        setDisplay(result)
        setRolling(false)
        setDone(true)
        onRolled(result)
      }
    }, 60)
  }

  if (!rolling && !done) {
    return (
      <button
        onClick={handleRoll}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-zinc-600
                   text-zinc-300 hover:border-orange-500 hover:text-orange-400 transition-colors text-xs"
      >
        <span>🎲</span> {label ?? `d${die}`}
      </button>
    )
  }

  return (
    <div className={`flex items-center gap-2 text-xs ${rolling ? 'animate-pulse' : ''}`}>
      <span className="font-mono text-lg font-bold text-white bg-zinc-800 border border-zinc-600
                       rounded w-8 h-8 flex items-center justify-center">
        {display}
      </span>
      <span className="text-zinc-500">/ d{die}</span>
    </div>
  )
}

// ── Petits composants ─────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold">{children}</p>
}

function Stepper({ value, onChange, min, max, width = 'w-8' }: {
  value: number; onChange: (v: number) => void; min: number; max: number; width?: string
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => onChange(Math.max(min, value - 1))}
        className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center justify-center text-xs"
      >−</button>
      <span className={`font-mono font-bold text-zinc-200 text-xs text-center ${width}`}>
        {value > 0 && min < 0 ? `+${value}` : value}
      </span>
      <button
        onClick={() => onChange(Math.min(max, value + 1))}
        className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center justify-center text-xs"
      >+</button>
    </div>
  )
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs transition-colors text-left ${
        checked
          ? 'border-teal-600 bg-teal-900/20 text-teal-300'
          : 'border-zinc-700 text-zinc-500 hover:border-zinc-500 hover:text-zinc-300'
      }`}
    >
      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
        checked ? 'border-teal-500 bg-teal-600' : 'border-zinc-600'
      }`}>
        {checked && <span className="text-black text-[10px] font-bold leading-none">✓</span>}
      </span>
      <span>{children}</span>
    </button>
  )
}

/** Ligne de jet : DC, détail des modificateurs, dé, résultat. */
function CheckRow({ title, check, roll, onRolled, failText }: {
  title:    string
  check:    EnduranceCheck
  roll:     number | null
  onRolled: (v: number) => void
  failText: string
}) {
  const success = roll !== null ? isSuccess(check, roll) : null
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
  return (
    <div className={`rounded-lg p-3 space-y-2 border ${
      success === false ? 'border-red-800/70 bg-red-950/15'
      : success === true ? 'border-emerald-800/60 bg-emerald-950/10'
      : 'border-zinc-700/80 bg-[#141414]'
    }`}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-bold text-zinc-200">{title}</span>
        <span className="ml-auto text-[11px] font-mono text-zinc-400">
          d20 {sign(check.bonus)} contre DC {check.dc}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-zinc-500">
        {check.modifiers.map((m, i) => (
          <span key={i}>{m.label} <span className="font-mono">{sign(m.value)}</span></span>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <DiceRoller die={20} label="d20" onRolled={onRolled} />
        {roll !== null && (
          <p className={`text-xs font-bold ${success ? 'text-emerald-400' : 'text-red-400'}`}>
            {roll + check.bonus} — {success ? 'Réussite' : `Échec · ${failText}`}
          </p>
        )}
      </div>
    </div>
  )
}

// ── Résumé de la monture ─────────────────────────────────────────────────────

/** Ouvre l'onglet Monture (la modale se ferme). */
function goToMountTab(onClose: () => void) {
  window.dispatchEvent(new CustomEvent('app:navigate', { detail: { tab: 'monture' } }))
  onClose()
}

function MountSummary({ view, onEdit }: { view: MountView; onEdit: () => void }) {
  const { instance: monture, def } = view
  const state = getMountState(monture.fatigue)
  return (
    <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs">
      <span>🐎</span>
      <span className="font-semibold text-zinc-200 truncate">{monture.nom || 'Monture'}</span>
      <span className="text-zinc-600 truncate">
        {def
          ? `${def.name} · Con ${def.constitution} · Doc ${view.docilite.total} · ${view.cargo.kg}/${view.cargo.capacity.total} kg`
          : 'fiche introuvable'}
      </span>
      <span className={`ml-auto text-[11px] shrink-0 ${FATIGUE_TEXT[clampFatigue(monture.fatigue)]}`}>
        {state.label}
      </span>
      <button onClick={onEdit} className="text-[10px] text-zinc-500 hover:text-orange-400 shrink-0 transition-colors">
        Modifier →
      </button>
    </div>
  )
}

// ── Modal principal ────────────────────────────────────────────────────────────

interface Rolls {
  animaux: number | null
  mount:   number | null
  rider:   number | null
  stress:  number | null
}
const NO_ROLLS: Rolls = { animaux: null, mount: null, rider: null, stress: null }

export function TravelModal({ onClose }: { onClose: () => void }) {
  const { character, updateField, addWound } = useCharacterStore()
  const { items, mounts } = useItemsStore()

  const view          = resolveMount(character, items, mounts)
  const monture       = character.monture
  const mountDef      = view?.def ?? null

  const [phase, setPhase]           = useState<Phase>('setup')
  const [terrain, setTerrain]       = useState<TerrainId | null>(null)
  const [allure, setAllure]         = useState<AllureId>('normale')
  const [horsRoute, setHorsRoute]   = useState(false)
  const [withMount, setWithMount]   = useState(!!mountDef)
  const [mounted, setMounted]       = useState(!!view?.canRide)
  const [manualMod, setManualMod]   = useState(0)
  const [rolls, setRolls]           = useState<Rolls>(NO_ROLLS)
  const [resolveKey, setResolveKey] = useState(0)

  const donBonuses   = computeAllBonuses(character)
  const effectiveCon = character.constitution + (donBonuses.characteristics?.constitution ?? 0)
  const fatigue      = getCharacterFatigue(character)
  const fatigueState = getFatigueState(fatigue)
  // Ce qui est chargé sur la monture n'est pas compté ici (calcInventoryWeight l'exclut)
  const kg           = calcInventoryWeight(character, items).total
  const animauxLvl   = (character.skills ?? {})['animaux'] ?? 0
  const orientLvl    = (character.skills ?? {})['orientation'] ?? 0

  // ── La monture voyage-t-elle, et le perso est-il en selle ? ─────────────────
  const cargo         = view ? cargoStatus(view) : 'ok'
  const mountBlocked  = !!monture && (monture.fatigue >= FATIGUE_MAX || cargo === 'refus')
  const mountTravels  = withMount && !!mountDef && !mountBlocked
  const isMounted     = mountTravels && mounted && !!view?.canRide

  // ── Allures autorisées ──────────────────────────────────────────────────────
  const footAllures: AllureId[] = fatigue >= 3 ? ['prudente', 'normale'] : ['prudente', 'normale', 'forcee']
  const allowedAllures: AllureId[] = isMounted
    ? mountAllowedAllures(monture!.fatigue)
    : mountTravels
      ? footAllures.filter((a) => mountAllowedAllures(monture!.fatigue).includes(a))
      : footAllures
  const effectiveAllure: AllureId = allowedAllures.includes(allure) ? allure : allowedAllures[allowedAllures.length - 1] ?? 'prudente'
  const allureDef = getAllure(effectiveAllure)

  const immobilised = isImmobilised(kg)

  // ── Construction des jets ───────────────────────────────────────────────────
  const terrainDef = terrain ? getTerrain(terrain) : null

  const mountTerrainId = terrain && mountDef ? mountTerrain(mountDef, terrain) : null
  const needsAnimaux   = isMounted && mountTerrainId === 'hostile'
  const animauxCheck   = view ? buildCheck(view.docilite.total, [{ label: 'Animaux', value: animauxLvl }]) : null
  const animauxFailed  = needsAnimaux && rolls.animaux !== null && !isSuccess(animauxCheck!, rolls.animaux)
  const onFoot         = !isMounted || animauxFailed

  function riderModifiers(walking: boolean): RollModifier[] {
    const mods: RollModifier[] = [{ label: 'Constitution', value: effectiveCon }]
    if (fatigueState.physicalMalus) mods.push({ label: fatigueState.label, value: fatigueState.physicalMalus })
    const ht = hungerThirstMalus(character.faim, character.soif)
    if (ht) mods.push(ht)
    if (walking) {
      const enc = encumbranceMalus(kg)
      if (enc) mods.push(enc)
    }
    if (manualMod) mods.push({ label: 'Autre', value: manualMod })
    return mods
  }

  // Jet du personnage : à pied, ou monté en allure forcée (DC −4)
  const riderMustRoll = onFoot ? fatigue < FATIGUE_MAX : effectiveAllure === 'forcee'
  const riderCheck = terrainDef && riderMustRoll
    ? buildCheck(
        terrainDef.dc + allureDef.dcMod + (onFoot ? 0 : -4),
        riderModifiers(onFoot),
      )
    : null

  // Jet de la monture : dès qu'elle voyage avec le groupe (montée, chargée ou menée)
  const mountCheck = mountTravels && mountTerrainId && mountDef
    ? buildCheck(
        getTerrain(mountTerrainId).dc + allureDef.dcMod
          - (hasMountTrait(mountDef, 'endurante') ? 2 : 0)
          + (cargo === 'surcharge' ? 4 : 0),
        [{ label: `Constitution (${monture!.nom || mountDef.name})`, value: mountDef.constitution }],
      )
    : null

  const forcedWhileExhausted = onFoot && fatigue >= FATIGUE_MAX
  const needsStress          = onFoot && fatigue >= 3

  const allResolved =
    (!needsAnimaux || rolls.animaux !== null) &&
    (!mountCheck   || rolls.mount   !== null) &&
    (!riderCheck   || rolls.rider   !== null) &&
    (!needsStress  || rolls.stress  !== null)

  // ── Résultats ───────────────────────────────────────────────────────────────
  const riderFailed  = !!riderCheck && rolls.rider !== null && !isSuccess(riderCheck, rolls.rider)
  const mountFailed  = !!mountCheck && rolls.mount !== null && !isSuccess(mountCheck, rolls.mount)
  const newFatigue   = clampFatigue(fatigue + (riderFailed ? 1 : 0))
  const newMountFat  = monture ? clampFatigue(monture.fatigue + (mountFailed ? 1 : 0)) : 0
  const faimCost     = Math.round(DAILY_FAIM * allureDef.consumption)
  const soifCost     = Math.round(DAILY_SOIF * allureDef.consumption)
  const newFaim      = Math.max(0, character.faim - faimCost)
  const newSoif      = Math.max(0, character.soif - soifCost)
  const stressGain   = rolls.stress ?? 0
  const newStress    = Math.min(200, character.stress + stressGain)
  const distance     = terrain ? allureDef.distance[terrain] : 0
  const mountKm      = terrain && mountDef ? mountDistance(mountDef, terrain, effectiveAllure) : null
  const distanceText = onFoot
    ? `≈ ${distance} km parcourus`
    : mountKm !== null ? `≈ ${mountKm} km parcourus (monture)` : 'Terrain impraticable pour la monture'

  // ── Actions ─────────────────────────────────────────────────────────────────
  function updateMonture(m: Monture | undefined) {
    updateField('monture', m)
  }

  function startResolve() {
    if (!terrain || immobilised) return
    setRolls(NO_ROLLS)
    setResolveKey((k) => k + 1)
    setPhase('resolve')
  }

  function apply() {
    updateField('fatigueRoute', newFatigue)
    updateField('faim', newFaim)
    updateField('soif', newSoif)
    if (stressGain > 0) updateField('stress', newStress)
    // Journée montée : fatigue de la monture + un jour de plus pour le lien
    if (monture && mountCheck) {
      updateMonture({
        ...monture,
        fatigue: newMountFat,
        joursEnsemble: (monture.joursEnsemble ?? 0) + (onFoot ? 0 : 1),
      })
    }
    if (forcedWhileExhausted) addWound('légère', 'Épuisement — marche forcée à bout', 0)
    onClose()
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-full max-w-lg mx-4 bg-[#111] border border-zinc-700 rounded-2xl shadow-2xl max-h-[92vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 shrink-0">
          <h2 className="text-sm font-bold text-zinc-100 uppercase tracking-widest">
            Journée de voyage
            {phase === 'resolve' && terrainDef && (
              <span className="ml-2 text-zinc-400 normal-case font-normal text-xs">
                {terrainDef.label} · {allureDef.label}{isMounted ? ' · monté' : ''}
              </span>
            )}
          </h2>
          <button onClick={onClose} className="text-zinc-600 hover:text-zinc-300 text-xl leading-none transition-colors">×</button>
        </div>

        <div className="p-5 overflow-y-auto">

          {/* ──────────────── Phase 1 : Configuration ──────────────── */}
          {phase === 'setup' && (
            <div className="space-y-5">

              {/* État actuel */}
              <div className="flex items-center gap-3 text-xs bg-zinc-900/70 rounded-lg px-3 py-2 border border-zinc-800">
                <span className="text-zinc-500">Fatigue de route :</span>
                <span className={`font-bold ${FATIGUE_TEXT[fatigue]}`}>{fatigue} · {fatigueState.label}</span>
                <span className="ml-auto text-[10px] text-zinc-600 text-right">{fatigueState.effect}</span>
              </div>

              {/* Terrain */}
              <div className="space-y-2">
                <SectionLabel>Terrain</SectionLabel>
                <div className="grid grid-cols-3 gap-2">
                  {TERRAINS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTerrain(t.id)}
                      className={`flex flex-col items-center py-3 rounded-lg border transition-colors ${
                        terrain === t.id ? TERRAIN_STYLE[t.id].selectedCls : TERRAIN_STYLE[t.id].cls
                      }`}
                    >
                      <span className="text-xl mb-1">{TERRAIN_STYLE[t.id].icon}</span>
                      <span className="text-[11px] font-semibold">{t.label} · DC {t.dc}</span>
                      <span className="text-[10px] opacity-60 mt-0.5 text-center px-1">{t.examples}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Allure */}
              <div className="space-y-2">
                <SectionLabel>Allure</SectionLabel>
                <div className="grid grid-cols-3 gap-2">
                  {ALLURES.map((a) => {
                    const allowed = allowedAllures.includes(a.id)
                    return (
                      <button
                        key={a.id}
                        disabled={!allowed}
                        onClick={() => setAllure(a.id)}
                        className={`flex flex-col items-center py-2 rounded-lg border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                          effectiveAllure === a.id
                            ? 'border-orange-500 bg-orange-900/30 text-orange-200'
                            : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                        }`}
                      >
                        <span className="text-xs font-bold">{a.label}</span>
                        <span className="text-[10px] opacity-70 font-mono">
                          DC {a.dcMod > 0 ? `+${a.dcMod}` : a.dcMod === 0 ? '±0' : a.dcMod}
                          {terrain ? ` · ${a.distance[terrain]} km` : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="text-[10px] text-zinc-600">{allureDef.effects}</p>
              </div>

              {/* Hors route */}
              <div className="space-y-2">
                <Toggle checked={horsRoute} onChange={setHorsRoute}>
                  Hors route — le guide doit s'orienter
                </Toggle>
                {horsRoute && terrainDef && (
                  <p className="text-[10px] text-zinc-500 pl-1">
                    Le guide lance <span className="text-zinc-300">Orientation & Temps</span> contre DC {terrainDef.dc}
                    {' '}(ton niveau : {orientLvl}, carte +2). Échec : moitié de la distance · échec de 10+ : perdus.
                  </p>
                )}
              </div>

              {/* Monture */}
              <div className="space-y-2">
                <SectionLabel>Monture</SectionLabel>
                {view ? (
                  <>
                    <MountSummary view={view} onEdit={() => goToMountTab(onClose)} />
                    {!mountDef ? (
                      <p className="text-[10px] text-orange-400 pl-1">
                        Fiche de la monture introuvable : choisis-la dans l'onglet Monture.
                      </p>
                    ) : (
                      <>
                        <Toggle checked={withMount} onChange={setWithMount}>
                          La monture voyage avec le groupe — elle fait son jet d'endurance
                        </Toggle>
                        {withMount && (
                          <Toggle checked={mounted && view.canRide} onChange={setMounted}>
                            En selle{view.canRide ? ' — le cavalier ne lance qu\'en allure forcée' : ' (il faut une bête de selle avec une selle équipée)'}
                          </Toggle>
                        )}
                        {withMount && monture!.fatigue >= FATIGUE_MAX && (
                          <p className="text-[10px] text-red-400 pl-1">
                            {monture!.nom || 'La monture'} est à bout et refuse d'avancer : le groupe part sans elle.
                          </p>
                        )}
                        {withMount && cargo === 'refus' && (
                          <p className="text-[10px] text-red-400 pl-1">
                            Chargée à plus de 150 % : elle refuse d'avancer. Décharge-la dans l'onglet Monture.
                          </p>
                        )}
                        {mountTravels && cargo === 'surcharge' && (
                          <p className="text-[10px] text-orange-400 pl-1">Surchargée : +4 au DC de son jet.</p>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <button
                    onClick={() => goToMountTab(onClose)}
                    className="w-full py-2 text-xs text-zinc-500 hover:text-zinc-200 border border-dashed
                               border-zinc-700 hover:border-zinc-500 rounded-lg transition-colors"
                  >
                    + Ajouter une monture (onglet Monture)
                  </button>
                )}
              </div>

              {/* Modificateur libre */}
              <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                <span>Autre modificateur (stress, blessures…)</span>
                <Stepper value={manualMod} onChange={setManualMod} min={-10} max={10} />
              </div>

              {/* Avertissements */}
              {immobilised && (
                <p className="text-[11px] text-red-400">
                  ⚠ Plus de 20 kg portés : le personnage est immobilisé. Allège le sac ou charge la monture.
                </p>
              )}
              {!isMounted && fatigue >= FATIGUE_MAX && (
                <p className="text-[11px] text-red-400">
                  ⚠ À bout : marcher une journée de plus inflige une blessure légère automatique.
                </p>
              )}

              {/* Actions */}
              <div className="flex gap-2">
                <button
                  onClick={onClose}
                  className="px-3 py-2 text-xs text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-lg transition-colors"
                >
                  Annuler
                </button>
                <button
                  onClick={startResolve}
                  disabled={!terrain || immobilised}
                  className="flex-1 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-40
                             text-black text-xs font-bold rounded-lg transition-colors"
                >
                  Résoudre la journée →
                </button>
              </div>
            </div>
          )}

          {/* ──────────────── Phase 2 : Résolution ──────────────── */}
          {phase === 'resolve' && terrainDef && (
            <div className="space-y-3" key={resolveKey}>

              {needsAnimaux && animauxCheck && (
                <CheckRow
                  title={`Animaux — garder ${monture!.nom || 'la monture'} en terrain Hostile`}
                  check={animauxCheck}
                  roll={rolls.animaux}
                  onRolled={(v) => setRolls((r) => ({ ...r, animaux: v }))}
                  failText="il faut descendre et mener la bête à pied"
                />
              )}

              {mountCheck && (!needsAnimaux || rolls.animaux !== null) && (
                <CheckRow
                  title={`Endurance — ${monture!.nom || 'monture'}`}
                  check={mountCheck}
                  roll={rolls.mount}
                  onRolled={(v) => setRolls((r) => ({ ...r, mount: v }))}
                  failText="+1 cran de fatigue pour la monture"
                />
              )}

              {riderCheck && (!needsAnimaux || rolls.animaux !== null) && (
                <CheckRow
                  title={onFoot ? 'Endurance de route — à pied' : 'Endurance de route — cavalier en allure forcée'}
                  check={riderCheck}
                  roll={rolls.rider}
                  onRolled={(v) => setRolls((r) => ({ ...r, rider: v }))}
                  failText="+1 cran de Fatigue de route"
                />
              )}

              {!riderCheck && !onFoot && (
                <p className="text-xs text-zinc-500 px-1">Le cavalier ne fait pas de jet d'endurance aujourd'hui.</p>
              )}

              {forcedWhileExhausted && (
                <p className="text-xs text-red-400 px-1">
                  À bout : pas de jet, la journée de marche forcée inflige une blessure légère.
                </p>
              )}

              {needsStress && (
                <div className="rounded-lg p-3 space-y-2 border border-orange-800/50 bg-orange-950/10">
                  <p className="text-xs font-bold text-orange-400">Stress — {fatigueState.label} : +1d10</p>
                  <div className="flex items-center gap-3">
                    <DiceRoller die={10} onRolled={(v) => setRolls((r) => ({ ...r, stress: v }))} />
                    {rolls.stress !== null && (
                      <p className="text-xs font-semibold text-orange-300">+{rolls.stress} stress</p>
                    )}
                  </div>
                </div>
              )}

              {/* Récapitulatif */}
              {allResolved && (
                <div className="border-t border-zinc-800 pt-3 space-y-1.5">
                  <SectionLabel>Résumé</SectionLabel>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span className={newFatigue > fatigue ? 'text-orange-400 font-bold' : 'text-zinc-400'}>
                      Fatigue {fatigue} → {newFatigue} ({getFatigueState(newFatigue).label})
                    </span>
                    {mountCheck && monture && (
                      <span className={newMountFat > monture.fatigue ? 'text-orange-400 font-bold' : 'text-zinc-400'}>
                        {monture.nom || 'Monture'} {monture.fatigue} → {newMountFat} ({getMountState(newMountFat).label})
                      </span>
                    )}
                    <span className="text-zinc-500">Faim −{faimCost}</span>
                    <span className="text-zinc-500">Soif −{soifCost}</span>
                    {stressGain > 0 && <span className="text-orange-400 font-semibold">Stress +{stressGain}</span>}
                    {forcedWhileExhausted && <span className="text-red-400 font-bold">+1 blessure légère</span>}
                    <span className="text-zinc-500">
                      {distanceText}
                      {horsRoute && ' (si orientation réussie)'}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-600">
                    La nuit se résout avec « Résoudre le Repos » : le NR fait remonter ou baisser la fatigue.
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => setPhase('setup')}
                  className="px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-200 border border-zinc-800 rounded-lg transition-colors"
                >
                  ← Retour
                </button>
                <button
                  onClick={apply}
                  disabled={!allResolved}
                  className="flex-1 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40
                             text-black text-xs font-bold rounded-lg transition-colors"
                >
                  Appliquer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
