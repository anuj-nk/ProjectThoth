'use client'

// ============================================
// TaggedTopicsEditor
// Chip-based editor for an SME's tagged_topics. UI hides the `dimension` field
// (backend-only); user just sees chips + interacts with core/familiar toggle.
//
// UX:
//   • Each tag rendered as a chip. ⭐ + dark color = is_core; plain = familiar with.
//   • Click chip → toggle is_core.
//   • ✕ → remove.
//   • Combobox input → suggest existing tags from pool (prevent synonym sprawl);
//     Enter on raw text creates a new tag with is_new=true.
// ============================================

import { useEffect, useRef, useState } from 'react'
import type { TaggedTopic, TopicDimension } from '@/lib/tagged-topics'

interface TagSuggestion {
  value: string
  dimension: TopicDimension
  count: number
  departments: string[]
}

interface Props {
  tagged: TaggedTopic[]
  onChange: (next: TaggedTopic[]) => void
  /** SME's resolved department — used as a hint for the default dimension on user-added tags */
  department?: string
}

const DEFAULT_DIMENSION_BY_DEPT: Record<string, TopicDimension> = {
  legal: 'topic',  // catch-all for legal-added tags (LLM will extract specific ones)
}

export default function TaggedTopicsEditor({ tagged, onChange, department }: Props) {
  const [input, setInput] = useState('')
  const [suggestions, setSuggestions] = useState<TagSuggestion[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Fetch tag suggestions when input changes (debounced)
  useEffect(() => {
    if (!input.trim()) { setSuggestions([]); return }
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/taxonomy/tags?q=${encodeURIComponent(input.trim())}`)
        const data = await res.json()
        // Exclude tags the user has already added
        const existingValues = new Set(tagged.map(t => t.value.toLowerCase()))
        const filtered = (data.tags || []).filter(
          (s: TagSuggestion) => !existingValues.has(s.value.toLowerCase())
        )
        setSuggestions(filtered)
      } catch { setSuggestions([]) }
    }, 200)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [input, tagged])

  // --- Mutators ---
  function toggleCore(index: number) {
    const next = [...tagged]
    next[index] = { ...next[index], is_core: !next[index].is_core }
    onChange(next)
  }

  function removeTag(index: number) {
    const next = tagged.filter((_, i) => i !== index)
    onChange(next)
  }

  function addTag(suggestion?: TagSuggestion) {
    const value = (suggestion?.value || input.trim())
    if (!value) return
    // Skip if duplicate (case-insensitive)
    if (tagged.some(t => t.value.toLowerCase() === value.toLowerCase())) {
      setInput('')
      setShowSuggestions(false)
      return
    }
    const newTag: TaggedTopic = {
      value,
      dimension: suggestion?.dimension || DEFAULT_DIMENSION_BY_DEPT[department || ''] || 'topic',
      is_core: true,
      is_new: !suggestion,    // suggestions are existing; user-typed = new
    }
    onChange([...tagged, newTag])
    setInput('')
    setShowSuggestions(false)
    inputRef.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      addTag()
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
    }
  }

  // --- Styles ---
  const chipBase: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '6px 10px 6px 12px',
    borderRadius: 999,
    fontSize: 13,
    cursor: 'pointer',
    userSelect: 'none',
    border: '1px solid transparent',
    transition: 'background 0.15s',
  }
  const chipCore: React.CSSProperties = {
    ...chipBase,
    background: 'var(--tm-magenta, #E20074)',
    color: 'white',
    fontWeight: 600,
  }
  const chipFamiliar: React.CSSProperties = {
    ...chipBase,
    background: '#F3F4F6',
    color: '#374151',
    border: '1px solid #E5E7EB',
  }
  const removeBtn: React.CSSProperties = {
    background: 'rgba(255,255,255,0.25)',
    border: 'none',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: 12,
    width: 18,
    height: 18,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    lineHeight: 1,
  }
  const newBadge: React.CSSProperties = {
    fontSize: 10,
    padding: '1px 5px',
    borderRadius: 4,
    background: 'rgba(255,255,255,0.25)',
    marginLeft: 2,
    letterSpacing: 0.5,
  }

  return (
    <div>
      <div style={{ fontSize: 13, color: 'var(--text-3, #6B7280)', marginBottom: 8, lineHeight: 1.4 }}>
        ⭐ marks your <b>core expertise</b>. Click any tag to toggle core status, ✕ to remove.
      </div>

      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 6, padding: 10,
        border: '1px solid #E5E7EB', borderRadius: 12, minHeight: 56, background: 'white',
      }}>
        {tagged.length === 0 && (
          <span style={{ color: 'var(--text-3, #9CA3AF)', fontSize: 13, padding: '6px 4px' }}>
            No tags yet. Type below to add, or paste a profile and let Thoth extract.
          </span>
        )}

        {tagged.map((t, i) => (
          <span
            key={`${t.value}-${i}`}
            style={t.is_core ? chipCore : chipFamiliar}
            onClick={() => toggleCore(i)}
            title={`dimension: ${t.dimension}${t.is_new ? ' (new)' : ''} · click to toggle core / familiar`}
          >
            {t.is_core && <span style={{ fontSize: 11 }}>⭐</span>}
            <span>{t.value}</span>
            {t.is_new && <span style={t.is_core ? newBadge : { ...newBadge, background: '#FEF3C7', color: '#92400E' }}>NEW</span>}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); removeTag(i) }}
              style={t.is_core ? removeBtn : { ...removeBtn, background: '#E5E7EB', color: '#6B7280' }}
              aria-label={`Remove ${t.value}`}
            >×</button>
          </span>
        ))}
      </div>

      {/* Add new tag — combobox */}
      <div style={{ marginTop: 10, position: 'relative' }}>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => { setInput(e.target.value); setShowSuggestions(true) }}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}  // delay to allow click on suggestion
          onKeyDown={onKeyDown}
          placeholder="⊕ Add a tag (type to search, Enter to add new)"
          style={{
            width: '100%', padding: '10px 12px', fontSize: 14,
            border: '1px solid #E5E7EB', borderRadius: 10, outline: 'none',
          }}
        />

        {showSuggestions && (suggestions.length > 0 || input.trim()) && (
          <div style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 10, marginTop: 4,
            background: 'white', border: '1px solid #E5E7EB', borderRadius: 10,
            boxShadow: '0 4px 12px rgba(0,0,0,0.08)', maxHeight: 240, overflowY: 'auto',
          }}>
            {suggestions.map(s => (
              <button
                key={`${s.value}::${s.dimension}`}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); addTag(s) }}
                style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  width: '100%', padding: '8px 12px', background: 'white', border: 'none',
                  borderBottom: '1px solid #F3F4F6', textAlign: 'left', cursor: 'pointer',
                  fontSize: 14,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = '#F9FAFB')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'white')}
              >
                <span>{s.value}</span>
                <span style={{ fontSize: 11, color: '#9CA3AF' }}>
                  {s.dimension} · used {s.count}×
                </span>
              </button>
            ))}
            {input.trim() && !suggestions.some(s => s.value.toLowerCase() === input.trim().toLowerCase()) && (
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); addTag() }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  width: '100%', padding: '10px 12px', background: '#FFFBEB', border: 'none',
                  textAlign: 'left', cursor: 'pointer', fontSize: 14, color: '#92400E',
                  fontWeight: 500,
                }}
              >
                ⊕ Use <b>"{input.trim()}"</b> as a new tag (will be marked NEW)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
