/** Le navigateur sait-il créer un contexte WebGL ? Essaie webgl2 puis webgl ; toute exception vaut « non ». */
export function probeWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return false
    gl.getExtension?.('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

let webgl: boolean | undefined

/** `probeWebGL`, sondé une seule fois par chargement de page (chaque sonde crée un contexte). */
export function hasWebGL(): boolean {
  webgl ??= probeWebGL()
  return webgl
}
