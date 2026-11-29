import { defineConfig } from 'tsup'
import { shortGlsl } from './scripts/glsl-plugin'

export default defineConfig({
    noExternal: ['fast-png', 'iobuffer'],
    dts: {
        resolve: true,
        compilerOptions: {
            paths: { 'satori/standalone': ['./node_modules/satori/dist/standalone.d.ts'] },
        },
    },
    esbuildPlugins: [shortGlsl, {
        name: 'bundled-satori',
        setup(context) {
            context.onResolve({ filter: /^satori$/ }, () => ({ path: './satori.cjs', external: true }))
        },
    }],
})
