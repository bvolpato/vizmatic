/** A frame for the SVG painter in a page: the page draws its GPU pictures. */
import type { Frame } from './display'
import { gpuLayer } from './display-canvas'
import { gpuOfPage, readGpuPicture } from './gpu-paint'
import { GpuMissingError } from './gpu-picture'
import { exactPixels, withPixels } from './gpu-place'

export async function gpuPixelsInPage(frame: Frame, scale = 1): Promise<Frame> {
    return withPixels(frame, scale, 'film', async ({ picture, shot, fallback }) => {
        try {
            if (fallback && gpuOfPage().software) return null
            return exactPixels(shot.width, shot.height, await readGpuPicture(picture, shot, { layer: (layer) => gpuLayer(layer) }))
        } catch (error) {
            if (fallback && error instanceof GpuMissingError) return null
            throw error
        }
    })
}
