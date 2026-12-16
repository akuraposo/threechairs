'use client'

import { useState } from 'react'

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'fail'>('idle')

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        const area = document.createElement('textarea')
        area.value = value
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        area.remove()
      }
      setState('done')
      setTimeout(() => setState('idle'), 1800)
    } catch {
      setState('fail')
      setTimeout(() => setState('idle'), 2400)
    }
  }

  return (
    <button className="btn" onClick={copy} type="button">
      {state === 'done'
        ? 'Link copied'
        : state === 'fail'
          ? 'Copy failed, use the address bar'
          : label}
    </button>
  )
}
