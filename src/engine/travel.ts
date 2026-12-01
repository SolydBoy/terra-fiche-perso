/**
 * Règles de voyage v2 — « Les déplacements » et « Les montures et véhicules » (Notion).
 *
 * Une journée = une allure + un jet d'endurance de route (d20 + Constitution contre le DC du terrain).
 * La Fatigue de route est un état à 5 crans (0 Dispos → 4 À bout), récupéré la nuit selon le NR.
 */
import type { Character, Monture } from './types'
import type { MountDef } from './items'

// ── Terrains ─────────────────────────────────────────────────────────────────

export type TerrainId = 'facile' | 'difficile' | 'hostile'

export interface TerrainDef {
  id:       TerrainId
  label:    string
  examples: string
  dc:       number
}

export const TERRAINS: TerrainDef[] = [
  { id: 'facile',    label: 'Facile',    examples: 'Route, piste, plaine',            dc: 10 },
  { id: 'difficile', label: 'Difficile', examples: 'Forêt, collines, steppe, marais', dc: 14 },
  { id: 'hostile',   label: 'Hostile',   examples: 'Montagne, désert, jungle',         dc: 18 },
]

export function getTerrain(id: TerrainId): TerrainDef {
  return TERRAINS.find((t) => t.id === id)!
}

// ── Allures ──────────────────────────────────────────────────────────────────

export type AllureId = 'prudente' | 'normale' | 'forcee'

export interface AllureDef {
  id:             AllureId
  label:          string
  dcMod:          number
  /** Distance à pied par jour, par terrain (km) */
  distance:       Record<TerrainId, number>
  /** Multiplicateur de consommation de faim et de soif */
  consumption:    number
  effects:        string
}

export const ALLURES: AllureDef[] = [
  {
    id: 'prudente', label: 'Prudente', dcMod: -4,
    distance: { facile: 20, difficile: 12, hostile: 8 }, consumption: 1,
    effects: '+2 Perception et Furtivité · les montures paissent',
  },
  {
    id: 'normale', label: 'Normale', dcMod: 0,
    distance: { facile: 30, difficile: 20, hostile: 12 }, consumption: 1,
    effects: '—',
  },
  {
    id: 'forcee', label: 'Forcée', dcMod: 4,
    distance: { facile: 40, difficile: 28, hostile: 16 }, consumption: 1.5,
    effects: 'Faim et soif ×1,5 · −2 Perception',
  },
]

export function getAllure(id: AllureId): AllureDef {
  return ALLURES.find((a) => a.id === id)!
}

/** Consommation journalière de base (règle « La faim la soif ») */
export const DAILY_FAIM = 40
export const DAILY_SOIF = 50

// ── Fatigue de route ─────────────────────────────────────────────────────────

export const FATIGUE_MAX = 4

export interface FatigueState {
  level:        number
  label:        string
  effect:       string
  /** Malus appliqué aux jets physiques (dont le jet d'endurance) */
  physicalMalus: number
}

export const FATIGUE_STATES: FatigueState[] = [
  { level: 0, label: 'Dispos',  effect: 'Aucun effet', physicalMalus: 0 },
  { level: 1, label: 'Fatigué', effect: '−1 aux jets physiques', physicalMalus: -1 },
  { level: 2, label: 'Éreinté', effect: '−2 jets physiques, −1 jets mentaux · le stress ne baisse plus en marchant', physicalMalus: -2 },
  { level: 3, label: 'Épuisé',  effect: '−3 à tous les jets · pas d\'allure forcée · −2 PE max · +1d10 stress par journée de marche', physicalMalus: -3 },
  { level: 4, label: 'À bout',  effect: 'Ne marche plus seul · forcer une journée = blessure légère', physicalMalus: -3 },
]

export function clampFatigue(level: number): number {
  return Math.max(0, Math.min(FATIGUE_MAX, level))
}

export function getFatigueState(level: number): FatigueState {
  return FATIGUE_STATES[clampFatigue(level)]
}

