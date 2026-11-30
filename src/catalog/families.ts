/**
 * Words for the catalog about things that come in families: the props, the materials, the particles, the looks, the
 * GLSL, the sounds and the music. Their names, their parameters and what they are come from the code. Here are the words
 * that a person would search for. A new member of a family with a type does not compile without its line here.
 */
import type { LookName } from '../stage/look'
import type { MaterialKind } from '../stage/materials/material'
import type { ParticleName } from '../stage/objects/particles'
import type { Prop3DName } from '../stage/three/props'

/** For each prop, other words for it. What it is comes from the comment of its function. */
export const PROP_TAGS: Readonly<Record<Prop3DName, string>> = {
    chip: 'processor, cpu, semiconductor, die, silicon, microchip, computing',
    gpu: 'graphics card, accelerator, video card, nvidia, training, computing',
    serverRack: 'server, data center, datacenter, cluster, rack, cloud, computing',
    laptop: 'computer, notebook, screen, code, developer, work, computing',
    monitor: 'screen, display, desktop, computer, dashboard, computing',
    keyboard: 'typing, keys, computer, input, computing',
    phone: 'smartphone, mobile, cell phone, app, chat, screen, computing',
    robotArm: 'robot, factory, automation, industrial, manipulator, arm, machine',
    robot: 'android, assistant, agent, machine, character, ai',
    battery: 'energy, power, charge, level, cell',
    desk: 'table, office, furniture, work, study',
    chair: 'seat, office, furniture, sit',
    lamp: 'desk lamp, table lamp, reading light, light in a dark room, study, furniture',
    book: 'reading, pages, library, study, open book, knowledge',
    paperStack: 'documents, papers, sheets, reports, bureaucracy, pile',
    envelope: 'letter, mail, email, message, post',
    shelf: 'bookshelf, bookcase, library, storage, furniture',
    filingCabinet: 'archive, files, drawers, records, storage, office, database',
    door: 'entrance, room, open, close, exit, access',
    key: 'unlock, access, secret, security, password',
    lock: 'padlock, security, access, encryption, closed, secure',
    vault: 'safe, bank, security, treasure, door, encryption, secrets',
    dial: 'knob, control, setting, turn, tune, hyperparameter',
    gauge: 'meter, pressure, needle, measure, instrument, speed',
    lever: 'switch, pull, control, machine, handle',
    gear: 'cog, wheel, mechanism, machine, clockwork',
    balance: 'scales, justice, weigh, compare, trade-off, fair',
    funnel: 'filter, narrow, pour, conversion, collect',
    conveyor: 'belt, factory, assembly line, production, pipeline, queue',
    crate: 'box, wood, cargo, container, shipping, storage',
    die: 'dice, random, chance, probability, luck, roll, game',
    coin: 'money, flip, toss, heads or tails, probability, gold, payment',
    card: 'playing card, deck, ace, king, queen, poker, game, probability, magic',
    bulb: 'light bulb, idea, insight, electricity, lamp',
    flask: 'laboratory, chemistry, experiment, liquid, science, potion',
    magnifier: 'magnifying glass, search, inspect, lens, zoom, detective, investigate',
    telescope: 'astronomy, stars, observe, observatory, look far, discover',
    parcel: 'package, box, delivery, cardboard, shipping, container, post',
    tree: 'nature, forest, leaves, plant, outdoor, park',
    house: 'home, building, village, street, outdoor',
    train: 'railway, steam engine, locomotive, station, journey, transport',
    trafficLight: 'signal, red, green, stop, go, street, crossing, rate limit',
}

