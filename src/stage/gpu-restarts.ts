/**
 * How often the GPU of this machine was started again. macOS starts it again when a program makes it hang, and then it
 * also drops work of the other programs. Nothing else says so: there is no error and no lost context, and of one list of
 * work some passes are done and others are not. So what was drawn while the count changed is drawn again.
 */
import { execFile } from 'node:child_process'

let running: Promise<number | null> | null = null
let next: Promise<number | null> | null = null
let known: number | null = null

function read(): Promise<number | null> {
    return new Promise((done) => {
        if (process.platform !== 'darwin') return done(null)
        execFile('/usr/sbin/ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1', '-l'], { timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }, (error, out) => {
            const counts = error ? [] : [...out.matchAll(/"recoveryCount"=(\d+)/g)].map(([, count]) => Number(count))
            // Where the system does not say it, nobody knows.
            known = counts.length > 0 ? counts.reduce((sum, count) => sum + count, 0) : null
            done(known)
        })
    })
}

/** The count, from a question that is asked after this call. Two calls in a short time share one. */
export function gpuRestarts(): Promise<number | null> {
    if (!running) return running = read().finally(() => { running = null })
    return next ??= running.then(() => { next = null; return gpuRestarts() })
}

/** The count of the last question. */
export const knownRestarts = (): number | null => known