/** Fatigue de route du personnage (les anciennes sauvegardes n'ont pas le champ). */
export function getCharacterFatigue(character: Character): number {
  return clampFatigue(character.fatigueRoute ?? 0)
}

/** Effet d'une nuit sur la Fatigue de route, selon le Niveau de Repos. */
export function fatigueDeltaFromNR(nr: number): number {
  if (nr <= -2) return 1
  if (nr <= 0)  return 0
  if (nr <= 2)  return -1
  return -2
}

// ── Malus automatiques du jet d'endurance ────────────────────────────────────

export interface RollModifier {
  label: string
  value: number
}

/** Malus physique de faim/soif (on prend la jauge la plus basse). */
export function hungerThirstMalus(faim: number, soif: number): RollModifier | null {
  const worst = Math.min(faim, soif)
  if (worst < 25) return { label: 'Faim / soif extrême', value: -4 }
  if (worst < 75) return { label: 'Faim / soif sérieuse', value: -2 }
  return null
}

/** Malus d'encombrement à tous les jets (le −1 Dextérité de 5–10 kg ne compte pas ici). */
export function encumbranceMalus(kg: number): RollModifier | null {
  if (kg > 15) return { label: `Encombrement (${kg} kg)`, value: -3 }
  if (kg > 10) return { label: `Encombrement (${kg} kg)`, value: -2 }
  return null
}

export function isImmobilised(kg: number): boolean {
  return kg > 20
}

// ── Montures ─────────────────────────────────────────────────────────────────

export const MOUNT_STATES: FatigueState[] = [
  { level: 0, label: 'Dispose',  effect: 'Aucun effet', physicalMalus: 0 },
  { level: 1, label: 'Fatiguée', effect: 'Aucun effet', physicalMalus: 0 },
  { level: 2, label: 'Éreintée', effect: 'Allure forcée impossible', physicalMalus: 0 },
  { level: 3, label: 'Épuisée',  effect: 'Charge ÷2 · allure prudente seulement', physicalMalus: 0 },
  { level: 4, label: 'À bout',   effect: 'Refuse d\'avancer (la forcer : Constitution DC 14 ou boiterie)', physicalMalus: 0 },
]

export function getMountState(level: number): FatigueState {
  return MOUNT_STATES[clampFatigue(level)]
}

export interface MountTraitDef {
  id:     string
  label:  string
  effect: string
}

/** Bibliothèque de traits de monture — à compléter avec les créatures du monde. */
export const MOUNT_TRAITS: MountTraitDef[] = [
  { id: 'pied-sur',     label: 'Pied sûr',       effect: 'Le terrain Hostile compte comme Difficile pour elle' },
  { id: 'sobre',        label: 'Sobre',          effect: 'Soif divisée par 2' },
  { id: 'endurante',    label: 'Endurante',      effect: '−2 au DC de son jet d\'endurance' },
  { id: 'rapide',       label: 'Rapide',         effect: '+10 km par jour en terrain Facile' },
  { id: 'robuste',      label: 'Robuste',        effect: '+50 % de charge' },
  { id: 'patureuse',    label: 'Pâtureuse',      effect: 'Peut paître même à allure normale' },
  { id: 'nerveuse',     label: 'Nerveuse',       effect: 'Docilité +4 face au bruit, aux armes à feu et au feu' },
  { id: 'tetue',        label: 'Têtue',          effect: 'Une fois par jour, le MJ peut exiger un jet d\'Animaux pour repartir' },
  { id: 'bete-guerre',  label: 'Bête de guerre', effect: 'Ne panique pas en combat et peut attaquer' },
  { id: 'nocturne',     label: 'Nocturne',       effect: 'Voyage de nuit sans malus' },
  { id: 'froid',        label: 'Adaptée au froid',   effect: 'Ignore le malus climatique du froid' },
  { id: 'chaleur',      label: 'Adaptée à la chaleur', effect: 'Ignore le malus climatique de la chaleur' },
  { id: 'charognarde',  label: 'Charognarde',    effect: 'Se nourrit de viande à la place du fourrage' },
]

type MountTraitsOnly = Pick<MountDef, 'traits'>

