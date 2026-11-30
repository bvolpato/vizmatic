import { film, molecule3d } from 'vizmatic/stage'

export default film((s) => {
    const water = s.add(molecule3d({ atoms: [{ id: 'O', element: 'O', position: [0, 0, -0.2] }, { id: 'H1', element: 'H', position: [0.76, 0, 0.39] }, { id: 'H2', element: 'H', position: [-0.76, 0, 0.39] }], bonds: [{ from: 'O', to: 'H1', order: 1 }, { from: 'O', to: 'H2', order: 1 }] }, { phi: 1.3, theta: -1.9, unit: 520, bondWidth: 26 }))
    s.play(water.orbit({ theta: -1.3 }, { duration: 3 }))
})
