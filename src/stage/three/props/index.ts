/**
 * Props for scenes of solids: things of computing, of work, of mathematics and of stories. Each one is a rig of parts in
 * meters, with moving parts that are numbers or functions of the time. A kind of prop makes its meshes one time.
 */
import { battery, chip, gpu, keyboard, laptop, monitor, phone, robot, robotArm, serverRack } from './computing'
import { bulb, card, coin, die, flask, magnifier, parcel, telescope } from './things'
import { balance, conveyor, crate, dial, funnel, gauge, gear, key, lever, lock, vault } from './workshop'
import { book, chair, desk, door, envelope, filingCabinet, lamp, paperStack, shelf } from './room'
import { house, trafficLight, train, tree } from './places'
import { SIZES } from './sizes'

export const prop3d = {
    chip, gpu, serverRack, laptop, monitor, keyboard, phone, robotArm, robot, battery,
    desk, chair, lamp, book, paperStack, envelope, shelf, filingCabinet, door,
    key, lock, vault, dial, gauge, lever, gear, balance, funnel, conveyor, crate,
    die, coin, card, bulb, flask, magnifier, telescope, parcel,
    tree, house, train, trafficLight,
    /** How large each prop is, and the names of its spots: `prop3d.sizes.desk.size`. */
    sizes: SIZES,
} as const
export type Prop3DName = Exclude<keyof typeof prop3d, 'sizes'>

export { Prop3D, type PropOptions } from './kit'
export type { ScreenContent } from './screen'
export type { BatteryOptions, ChipOptions, GpuOptions, KeyboardOptions, LaptopOptions, MonitorOptions, PhoneOptions, RobotArmOptions, RobotOptions, ServerRackOptions } from './computing'
export type { BulbOptions, CardOptions, CoinOptions, DieOptions, FlaskOptions, MagnifierOptions, ParcelOptions, TelescopeOptions } from './things'
export type { BalanceOptions, ConveyorOptions, CrateOptions, DialOptions, FunnelOptions, GaugeOptions, GearOptions, KeyOptions, LeverOptions, LockOptions, VaultOptions } from './workshop'
export type { BookOptions, ChairOptions, DeskOptions, DoorOptions, EnvelopeOptions, FilingCabinetOptions, LampOptions, PaperStackOptions, ShelfOptions } from './room'
export type { HouseOptions, TrafficLightOptions, TrainOptions, TreeOptions } from './places'
export type { PropSize } from './sizes'