export function hasMountTrait(def: MountTraitsOnly, id: string): boolean {
  return (def.traits ?? []).includes(id)
}

/** Terrain effectif pour la monture (Pied sûr : Hostile → Difficile). */
export function mountTerrain(monture: MountTraitsOnly, terrain: TerrainId): TerrainId {
  if (terrain === 'hostile' && hasMountTrait(monture, 'pied-sur')) return 'difficile'
  return terrain
}

/** Allures autorisées par l'état de la monture. */
export function mountAllowedAllures(fatigue: number): AllureId[] {
  if (fatigue >= 4) return []
  if (fatigue >= 3) return ['prudente']
  if (fatigue >= 2) return ['prudente', 'normale']
  return ['prudente', 'normale', 'forcee']
}

export type MountNight = 'rien' | 'rationnee' | 'nourrie' | 'ecurie'

export const MOUNT_NIGHTS: { id: MountNight; label: string; delta: number }[] = [
  { id: 'rien',      label: 'Ni eau ni nourriture', delta: 1 },
  { id: 'rationnee', label: 'Rationnée',            delta: 0 },
  { id: 'nourrie',   label: 'Nourrie et abreuvée',  delta: -1 },
  { id: 'ecurie',    label: 'Écurie / relais',      delta: -2 },
]

// ── Compétence Animaux ───────────────────────────────────────────────────────

/** Palier d'Animaux : +1 tous les 4 niveaux (0 à +5 pour une compétence de 0 à 20). */
export function animauxPalier(level: number): number {
  return Math.max(0, Math.floor(level / 4))
}

/** DC du jet de soins au bivouac (d20 + Animaux). */
export const SOINS_BIVOUAC_DC = 15

/** Nuits que des soins réussis peuvent améliorer d'un cran (jamais au-delà de « nourrie »). */
const SOINS_UPGRADE: Partial<Record<MountNight, MountNight>> = { rien: 'rationnee', rationnee: 'nourrie' }

export function canImproveMountNight(night: MountNight): boolean {
  return night in SOINS_UPGRADE
}

export function improvedMountNight(night: MountNight): MountNight {
  return SOINS_UPGRADE[night] ?? night
}

/** Jours de voyage ensemble pour que la monture devienne familière (Docilité −2 pour ce cavalier). */
export const LIEN_JOURS     = 10
export const LIEN_JOURS_MIN = 5

/** 10 jours moins le palier d'Animaux du cavalier, minimum 5. */
export function lienJours(animaux = 0): number {
  return Math.max(LIEN_JOURS_MIN, LIEN_JOURS - animauxPalier(animaux))
}

export function isFamiliere(monture: Monture, animaux = 0): boolean {
  return (monture.joursEnsemble ?? 0) >= lienJours(animaux)
}

/**
 * Distance par jour d'une monture : sa vitesse (allure normale) ajustée au même ratio
 * que la marche à pied pour l'allure choisie, +10 km en Facile si Rapide.
 * null = terrain impraticable ou vitesse non renseignée.
 */
export function mountDistance(def: Pick<MountDef, 'traits' | 'vitesse'>, terrain: TerrainId, allure: AllureId): number | null {
  const base = def.vitesse?.[mountTerrain(def, terrain)] ?? null
  if (base === null || base === undefined) return null
  const ratio = getAllure(allure).distance[terrain] / getAllure('normale').distance[terrain]
  const bonus = terrain === 'facile' && hasMountTrait(def, 'rapide') ? 10 : 0
  return Math.round(base * ratio) + bonus
}

// ── Jet d'endurance ──────────────────────────────────────────────────────────

export interface EnduranceCheck {
  dc:        number
  modifiers: RollModifier[]
  /** Somme des modificateurs ajoutés au d20 (Constitution comprise) */
  bonus:     number
}

export function buildCheck(dc: number, modifiers: RollModifier[]): EnduranceCheck {
  return { dc, modifiers, bonus: modifiers.reduce((s, m) => s + m.value, 0) }
}

export function isSuccess(check: EnduranceCheck, d20: number): boolean {
  return d20 + check.bonus >= check.dc
}
