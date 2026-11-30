import { film, metricTile, place, row, sceneArea } from 'vizmatic/stage'

export default film((s) => {
    const tiles = [metricTile({ label: 'Throughput', value: 32.1, digits: 1, suffix: ' fps', delta: '+2.1x faster', color: 'green', width: 620, height: 360 }), metricTile({ label: 'Errors', value: 0.4, digits: 1, suffix: '%', delta: '-0.8', color: 'teal', width: 620, height: 360 })]
    place(row(tiles, { gap: 'loose' }), sceneArea())
    s.play(...tiles.map((tile) => tile.enter()), { duration: 1.2 })
    s.wait(1)
})
