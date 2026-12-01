/**
 * vizmatic/stage: a deterministic vector animation engine.
 *
 * Author a film as a plain function. Each `s.play(...)` writes keys on a
 * timeline, so any frame can be sampled instantly at any time. The same film
 * paints live to a browser canvas and exports to frame-accurate MP4.
 */
export * from './geometry'
export * from './ease'
export * from './look'
export {
    parseColor, css, mixColor, linear as linearColor, luminance, linearGradient, radialGradient, along as colorAlong, ramp,
    type Rgba, type Paint, type ColorInput, type Gradient,
} from './color'
export { Node, group, layer, dynamic, rebindCloneParts, type NodeProps, type PropName, type Side, type Edge, type BlendMode, type StageImage } from './node'
export { Track, type Key } from './track'
export * from './anim'
export { Stage, film, isFilm, compileFilm, CompiledFilm, Suspend, isSuspend } from './stage'
export type { FilmOptions, FilmDefinition, Aspect, Chapter, Clip, Caption, PlayOptions, CompileOverrides } from './stage'
export { buildOps, frameToSvg, paintFrame, frameInkBounds, flatOps } from './display'
export type { Frame, DrawOp, PathOp, ImageOp, LayerOp, Canvas2D } from './display'
export { text, TextNode, type TextOptions } from './text'
export { tex, TexNode, type TexOptions } from './tex'
export { setAssetBase } from './assets'
export { parseFont, fontFor, glyphPath, registerFont, type BundledFont, type FontFamily, type FontSource, type FontSources, type FontWeight, type LoadedFont, type OwnFont } from './font'
export * from './shapes'
export * from './objects'
export { checkFilm, readingSeconds, type FilmCheckOptions, type FilmCheckReport, type FilmDiagnostic, type FilmDiagnosticCode } from './check'
export * from './objects/index'
export { scalarField, type ScalarFieldOptions } from './objects/scalar-field'
export * from './materials/index'
export { contourPaths, type ContourOptions, type ContourLevel } from './contours'
export { colorBar, type ColorBarOptions } from './color-bar'
export type { AxisScale } from './scales'
export { integrateTrajectory, type Trajectory, type TrajectoryOptions, type TrajectoryDerivative } from './trajectory'
export { isosurface, Isosurface3D, type IsosurfaceOptions, type IsosurfaceGeometry, type ScalarField3D } from './three/implicit'
export { molecule3d, Molecule3D, type Molecule3DAtom, type Molecule3DBond, type Molecule3DData, type Molecule3DElement, type Molecule3DOptions } from './objects/molecule'
export { fromSvg, SvgNode, type FromSvgOptions } from './svg-import'
export { resolveImageAsset, ImageAssetError, type ImageAsset, type ImageAssetOptions, type ImageFitOptions, type ImageCrop } from './image'
export { narration, Narration, SceneClock, SceneTimes, captionLines, clockOf } from './narration'
export type { SceneShot, ShotTime, VoiceClock, VoiceWordOptions, NarrationTiming, NarrationScene, NarrationBeat, NarrationWord, NarrationCue, DeclaredCue, CueTime, NarrationOptions, PlacedBeat, Cue, CueOptions, Showable, ShowWordsOptions, SpokenWord } from './narration'
export type { MarkOptions, MarkPlace, MarkPoint, SoundMark } from './sound-marks'
export { firstSceneTransitions, narrated } from './narrated'
export type { NarratedOptions, TimingFile, FilmClock, SceneFunction, IntroFunction, TitleCard } from './narrated'
export { shots } from './shots'
export type { FilmShot, Shot, ShotPicture } from './shots'
export { hours, HOURS, type Hour, type HourLight, type HourMix, type HourName, type Hours, type HoursOptions, type HourValue } from './hours'
export { cellColor, type CellColorOptions, type CellColors } from './cell-color'
export { cameraPath, type CameraPath, type CameraPathOptions, type CameraPose, type CameraView } from './camera-path'
export { hit, settle, snap, swing, type Moment, type SnapOptions, type SpringOptions, type SwingOptions } from './springs'
export { sceneKit, sceneArea } from './scene-kit'
export type { SceneKit, SceneKitOptions, SceneArea, ClaimState, ClaimTagOptions } from './scene-kit'
export { Box, Block, GAP, boxOf, row, column, grid, place, beside, between, fitted } from './layout'
export type { Gap, Where, BesideSide, LayoutItem, Measured, Maybe, RowOptions, ColumnOptions, GridOptions } from './layout'
export { lerp, clamp, smoothstep, valueAt, commas, assert, assertEqual } from './numbers'
export { capHeight, textWidth, fitSize, type TextMeasureOptions, type TextFontOptions } from './text-fit'
export { seededRandom } from './objects/util'
export { hash, noise } from './noise'
export { dots, segments, polygons, type DotPoint } from './marks'
export { SoftLight, type Layer as LightLayer } from './soft-light'
export type { Field as LightField } from './light-picture'
export { focusOn, resetCamera, type FocusOptions } from './camera'
export {
    stableSoftmax,
    combineSoftmaxMass,
    softmaxTileMass,
    entropy,
    normalizeVector,
    gaussian,
    sampleGaussian,
    dotProduct,
    multiplyMatrices,
    lerpArray,
    type SoftmaxMass,
} from '../teaching-math'
export { panel3d, Panel3D, type Panel3DOptions } from './three/panel'
export { mesh3d, pose3d, type Mesh3D, type Pose3D, type Pose3DOptions } from './three/mesh'
export { solid3d, part3d, rig3d, instances3d, floor3d, studio3d, Part3D, Instances3D, Solid3D, type Floor3DOptions, type Instance3D, type Light3D, type Material3D, type Picture3D, type Solid3DCameraOptions, type Solid3DOptions } from './three/solid'
export { field3d, Field3D, type Field3DOptions, type FieldValue } from './three/gpu/field'
export type { Air3D } from './three/gpu/air'
export { figure3d, walk3d, figurePoses, blendPoses, Figure3D, type Figure3DOptions, type FigureColors, type FigureSpot, type HandTarget, type Walk3DOptions } from './three/figure'
export type { FigureFoot, FigureHand, FigurePose, PoseBlend, PoseLike, PoseName, Walk3D, WalkOptions } from './three/figure/poses'
export type { HandName } from './three/figure/hand'
export type { HandShape } from './three/figure/skeleton'
export type { BeardName, FaceName, HairName, HatName } from './three/figure/head'
export type { WearName } from './three/figure/wardrobe'
export { prop3d, propSizes3d, Prop3D, type Prop3DName, type PropOptions, type PropSize, type ScreenContent } from './three/props'
export type { BalanceOptions, BatteryOptions, BookOptions, BulbOptions, CardOptions, ChairOptions, ChipOptions, CoinOptions, ConveyorOptions, CrateOptions, DeskOptions, DialOptions, DieOptions, DoorOptions, EnvelopeOptions, FilingCabinetOptions, FlaskOptions, FunnelOptions, GaugeOptions, GearOptions, GpuOptions, HouseOptions, KeyOptions, KeyboardOptions, LampOptions, LaptopOptions, LeverOptions, LockOptions, MagnifierOptions, MonitorOptions, PaperStackOptions, ParcelOptions, PhoneOptions, RobotArmOptions, RobotOptions, ServerRackOptions, ShelfOptions, TelescopeOptions, TrafficLightOptions, TrainOptions, TreeOptions, VaultOptions } from './three/props'
export * from './three/index'
export { shader, letters, numbers, picture, ShaderNode } from './shader'
export { definePart } from './shader-parts'
export type { PartKind, PartLamp, PartPlace, ShaderPart } from './shader-parts'
export { tileAt } from './tile'
export type { Develop, GpuPicture, GpuQuality } from './gpu-picture'
export type { ShaderDefaults } from './shader-defaults'
export type { Moving, ShaderOptions, ShaderPointsOptions, ShaderCamera, ShaderShape, ShaderWords, ShaderNumbers, ShaderPicture, LettersOptions, NumbersOptions, PackedNumbers, PackedType, UniformValue, TextureValue } from './shader'
