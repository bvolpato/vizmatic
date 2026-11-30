import { readFile } from 'node:fs/promises'
import type { Plugin } from 'esbuild'

/** The shaders of solids and of the parts without their comments and indents. A minifier does not look into a text, and each bundle has them. */
export const shortGlsl: Plugin = {
    name: 'short-glsl',
    setup(context) {
        context.onLoad({ filter: /[\\/](stage[\\/]three[\\/]gpu[\\/](field-)?glsl|src[\\/]parts[\\/][\w-]+|stage[\\/]shader-parts)\.ts$/ }, async ({ path }) => ({
            contents: (await readFile(path, 'utf8')).split('\n').map((line) => line.trim()).filter((line) => !line.startsWith('//') && !/^\/\*\*.*\*\/$/.test(line)).join('\n'),
            loader: 'ts',
        }))
    },
}
