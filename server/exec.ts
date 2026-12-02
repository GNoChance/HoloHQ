import { execFile } from 'node:child_process'

export type Run = (
  cmd: string,
  args: string[],
  opts?: { cwd?: string; input?: string },
) => Promise<{ stdout: string; stderr: string; code: number }>

export const run: Run = (cmd, args, opts = {}) =>
  new Promise((resolve) => {
    const child = execFile(
      cmd,
      args,
      { cwd: opts.cwd, windowsHide: true, maxBuffer: 20 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (!err) return resolve({ stdout, stderr, code: 0 })
        const e = err as NodeJS.ErrnoException & { code?: number | string }
        const code = typeof e.code === 'number' ? e.code : 1
        resolve({ stdout: stdout ?? '', stderr: stderr || e.message, code })
      },
    )
    if (opts.input !== undefined) child.stdin?.end(opts.input)
  })
