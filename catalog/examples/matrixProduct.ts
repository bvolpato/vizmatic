import { film, matrixProduct } from 'vizmatic/stage'

export default film({ font: 'text-serif' }, (s) => {
    const product = matrixProduct([[1, 2, 3], [4, 5, 6]], [[7, 4], [8, 5], [9, 6]], { size: 46 })
    s.play(product.enter(), { duration: 1.2 })
    s.play(product.compute(0, 0), { duration: 2.4 })
    s.play(product.compute(0, 1), { duration: 2 })
    s.wait(0.8)
})
