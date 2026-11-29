/** The painters of GPU pictures, by the names that the pictures have. */
import type { GpuPainter } from './gpu-picture'
import { shaderPainter } from './gpu-shader'

export const PAINTERS: Readonly<Record<string, GpuPainter<never>>> = {
    shader: shaderPainter,
}
