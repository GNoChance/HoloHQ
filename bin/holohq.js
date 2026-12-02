#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const entry = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'server', 'server', 'cli', 'main.js')
if (!existsSync(entry)) {
  console.error('HoloHQ is not built: run npm run build')
  process.exit(1)
}
const { main, realIo } = await import(pathToFileURL(entry).href)
process.exit(await main(process.argv.slice(2), realIo()))
