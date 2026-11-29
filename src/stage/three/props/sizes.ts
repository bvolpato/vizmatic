/** How large each prop is with no options, in meters, and the names of its spots. A test checks it against the props. */
import type { Vec3 } from '../index'

export interface PropSize {
    /** Width, depth and height. */
    readonly size: Vec3
    /** The names for `spot(name, time)`. */
    readonly spots: readonly string[]
}
/** The sizes and the spots by the name of the prop: `propSizes3d.desk.size`. */
export const propSizes3d = {
    chip: { size: [0.06, 0.055, 0.004], spots: ['die'] },
    gpu: { size: [0.258, 0.043, 0.126], spots: ['front', 'connector', 'top'] },
    serverRack: { size: [0.6, 1, 2], spots: ['front', 'top', 'server 1', 'server 2', 'server 3', 'server 4', 'server 5', 'server 6', 'server 7', 'server 8', 'server 9', 'server 10', 'server 11', 'server 12', 'server 13', 'server 14', 'server 15', 'server 16'] },
    laptop: { size: [0.31, 0.29, 0.211], spots: ['keys', 'left hand', 'right hand', 'screen'] },
    monitor: { size: [0.61, 0.17, 0.477], spots: ['screen'] },
    keyboard: { size: [0.3, 0.109, 0.0245], spots: ['keys', 'left hand', 'right hand'] },
    phone: { size: [0.0735, 0.0117, 0.147], spots: ['screen', 'middle'] },
    robotArm: { size: [0.48, 0.66, 0.85], spots: ['hand'] },
    robot: { size: [0.326, 0.194, 0.54], spots: ['head', 'left hand', 'right hand'] },
    battery: { size: [0.1, 0.1, 0.214], spots: ['top'] },
    desk: { size: [1.4, 0.7, 0.74], spots: ['top', 'drawer', 'seat'] },
    chair: { size: [0.64, 0.64, 1.16], spots: ['seat'] },
    lamp: { size: [0.176, 0.405, 0.475], spots: ['bulb', 'switch'] },
    book: { size: [0.162, 0.228, 0.0376], spots: ['middle', 'page', 'left hand', 'right hand'] },
    paperStack: { size: [0.223, 0.31, 0.045], spots: ['top'] },
    envelope: { size: [0.22, 0.006, 0.11], spots: ['middle'] },
    shelf: { size: [0.9, 0.32, 1.94], spots: ['top'] },
    filingCabinet: { size: [0.46, 0.657, 1.32], spots: ['top', 'drawer 1', 'drawer 2', 'drawer 3', 'drawer 4'] },
    door: { size: [1.16, 0.18, 2.18], spots: ['knob', 'middle'] },
    key: { size: [0.135, 0.049, 0.0164], spots: ['bow', 'bit'] },
    lock: { size: [0.056, 0.026, 0.0893], spots: ['keyhole', 'bow'] },
    vault: { size: [2.3, 0.546, 2.17], spots: ['wheel', 'middle'] },
    dial: { size: [0.12, 0.033, 0.12], spots: ['knob'] },
    gauge: { size: [0.163, 0.049, 0.221], spots: ['middle'] },
    lever: { size: [0.22, 0.58, 0.65], spots: ['grip', 'top'] },
    gear: { size: [0.4, 0.0645, 0.4], spots: ['middle'] },
    balance: { size: [0.53, 0.216, 0.476], spots: ['left pan', 'right pan', 'top'] },
    funnel: { size: [0.292, 0.292, 0.348], spots: ['mouth', 'spout'] },
    conveyor: { size: [2.4, 0.574, 0.788], spots: ['belt', 'start', 'end'] },
    crate: { size: [0.6, 0.6, 0.6], spots: ['top', 'left', 'right'] },
    die: { size: [0.016, 0.016, 0.016], spots: ['top', 'middle'] },
    coin: { size: [0.03, 0.03, 0.0022], spots: ['middle'] },
    card: { size: [0.063, 0.088, 0.0017], spots: ['middle'] },
    bulb: { size: [0.06, 0.06, 0.111], spots: ['light', 'top'] },
    flask: { size: [0.1, 0.1, 0.149], spots: ['mouth', 'level'] },
    magnifier: { size: [0.095, 0.224, 0.0244], spots: ['lens', 'handle'] },
    telescope: { size: [0.725, 1.12, 1.43], spots: ['eye', 'lens'] },
    parcel: { size: [0.4, 0.3, 0.28], spots: ['top', 'left', 'right', 'inside'] },
    tree: { size: [3.2, 3.3, 5], spots: ['top'] },
    house: { size: [7.85, 7.13, 6.14], spots: ['door', 'chimney', 'window'] },
    train: { size: [2.3, 16, 3.4], spots: ['stack', 'lamp', 'cab'] },
    trafficLight: { size: [0.33, 0.45, 3.05], spots: ['red', 'yellow', 'green'] },
} as const satisfies Readonly<Record<string, PropSize>>
