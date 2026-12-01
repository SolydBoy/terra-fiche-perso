/**
 * Source de vérité des items.
 * Priorité : localStorage (dernier sync browser) > items.json (bundlé au build).
 */

import rawData from '../data/items.json'

// ─── Types ────────────────────────────────────────────────────────────────────

export type VolumeSize = 'petit' | 'moyen' | 'grand' | 'très grand'

export type ItemCategory =
  | 'Monnaie'
  | 'Arme'
  | 'Couvre-chef' | 'Haut' | 'Pantalon' | 'Chaussure' | 'Veste'
  | 'Survêtement' | 'Armure' | 'Accessoire'
  | 'Nourriture' | 'Santé' | 'Munition'
  | 'Object de valeur' | 'Outils' | 'Craft'
  | 'Lumière' | "Element d'intéret" | 'Autre'
  | 'Harnachement'

export type EquipmentSlot = 'tête' | 'torse' | 'jambes' | 'pieds' | 'mains' | 'veste' | 'dos'

/** Emplacements d'équipement d'une monture (base Notion « Harnachement », colonne Emplacement) */
export type MountSlot = 'selle' | 'bat' | 'harnais' | 'armure'

export const MOUNT_SLOTS: { id: MountSlot; label: string; hint: string }[] = [
  { id: 'selle',   label: 'Selle',   hint: 'Nécessaire pour la monter' },
  { id: 'bat',     label: 'Bât',     hint: 'Nécessaire pour la charger (bât, sacoches)' },
  { id: 'harnais', label: 'Harnais', hint: 'Nécessaire pour tirer un chariot' },
  { id: 'armure',  label: 'Armure',  hint: 'Barde : ajoute de l\'armure' },
]

/** Effets d'un harnachement sur la monture qui le porte */
export interface MountItemEffect {
  docilite?: number   // modifie le DC du jet d'Animaux
  charge?:   number   // kg de chargement en plus
}

/**
 * Fiche de monture (base Notion « Montures »). Le personnage n'en garde qu'une instance
 * (voir Monture dans engine/types.ts), comme pour les objets.
 */
export interface MountDef {
  id:           string
  notionId?:    string
  name:         string
  types:        string[]            // Selle, Bât, Trait
  tier?:        string
  valeur?:      string
  description?: string
  constitution: number
  pv:           number
  armure:       number
  vitesse:      { facile: number | null; difficile: number | null; hostile: number | null }
  charge:       { selle: number; bat: number; trait: number }
  consommation: { faim: number; soif: number }
  pature:       boolean
  docilite:     number
  traits:       string[]            // ids de MOUNT_TRAITS (engine/travel.ts)
  url?:         string
}

/** Catégories avec slot exclusif (un seul item équipé à la fois) */
export const CLOTHING_SLOT: Partial<Record<ItemCategory, EquipmentSlot>> = {
  'Couvre-chef': 'tête',
  'Haut':        'torse',
  'Pantalon':    'jambes',
  'Chaussure':   'pieds',
  'Veste':       'veste',
}

/** Catégories pouvant avoir plusieurs items équipés simultanément */
export const MULTI_EQUIP_CATEGORIES = new Set<ItemCategory>(['Armure', 'Survêtement', 'Accessoire'])

/** Catégories dont les exemplaires s'empilent sur une seule ligne (quantité) */
export const STACKABLE_CATEGORIES = new Set<ItemCategory>(['Monnaie', 'Munition', 'Nourriture', 'Craft', 'Santé'])

/**
 * Empilable ? Calculé à l'exécution (et pas seulement au sync Notion) pour que
 * les objets déjà en cache profitent des règles à jour sans resynchroniser.
 */
export function isStackable(def: Pick<ItemDef, 'stackable' | 'category' | 'consumeEffect'>): boolean {
  return !!def.stackable || STACKABLE_CATEGORIES.has(def.category) || !!def.consumeEffect
}

export interface ItemEffects {
  armor?:        number
  defenseBonus?: number
}

export interface PassiveEffect {
  weightBonus?: number
  moyenSlots?:  number
  grandSlots?:  number
}

export interface ConsumableEffect {
  hp?:     number
  faim?:   number
  soif?:   number
  stress?: number
}

/** Une attaque nommée avec ses propres coûts PE/fatigue */
export interface AttackDef {
  name?:        string
  description?: string
  damage?:      string
  effect?:      string
  damage5?:     string
  effect5?:     string
  damage10?:    string
  effect10?:    string
  peUseCost?:   number
  fatigueCost?: number
}

export interface ItemDef {
  id:             string
  notionId?:      string
  name:           string
  weight:         number
  volume:         VolumeSize
  category:       ItemCategory
  labels:         string[]
  description?:   string
  stackable?:     boolean
  slot?:          EquipmentSlot
  effects?:       ItemEffects
  combatSkillId?: string
  damage?:        string
  effect?:        string
  damage5?:       string
  effect5?:       string
  damage10?:      string
  effect10?:      string
  /** PE dépensés pour déclencher l'attaque (attaque unique) */
  peUseCost?:     number
  /** Fatigue générée par l'attaque (attaque unique) */
  fatigueCost?:   number
  /** Plusieurs attaques nommées — prend le dessus sur damage/peUseCost/fatigueCost */
  attacks?:       AttackDef[]
  consumeEffect?:   ConsumableEffect
  passiveEffect?:   PassiveEffect
  statModifiers?:   Record<string, number>
  monetarySystem?:  string
  monetaryValue?:  number
  /** Harnachement : emplacement sur la monture */
  mountSlot?:      MountSlot
  /** Harnachement : effets sur la monture (l'armure passe par effects.armor) */
  mountEffect?:    MountItemEffect
  url?:            string
}

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Arme',
  'Couvre-chef', 'Haut', 'Pantalon', 'Chaussure', 'Veste',
  'Survêtement', 'Armure', 'Accessoire',
  'Nourriture', 'Santé', 'Munition',
  'Object de valeur', 'Outils', 'Craft',
  'Lumière', "Element d'intéret", 'Autre',
  'Harnachement',
  'Monnaie',
]

// ─── Data — localStorage > items.json bundlé ─────────────────────────────────

export function loadItems(): ItemDef[] {
  try {
    const raw = localStorage.getItem('notion_items_cache')
    if (raw) {
      const { items } = JSON.parse(raw) as { items: ItemDef[] }
      if (Array.isArray(items) && items.length > 0) return items
    }
  } catch { /* ignore */ }
  return (rawData as unknown as { items: ItemDef[] }).items
}

export const ITEMS_LIST: ItemDef[] = loadItems()

/** Fiches de montures — même priorité : localStorage (dernier sync) > items.json bundlé. */
export function loadMounts(): MountDef[] {
  try {
    const raw = localStorage.getItem('notion_items_cache')
    if (raw) {
      const { mounts } = JSON.parse(raw) as { mounts?: MountDef[] }
      if (Array.isArray(mounts) && mounts.length > 0) return mounts
    }
  } catch { /* ignore */ }
  return (rawData as unknown as { mounts?: MountDef[] }).mounts ?? []
}