/** For each material, what it is and when to take it, and other words for it. */
export const MATERIAL_WORDS: Readonly<Record<MaterialKind, readonly [summary: string, tags: string]>> = {
    brick: ['A brick wall with mortar, for a street, a facade or a barrier.', 'wall, bricks, masonry, building, street, graffiti, barrier, house'],
    concrete: ['A concrete wall or floor with stains and cracks.', 'cement, wall, floor, industrial, bunker, gray, urban'],
    plaster: ['A plastered wall, smooth and a little uneven.', 'wall, stucco, interior, gallery, white wall, paint'],
    paper: ['A sheet of clean paper with fibers, for a letter or a drawing.', 'page, sheet, letter, white, document, note, poster'],
    newsprint: ['Gray paper of a newspaper, for a front page or a clipping.', 'newspaper, press, article, headline, print, clipping'],
    'old-paper': ['Old paper with stains and dark edges, for a map or a manuscript.', 'parchment, manuscript, antique, map, history, letter, vintage, aged'],
    wood: ['Boards of wood with grain, for a table, a floor or a sign.', 'planks, boards, table, desk, floor, timber, oak, sign'],
    'brushed-metal': ['Brushed metal with fine lines, for a plate or a machine.', 'steel, aluminum, plate, machine, industrial, silver, panel'],
    slate: ['A board of slate, for chalk.', 'blackboard, chalkboard, school, stone, lesson, classroom'],
    leather: ['Leather with pores and folds, for a book cover or a desk pad.', 'book cover, hide, bag, desk pad, brown, luxury'],
    fabric: ['Woven fabric, for a cloth, a flag or a cover.', 'cloth, textile, linen, canvas, woven, flag, curtain'],
    sand: ['Sand with ripples of the wind, for a desert or a beach.', 'desert, beach, dunes, ground, dust, hourglass'],
}

/** For each preset of particles, what it is, and other words for it. */
export const PARTICLE_WORDS: Readonly<Record<ParticleName, readonly [summary: string, tags: string]>> = {
    dust: ['Dust that floats in the air, for a room, a beam of light or an old place.', 'motes, floating, air, atmosphere, old room, projector'],
    snow: ['Snow that falls.', 'snowfall, winter, flakes, cold, weather, christmas'],
    rain: ['Rain that falls.', 'storm, rainfall, drops, weather, wet, water'],
    stars: ['Stars that twinkle, for a night sky.', 'night sky, space, starry, galaxy, twinkle, universe'],
    mist: ['Mist that drifts near the ground.', 'fog, haze, cloud, mystery, morning, atmosphere'],
    speed: ['Lines that rush by, for speed and for a jump.', 'fast, warp, hyperspace, rush, motion lines, tunnel'],
    embers: ['Embers that rise from a fire.', 'fire, glow, flame, heat, campfire, burning, sparks'],
    smoke: ['Smoke that rises and spreads.', 'steam, vapor, fire, chimney, exhaust, cloud'],
    sparks: ['Sparks that fly from a point, for a weld, a hit or a short circuit.', 'weld, electricity, hit, burst, fire, metal, grinder'],
    confetti: ['Confetti that bursts and falls, for a success.', 'celebration, party, success, win, birthday, launch'],
}

/** For each look, a note and other words for it. */
export const LOOK_WORDS: Readonly<Record<LookName, readonly [note: string, tags: string]>> = {
    midnight: ['Deep neutral black with luminous pigments. The default.', 'dark, black, default, glow, cinematic, night'],
    paper: ['Warm paper and printed ink, for articles and print.', 'light, white, article, print, cream, book, document'],
    blueprint: ['Drafting-table navy with cool cyan linework.', 'blue, technical drawing, engineering, plan, architecture'],
    chalk: ['Near-black green with warm chalk, for classroom-style lessons.', 'blackboard, chalkboard, school, lesson, green'],
    neon: ['Saturated light on pure black, for trailers and hero loops.', 'vivid, bright, trailer, cyberpunk, glow, saturated'],
}

