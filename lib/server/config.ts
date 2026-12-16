import 'server-only'

export type DataMode = 'live' | 'sample'

export type RuntimeConfig = { mode: DataMode; apiKey?: string; source?: string }

const memo = new Map<string, RuntimeConfig>()

/**
 * Live mode needs a Centaur credential. In order:
 *   1. CENTAUR_API_KEY environment variable (the only path on Workers and other edge runtimes)
 *   2. centaur_api_key.txt next to package.json (local convenience file, Node only)
 * With neither, the app runs in sample mode so the UI can still be reviewed offline.
 */
function tidy(value: string | undefined): string | undefined {
  // Env values pasted from a file or a password manager often carry a trailing newline
  // or a whole annotated block; take the last real token and strip what a header rejects.
  const found = (value ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .pop()
  return found ? found.replace(/[^\x21-\x7e]/g, '') : undefined
}

export function readConfig(): RuntimeConfig {
  const fromEnv = tidy(process.env.CENTAUR_API_KEY)
  if (fromEnv) return { mode: 'live', apiKey: fromEnv, source: 'env' }
  return memo.get('cfg') ?? { mode: 'sample' }
}

/** Node-only warm-up: reads the local convenience file once when no env var is set. */
export function primeConfigFromFile(): void {
  if (process.env.CENTAUR_API_KEY?.trim() || memo.has('cfg')) return
  // Workers under nodejs_compat expose `process.versions.node`, but `eval` is still off-limits
  // there — so ask for the builtin modules explicitly instead of eval('require').
  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown })
    .getBuiltinModule
  if (typeof getBuiltin !== 'function') return
  try {
    const fs = getBuiltin('node:fs') as typeof import('node:fs')
    const path = getBuiltin('node:path') as typeof import('node:path')
    const raw = fs.readFileSync(path.join(process.cwd(), 'centaur_api_key.txt'), 'utf8')
    const found = tidy(raw)
    if (found && found.length > 20) memo.set('cfg', { mode: 'live', apiKey: found, source: 'file' })
  } catch {
    /* no local key file: stay in sample mode */
  }
}
