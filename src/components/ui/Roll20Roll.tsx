import { useState } from 'react'

/** Commande Roll20, même format que l'onglet Combat : `/gr 1d20+5 Animaux`. */
export function rollCommand(die: number, bonus: number, label: string): string {
  const mod = bonus > 0 ? `+${bonus}` : bonus < 0 ? `${bonus}` : ''
  return `/gr 1d${die}${mod} ${label}`
}

/**
 * Jet passé par Roll20 : un bouton copie la commande `/gr`, le joueur la colle dans
 * Roll20 puis saisit ici le total obtenu. `value` / `onChange` portent le résultat
 * du dé seul (total − bonus), null tant que la saisie est vide ou incohérente.
 */
export function Roll20Roll({ die, bonus = 0, label, value, onChange }: {
  die:      number
  bonus?:   number
  label:    string
  value:    number | null
  onChange: (natural: number | null) => void
}) {
  const command = rollCommand(die, bonus, label)
  const [copied, setCopied] = useState(false)
  const [text, setText]     = useState(value !== null ? String(value + bonus) : '')

  const total   = text.trim() === '' ? null : Number(text)
  const natural = total !== null && Number.isInteger(total) ? total - bonus : null
  const invalid = total !== null && (natural === null || natural < 1 || natural > die)

  function copy() {
    navigator.clipboard.writeText(command)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function handleChange(v: string) {
    setText(v)
    const t = v.trim() === '' ? null : Number(v)
    const n = t !== null && Number.isInteger(t) ? t - bonus : null
    onChange(n !== null && n >= 1 && n <= die ? n : null)
  }

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={copy}
        title={command}
        className={`px-2.5 py-1.5 rounded border text-xs font-bold transition-colors shrink-0 ${
          copied
            ? 'bg-emerald-700/40 border-emerald-700 text-emerald-400'
            : 'border-zinc-600 text-zinc-300 hover:border-orange-500 hover:text-orange-400'
        }`}
      >
        {copied ? '✓ copié' : `🎲 /gr 1d${die}${bonus > 0 ? `+${bonus}` : bonus < 0 ? bonus : ''}`}
      </button>
      <input
        type="number"
        inputMode="numeric"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Total"
        title={`Total affiché par Roll20 (entre ${1 + bonus} et ${die + bonus})`}
        className={`w-16 px-2 py-1 rounded bg-zinc-900 border text-xs font-mono text-zinc-100
                    focus:outline-none ${invalid ? 'border-red-600' : 'border-zinc-700 focus:border-orange-500'}`}
      />
      {invalid && <span className="text-[10px] text-red-400">entre {1 + bonus} et {die + bonus}</span>}
    </div>
  )
}
