/** A clock that does not count the time in which other programs have the core. */
import { performance } from 'node:perf_hooks'

interface ThreadUsage { threadCpuUsage?: () => { user: number; system: number } }

/** Node has the clock from version 23.9 on. */
export const hasThreadClock = 'threadCpuUsage' in process

/** The milliseconds that this thread had a core. Without that clock, the milliseconds of the day. */
export function threadMs(): number {
    const usage = (process as ThreadUsage).threadCpuUsage?.()
    return usage ? (usage.user + usage.system) / 1000 : performance.now()
}
