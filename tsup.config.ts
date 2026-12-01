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
        // The parts, the tabletop and a film share one engine, because the engine has the clock.
        name: 'parts-share-the-engine',
        setup(context) {
            context.onResolve({ filter: /^\.\.?\/stage$/ }, ({ importer }) => (/[\\/]src[\\/](parts|tabletop)(\.ts$|[\\/])/.test(importer) ? { path: context.initialOptions.format === 'cjs' ? './stage.cjs' : './stage.js', external: true } : undefined))
        },
    }, {
        name: 'bundled-satori',
        setup(context) {
            context.onResolve({ filter: /^satori$/ }, () => ({ path: './satori.cjs', external: true }))
        },
    }],
})