/** Other words for functions of the GLSL library. */
export const GLSL_TAGS: Readonly<Record<string, string>> = {
    sky: 'night sky, sunset, day, dusk, atmosphere, background', stars: 'night sky, starry, space, milky way, galaxy', moon: 'night sky, full moon, lunar',
    fog: 'mist, haze, morning, cloud, depth', lampAir: 'glow in fog, volumetric light, street lamp, halo', throughAir: 'volumetric light, god rays, clouds, smoke, light shafts',
    snowfall: 'snow, winter, flakes, weather', sparks: 'fire, embers, weld, burst', waves: 'sea, ocean, water, lake, ripples, storm',
    march: 'ray marching, sdf, render, distance field', marchLand: 'terrain, mountains, height field, landscape', ground: 'floor, plane, desert, sea level',
    shadow: 'sun shadow, soft shadow', shadowTo: 'lamp shadow, soft shadow', landShadow: 'mountain shadow, terrain', occlusion: 'ambient occlusion, dark corners, contact', thin: 'subsurface, wax, skin, leaf, translucent, candle',
    noise: 'perlin, random, clouds, texture', fbm: 'clouds, terrain, smoke, texture, fractal noise', ridges: 'mountains, terrain, rock, crest', voronoi: 'cells, cracks, stones, scales, leather, cobblestone', valueNoise: 'random, texture',
    carve: 'engraved letters, cut text, chisel, stone', raise: 'embossed letters, relief, coin, sign', smin: 'smooth union, blend shapes, metaball, clay', smax: 'smooth cut, subtract, hole',
    shade: 'material, ggx, specular, metal, physically based', lamp: 'point light, bulb', spotlamp: 'spotlight, cone of light', around: 'ambient light, environment, sky light', glossy: 'reflection, mirror, wet floor, rough mirror', fresnel: 'reflection, glass, water edge',
    tile: 'fast noise, texture, skin of a thing, rock, rust, clouds, baked noise, cheap', tileFbm: 'fast noise, clouds, smoke, rock, terrain, baked noise, cheap', fine: 'level of detail, boil, flicker, antialias, bumps', window: 'window light, daylight, studio light, softbox, area light, room', windowLight: 'area light, daylight in a room, softbox', windowShade: 'area light, daylight, brass, metal in a room', windowSeen: 'reflection of a window, metal, mirror, brushed metal, brass', windowShadow: 'soft shadow, area light, room',
    hitBall: 'sphere, ray tracing, exact, fast, bead, planet', hitBox: 'room, box, ray tracing, exact, fast', hitRound: 'limb, cone, ray tracing, exact, fast', hitCapsule: 'limb, rod, ray tracing, exact, fast', hitTube: 'pipe, bar, pole, cylinder, ray tracing, exact, fast', inBox: 'bounds, fog in a box, ray tracing, fast', nearer: 'two materials, union, nearest of two hits',
    heat: 'fire color, candle, lava, temperature, kelvin, bulb', bumped: 'rough surface, bump map, detail', repeat: 'pattern, tiles, columns, infinite', revolve: 'lathe, vase, bottle', extrude: 'thick letters, plate', random: 'noise of samples, soft shadow', cover: 'antialias, edge, flat shape', seen: 'points, lights behind things',
}

/** What a function of the GLSL library is, where its line in the library only says what it takes. */
export const GLSL_SUMMARIES: Readonly<Record<string, string>> = {
    waves: 'Water with waves, as of a sea or a lake: the direction that its surface looks to.',
    stars: 'A sky full of stars, for a clear night.',
    window: 'A rectangle of light, such as a window, a white wall or a fire, which lights a place and shows in a mirror.',
}

/** Other words for sounds. What each one is comes from the list of sounds. */
export const SOUND_TAGS: Readonly<Record<string, string>> = {
    whoosh: 'swish, transition, fast move, pass', flyby: 'plane, car, pass by, doppler', cloth: 'fabric, sleeve, flag, curtain', wind: 'storm, air, howl, weather',
    impact: 'hit, crash, collision, slam, trailer, boom', sub: 'bass, deep, low hit', boom: 'explosion, thunder, blast, cannon', 'bass-drop': 'fall, drop, trailer', riser: 'build up, tension, rise, suspense', reverse: 'backward, swell, suck, transition',
    click: 'mouse, button, interface', switch: 'light switch, toggle, snap', button: 'press, machine, arcade', keyboard: 'typing, typist, computer keys, code', typewriter: 'typing, letters, writer, old machine', shutter: 'camera, photo, snapshot', projector: 'cinema, movie, film reel', tape: 'recorder, cassette, hiss, archive',
    'paper-slide': 'document, sheet, desk', page: 'turn a page, book', tear: 'rip paper', crumple: 'paper ball, crush', pen: 'writing, handwriting, scribble, signature', chalk: 'blackboard, writing, school',
    coin: 'money, flip, payment', die: 'dice, roll, game', dice: 'roll, game, chance', card: 'flip a card, deal, deck', knock: 'door, knuckles, visitor', clank: 'metal, iron, chain, sword', 'glass-ting': 'toast, clink, crystal', 'glass-break': 'shatter, smash, window', 'stone-slide': 'tomb, block, heavy',
    gears: 'machine, clockwork, mechanism', ratchet: 'wind up, wrench, click', lock: 'key, unlock, security, bolt', 'door-open': 'creak, enter, room', 'door-close': 'slam, shut, leave', drawer: 'cabinet, desk, file', steps: 'footsteps, walk, walking, person',
    drip: 'water drop, tap, cave', pour: 'water, glass, fill, drink', splash: 'water, fall in', waves: 'sea, ocean, beach, shore', river: 'stream, water, nature', rain: 'storm, weather, night', fire: 'campfire, fireplace, crackle, burning',
    heartbeat: 'pulse, tension, body, fear', breath: 'inhale, exhale, sigh', crowd: 'people, talk, restaurant, hall, audience',
    'station-bell': 'railway, platform, announcement', train: 'railway, pass by, journey', engine: 'motor, car, machine', servers: 'data center, fans, hum, computers', buzz: 'electric hum, neon, transformer', spark: 'electricity, short circuit, weld', data: 'computing, beeps, terminal, processing', radio: 'static, tuning, noise, signal', radar: 'ping, scan, sweep', sonar: 'submarine, ping, under water', clock: 'tick, time, deadline, waiting', alarm: 'alert, warning, siren, incident',
    success: 'correct, done, win, pass', failure: 'wrong, error, lose, reject', shimmer: 'magic, sparkle, glitter, stars', tap: 'knock, small hit', slide: 'move, brush', latch: 'catch, click, lock', resolve: 'done, answer, chord', bell: 'chime, ring, title',
}

