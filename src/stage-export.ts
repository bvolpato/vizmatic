// The public names, one by one: the other exports of these files are for the command line.
export {
    captionsToVtt, filmEncoderSettings, fromComponent, planRender, posterTime,
    renderFilmFrame, renderFilmFrames, renderFilmGif, renderFilmSheet, renderFilmSvg, renderFilmVideo, sheetStamp,
    type FilmGifOutput, type FilmRenderOptions, type FilmSheetOptions, type FilmSheetOutput, type FilmVideoOutput,
    type FromComponentOptions, type H264Encoder, type H264EncoderRequest, type Quality, type RenderBackend, type RenderPlan, type VideoCodec,
} from './stage/export'
export { renderPlates, type PlatesOptions } from './stage/plates'
export { renderNarrationHold, type NarrationHoldOptions } from './narration-hold'
