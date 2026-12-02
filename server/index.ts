import { log, startServer } from './start.js'

// Point d'entrée `npm start` / démarrage automatique : pas de navigateur.
try {
  await startServer({ demo: false, open: false, port: null, lang: null, dev: process.argv.includes('--dev') })
} catch (e) {
  log(`Startup failed: ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
