import { create } from 'zustand'
import { loadItems, loadMounts } from '../engine/items'
import type { ItemDef, MountDef } from '../engine/items'

interface ItemsStore {
  items:   ItemDef[]
  mounts:  MountDef[]
  refresh: () => void
}

export const useItemsStore = create<ItemsStore>((set) => ({
  items:   loadItems(),
  mounts:  loadMounts(),
  refresh: () => set({ items: loadItems(), mounts: loadMounts() }),
}))