/** Other words for moods. What each one sounds like comes from the guide. */
export const MOOD_TAGS: Readonly<Record<string, string>> = {
    calm: 'peaceful, quiet, soft, relaxed, explanation', intimate: 'personal, near, tender, story, quiet', wonder: 'discovery, awe, science, space, hope', tense: 'danger, suspense, problem, waiting, incident', drive: 'progress, work, energy, build, motion',
    triumph: 'victory, success, finale, epic, glory', mystery: 'secret, unknown, puzzle, dark, investigation', night: 'lofi, late, calm, city, thinking', machine: 'technology, computers, factory, industrial', chase: 'action, fast, race, pursuit, urgency',
    lab: 'science, experiment, curious, playful', heist: 'jazz, plan, clever, spy, swing', launch: 'start, product, rocket, rise, countdown', heart: 'emotion, love, loss, sad, human, moving',
}

/** The quiet beds of `vizmatic sounds bed`. */
export const PALETTE_WORDS: Readonly<Record<string, readonly [summary: string, tags: string]>> = {
    warm: ['A quiet bed of full, warm chords under a voice.', 'background music, ambient, pad, soft, under narration'],
    open: ['A quiet bed of open chords with air under a voice.', 'background music, ambient, airy, wide, under narration'],
    low: ['A quiet bed of low tones under a voice.', 'background music, ambient, dark, deep, drone, under narration'],
}

/** What `mix.effects` of `film.json` can say about a sound. The tools check the same ranges. */
export const SOUND_OPTIONS: readonly { name: string; type: string; range?: string; about: string }[] = [
    { name: 'word', type: 'string', about: 'The spoken word that it is on. mark names a mark of the picture, and at a time.' },
    { name: 'until', type: 'place', about: 'A word or a time at which it ends, for a sound that goes on.' },
    { name: 'bed', type: 'boolean', about: 'It stays under a scene, and makes room for the voice.' },
    { name: 'seconds', type: 'number', about: 'How long it is, for a sound that has no length of its own.' },
    { name: 'size', type: 'number', range: '0.25 to 4', about: 'How large the thing is: a small one is higher and shorter.' },
    { name: 'speed', type: 'number', range: '0.25 to 4', about: 'How fast it goes.' },
    { name: 'pitch', type: 'number', range: '-24 to 24', about: 'Higher or lower, in semitones.' },
    { name: 'pan', type: 'number', range: '-1 to 1', about: 'Where it is, from the left to the right. Two numbers are a sound that moves.' },
    { name: 'distance', type: 'number', range: '0.3 to 300', about: 'How far it is, in meters. 1 is near, and 30 is far.' },
    { name: 'level', type: 'number', range: '-36 to 18', about: 'Decibels beside the level that the sound has.' },
    { name: 'seed', type: 'number', about: 'Another take of the same sound.' },
]
