import { film, halo, particles, polygon, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky('dawn'), halo({ radius: 420, color: '#ffd8a8' }).at(300, 40))
    for (let i = 0; i < 3; i++) s.add(polygon([[-1100, 600], [-1100, 120 + i * 90], [-500 + i * 260, -120 + i * 130], [60 + i * 90, 160 + i * 70], [620 - i * 180, -40 + i * 120], [1100, 200 + i * 80], [1100, 600]], { fill: ['#3a4560', '#28324a', '#161d30'][i]!, stroke: null }), particles('mist', { area: [0, 520 - i * 120], seed: i + 1 }))
    s.wait(4)
})
