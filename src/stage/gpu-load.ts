/**
 * How long each program used the GPU of this machine. macOS counts it for each process. While two programs use the GPU at
 * one time, the count can give the time of both to one of them, so look at it while this program draws nothing. Null on
 * another system.
 */
import { execFile } from 'node:child_process'

export interface GpuUser {
    readonly name: string
    /** Milliseconds of the GPU since the process started. */
    readonly ms: number
}

export function gpuUsers(): Promise<Map<number, GpuUser> | null> {
    return new Promise((done) => {
        if (process.platform !== 'darwin') return done(null)
        execFile('/usr/sbin/ioreg', ['-r', '-c', 'AGXDeviceUserClient', '-d', '1', '-l'], { timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }, (error, out) => done(error ? null : readGpuUsers(out)))
    })
}

/** The users in what `ioreg` prints. A process can have more than one client of the GPU. */
export function readGpuUsers(out: string): Map<number, GpuUser> | null {
    const users = new Map<number, GpuUser>()
    for (const client of out.split('+-o ').slice(1)) {
        const creator = /"IOUserClientCreator" = "pid (\d+), ([^"]*)"/.exec(client)
        if (!creator) continue
        const pid = Number(creator[1]), ms = [...client.matchAll(/"accumulatedGPUTime"=(\d+)/g)].reduce((sum, [, ns]) => sum + Number(ns) / 1e6, 0)
        users.set(pid, { name: creator[2]!, ms: (users.get(pid)?.ms ?? 0) + ms })
    }
    return users.size > 0 ? users : null
}

/** What each process used between two counts, the one that used most first. */
export function gpuUseBetween(before: ReadonlyMap<number, GpuUser>, after: ReadonlyMap<number, GpuUser>): { name: string; pid: number; ms: number }[] {
    return [...after].map(([pid, { name, ms }]) => ({ name, pid, ms: ms - (before.get(pid)?.ms ?? 0) })).filter(({ ms }) => ms > 0).sort((a, b) => b.ms - a.ms)
}
