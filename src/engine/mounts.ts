/**
 * Monture = instance (Character.monture) + fiche (MountDef, base Notion « Montures »)
 * + harnachement équipé (objets de l'inventaire, base Notion « Harnachement »).
 * Même principe que l'armure du personnage : les valeurs finales se calculent
 * à partir de ce qui est équipé.
 */
import type { Character, InventoryItem, Monture, StatBreakdown } from './types'
import type { ItemDef, MountDef, MountSlot } from './items'
import { MOUNT_SLOTS } from './items'
import { isFamiliere } from './travel'
import { getSkillBreakdown } from './dons'

/** Niveau effectif d'Animaux du personnage (points + dons). */
export function animauxLevel(character: Character): number {
  const base = (character.skills ?? {})['animaux'] ?? 0
  return getSkillBreakdown(base, character.dons ?? [], 'animaux', 'Survie').reduce((s, x) => s + x.value, 0)
}

export interface EquippedHarness {
  slot: MountSlot
  inst: InventoryItem
  def:  ItemDef
}

export interface CargoEntry {
  inst: InventoryItem
  def:  ItemDef
  kg:   number
}

export interface MountView {
  instance:  Monture
  def:       MountDef | null
  equipped:  Partial<Record<MountSlot, EquippedHarness>>
  pvMax:     number
  armure:    StatBreakdown
  docilite:  StatBreakdown
  cargo:     { entries: CargoEntry[]; kg: number; capacity: StatBreakdown }
  /** Peut-on la monter / la charger / l'atteler ? (fiche + harnachement) */
  canRide:   boolean
  canLoad:   boolean
  canPull:   boolean
}

/** Ids d'inventaire équipés sur la monture (harnachement). */
export function mountEquippedIds(character: Character): Set<string> {
  return new Set(Object.values(character.monture?.equipped ?? {}).filter((id): id is string => !!id))
}

/** L'objet est-il sur la monture (chargé ou équipé dessus) ? */
export function isOnMount(character: Character, inst: InventoryItem): boolean {
  if (!character.monture) return false
  return !!inst.onMount || mountEquippedIds(character).has(inst.id)
}

/** Inventaire porté par le personnage (sans ce qui est sur la monture). */
export function carriedInventory(character: Character): InventoryItem[] {
  return (character.inventory ?? []).filter((i) => !isOnMount(character, i))
}

function hasType(def: MountDef | null, type: string): boolean {
  return !!def && def.types.some((t) => t.toLowerCase() === type.toLowerCase())
}

export function resolveMount(character: Character, items: ItemDef[], mounts: MountDef[]): MountView | null {
  const instance = character.monture
  if (!instance) return null

  const def = mounts.find((m) => m.id === instance.defId) ?? null
  const inventory = character.inventory ?? []

  // Harnachement équipé (on ignore les références vers des objets disparus)
  const equipped: Partial<Record<MountSlot, EquippedHarness>> = {}
  for (const { id: slot } of MOUNT_SLOTS) {
    const instId = instance.equipped?.[slot]
    const inst   = instId ? inventory.find((i) => i.id === instId) : undefined
    const iDef   = inst ? items.find((d) => d.id === inst.itemId) : undefined
    if (inst && iDef) equipped[slot] = { slot, inst, def: iDef }
  }
  const harness = Object.values(equipped)

  // Armure : fiche + harnachement (barde…)
  const armureSources: StatBreakdown['sources'] = [{ label: 'Fiche', value: def?.armure ?? 0 }]
  for (const h of harness) {
    if (h.def.effects?.armor) armureSources.push({ label: h.def.name, value: h.def.effects.armor })
  }

  // Docilité : fiche + harnachement + lien avec le cavalier
  const dociliteSources: StatBreakdown['sources'] = [{ label: 'Fiche', value: def?.docilite ?? 10 }]
  for (const h of harness) {
    if (h.def.mountEffect?.docilite) dociliteSources.push({ label: h.def.name, value: h.def.mountEffect.docilite })
  }
  if (isFamiliere(instance, animauxLevel(character))) dociliteSources.push({ label: 'Lien (familière)', value: -2 })

  // Chargement : objets chargés sur la monture, contre sa charge en bât
  const entries: CargoEntry[] = inventory
    .filter((i) => i.onMount && !mountEquippedIds(character).has(i.id))
    .flatMap((inst) => {
      const iDef = items.find((d) => d.id === inst.itemId)
      return iDef ? [{ inst, def: iDef, kg: parseFloat((iDef.weight * inst.quantity).toFixed(2)) }] : []
    })
  const capacitySources: StatBreakdown['sources'] = [{ label: 'Fiche (bât)', value: def?.charge.bat ?? 0 }]
  if (def?.traits.includes('robuste')) {
    capacitySources.push({ label: 'Robuste (+50 %)', value: Math.round((def.charge.bat ?? 0) * 0.5) })
  }
  for (const h of harness) {
    if (h.def.mountEffect?.charge) capacitySources.push({ label: h.def.name, value: h.def.mountEffect.charge })
  }

  const sum = (src: StatBreakdown['sources']) => src.reduce((s, x) => s + x.value, 0)

  return {
    instance,
    def,
    equipped,
    pvMax:    def?.pv ?? 0,
    armure:   { total: sum(armureSources), sources: armureSources },
    docilite: { total: sum(dociliteSources), sources: dociliteSources },
    cargo: {
      entries,
      kg:       parseFloat(entries.reduce((s, e) => s + e.kg, 0).toFixed(2)),
      capacity: { total: sum(capacitySources), sources: capacitySources },
    },
    canRide: hasType(def, 'Selle') && !!equipped.selle,
    canLoad: !!equipped.bat,
    canPull: hasType(def, 'Trait') && !!equipped.harnais,
  }
}

/** État de charge : 'ok' · 'surcharge' (+4 au DC) · 'refus' (au-delà de 150 %, elle n'avance plus). */
export function cargoStatus(view: MountView): 'ok' | 'surcharge' | 'refus' {
  const cap = view.cargo.capacity.total
  if (view.cargo.kg <= cap) return 'ok'
  if (view.cargo.kg <= cap * 1.5) return 'surcharge'
  return 'refus'
}
