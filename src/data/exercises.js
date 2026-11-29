// The exercise library for the workout buddy: every move the app (and Mimi)
// can put in a plan, with how to do it and an animation for the figure
// (see lib/pose.js for how poses are written).
//
//   kit       what it needs: [] for bodyweight, or any of KIT's keys
//   load      'db' (dumbbells) or 'stack' (a machine's weight stack): what a weight means
//   pattern   movement pattern, used to build balanced sessions
//   role      'main' | 'accessory' | 'core' | 'cardio' | 'warmup' | 'cooldown'
//   mode      'reps' or 'time'; reps [low, high] or secs, per side when `each`
//   met       MET while doing the set at a moderate effort. Net kcal per set =
//             (MET - 1) x kg x hours of work; rest between sets is counted
//             separately (calc.js sessionKcal). Values from the Compendium of
//             Physical Activities, scaled so a typical session matches its
//             whole-session figures.
//   level     1 new to exercise, 2 some experience, 3 fit
//   flags     jump (impact and noise), floor (getting down and up), hold (a long
//             static hold), overhead, shoulder, knee (deep knee bend), wrist
//             (weight on the hands), back (bent-over or loaded hinge)
//   muscles   1 = main, 2 = also works
//   tempo     seconds for one rep of the animation
//   anim      the figure's key frames

export const KIT = {
  dumbbells: { label: 'Dumbbells', icon: 'dumbbell' },
  chair: { label: 'Sturdy chair, bench or step', icon: 'grid' },
  rope: { label: 'Skipping rope', icon: 'bolt' },
  high_pulley: { label: 'High pulley (lat bar)', icon: 'dumbbell', gym: true },
  low_pulley: { label: 'Low pulley (row or curl handle)', icon: 'dumbbell', gym: true },
  chest_press: { label: 'Chest press arms', icon: 'dumbbell', gym: true },
  pec_deck: { label: 'Pec deck (butterfly)', icon: 'dumbbell', gym: true },
  leg_ext: { label: 'Leg extension', icon: 'dumbbell', gym: true },
  leg_curl: { label: 'Leg curl', icon: 'dumbbell', gym: true },
  leg_press: { label: 'Leg press', icon: 'dumbbell', gym: true },
}
export const GYM_STATIONS = Object.keys(KIT).filter((k) => KIT[k].gym)

export const MUSCLES = {
  chest: 'Chest',
  shoulders: 'Shoulders',
  back: 'Upper back',
  biceps: 'Biceps',
  triceps: 'Triceps',
  core: 'Core',
  lower_back: 'Lower back',
  glutes: 'Glutes',
  quads: 'Thighs (front)',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
}

export const FLAG_NOTES = {
  jump: 'Jumping: land softly with bent knees. Skip it if your knees or neighbours object.',
  floor: 'Floor work: use a mat or towel, and take your time getting down and up.',
  hold: 'A static hold: keep breathing the whole time. Never hold your breath.',
  overhead: 'Overhead: stop if it pinches the shoulder; press in front of you instead.',
  shoulder: 'Hard on the shoulders at the bottom: only go as low as feels fine.',
  knee: 'Deep knee bend: go only as low as is pain-free.',
  wrist: 'Weight on the hands: spread your fingers; make fists or use a step if wrists ache.',
  back: 'Keep the back long and flat; bend the knees more if you feel it in the lower back.',
}

// Common poses (see lib/pose.js). Arms: [near upper, near fore, far upper, far fore].
const ARMS_DOWN = [4, 4, -4, -4]
const ARMS_CROSSED = [12, 140, 12, 140]
const ON_HIPS = [-32, 62, -30, 64]
const GUARD = [40, 150, 34, 152]
const STAND = { t: 180, a: ARMS_DOWN, l: [0, 0, 0, 0] }
const FOURS = { t: 105, h: 100, a: [0, 0, 2, 2], l: [0, -90, 2, -90], f: [-90, -90] }
const SUPINE_KNEES = { t: -90, h: -96, a: [94, 92, 94, 92], l: [140, 30, 138, 30] }
const SEATED = { t: 180, a: [10, 30, 6, 30], l: [90, 0, 88, 0] }

const E = (id, o) => ({ id, kit: [], load: null, each: false, level: 1, flags: [], swaps: [], tempo: 3, mode: 'reps', ...o })

export const EXERCISES = [
  // ------------------------------------------------------------ warm-up and mobility
  E('march', {
    name: 'March on the spot',
    pattern: 'cardio', role: 'warmup', mode: 'time', secs: 60, met: 4,
    muscles: { quads: 1, calves: 2 }, tempo: 1.6,
    cues: ['Lift each knee to hip height if you can.', 'Swing the opposite arm.', 'Stand tall and breathe steadily.'],
    mistakes: ['Leaning back as the knee comes up.', 'Stamping: land softly on the ball of the foot.'],
    swaps: ['step_jack', 'arm_circles'],
    anim: {
      fix: 'hip', loop: true,
      keys: [
        { t: 180, a: [-30, 50, 35, 115], l: [80, -5, 0, 0] },
        { t: 180, a: [4, 20, -4, 20], l: [2, 0, -2, 0] },
        { t: 180, a: [35, 115, -30, 50], l: [0, 0, 80, -5] },
        { t: 180, a: [4, 20, -4, 20], l: [2, 0, -2, 0] },
        { t: 180, a: [-30, 50, 35, 115], l: [80, -5, 0, 0] },
      ],
    },
  }),
  E('arm_circles', {
    name: 'Arm circles',
    pattern: 'mobility', role: 'warmup', mode: 'time', secs: 30, met: 2.8,
    muscles: { shoulders: 1 }, tempo: 2,
    cues: ['Arms straight, make big slow circles.', 'Go forwards, then backwards halfway.', 'Keep the ribs down and the neck relaxed.'],
    mistakes: ['Shrugging the shoulders up to the ears.', 'Rushing: slow circles warm the joint better.'],
    swaps: ['march'],
    anim: {
      fix: 'hip', loop: true,
      keys: [0, 90, 180, 270, 360].map((d) => ({ t: 180, a: [d, d, d - 8, d - 8], l: [0, 0, 0, 0] })),
    },
  }),
  E('hinge_drill', {
    name: 'Hip hinge (good morning)',
    pattern: 'hinge', role: 'warmup', reps: [10, 12], met: 3,
    muscles: { hamstrings: 1, glutes: 2, lower_back: 2 }, tempo: 3,
    cues: ['Soft knees, push the hips back as if closing a car door with your bum.', 'Keep the back long and flat.', 'Stand up by squeezing the glutes.'],
    mistakes: ['Rounding the back to go lower.', 'Bending the knees into a squat.'],
    swaps: ['bw_squat', 'leg_swings'],
    anim: {
      keys: [
        { t: 180, a: ARMS_CROSSED, l: [0, 0, 0, 0] },
        { t: 118, h: 112, a: [-52, 78, -52, 78], l: [40, -6, 38, -6] },
      ],
    },
  }),
  E('cat_cow', {
    name: 'Cat–cow',
    pattern: 'mobility', role: 'warmup', reps: [8, 10], met: 2.5, flags: ['floor', 'wrist'],
    muscles: { lower_back: 1, core: 2 }, tempo: 4,
    cues: ['Hands under shoulders, knees under hips.', 'Breathe out and round your back up like a cat.', 'Breathe in and let the belly drop, looking forward.'],
    mistakes: ['Moving only the neck: move the whole spine.', 'Rushing through it.'],
    swaps: ['hinge_drill', 'arm_circles'],
    anim: {
      fix: 'n.wrist', plant: ['n.wrist', 'f.wrist'],
      keys: [
        { ...FOURS, b: 5, h: 40 },
        { ...FOURS, b: -4, h: 128 },
      ],
    },
  }),
  E('leg_swings', {
    name: 'Leg swings',
    pattern: 'mobility', role: 'warmup', mode: 'time', secs: 30, each: true, met: 3,
    muscles: { hamstrings: 1, glutes: 2 }, tempo: 1.8,
    cues: ['Hold a wall or chair for balance.', 'Swing one leg forwards and back, easy at first.', 'Let the swing grow as the hip loosens.'],
    mistakes: ['Kicking hard from the start.', 'Leaning the body to swing higher.'],
    swaps: ['march', 'hinge_drill'],
    anim: {
      fix: 'f.ankle',
      keys: [
        { t: 180, a: [78, 84, 76, 84], l: [48, 48, 0, 0] },
        { t: 178, a: [78, 84, 76, 84], l: [-30, -30, 0, 0] },
      ],
      props: [{ k: 'wall', at: 'n.wrist', dx: 2 }],
    },
  }),

  // ------------------------------------------------------------ cool-down stretches
  E('hamstring_stretch', {
    name: 'Hamstring stretch (standing)',
    pattern: 'mobility', role: 'cooldown', mode: 'time', secs: 30, each: true, met: 2.3,
    muscles: { hamstrings: 1, calves: 2 }, tempo: 5,
    cues: ['One heel forward, toes up, that leg straight.', 'Bend the back knee and hinge forward from the hips.', 'Hands on the back thigh. Breathe slowly.'],
    mistakes: ['Rounding the back to reach further.', 'Bouncing: hold still and breathe.'],
    swaps: ['childs_pose', 'quad_stretch'],
    anim: {
      fix: 'f.ankle',
      keys: [
        { t: 172, a: [22, 22, 14, 14], l: [33, 33, 30, -30], f: [150, 90] },
        { t: 132, h: 126, a: [38, 40, 30, 34], l: [33, 33, 32, -32], f: [150, 90] },
      ],
    },
  }),
  E('hip_flexor_stretch', {
    name: 'Kneeling hip flexor stretch',
    pattern: 'mobility', role: 'cooldown', mode: 'time', secs: 30, each: true, met: 2.3, flags: ['floor'],
    muscles: { quads: 1, glutes: 2 }, tempo: 5,
    cues: ['Kneel on one knee, the other foot flat in front.', 'Tuck the tail under and ease the hips forward.', 'Stand tall; feel it at the front of the back hip.'],
    mistakes: ['Arching the lower back instead of tucking the tail.', 'Front knee collapsing inwards.'],
    swaps: ['quad_stretch'],
    anim: {
      fix: 'n.ankle',
      keys: [
        { t: 180, a: [30, 70, 30, 70], l: [88, 0, -6, -96], f: [90, -82] },
        { t: 182, a: [26, 70, 26, 70], l: [76, 14, -22, -100], f: [90, -84] },
      ],
    },
  }),
  E('childs_pose', {
    name: 'Child’s pose',
    pattern: 'mobility', role: 'cooldown', mode: 'time', secs: 45, met: 2.3, flags: ['floor'],
    muscles: { lower_back: 1, back: 2, shoulders: 2 }, tempo: 6,
    cues: ['Kneel, sit back towards your heels.', 'Walk the hands forward and rest the chest down.', 'Breathe into your back.'],
    mistakes: ['Forcing the hips down if knees complain: put a cushion under them.'],
    swaps: ['hamstring_stretch'],
    anim: {
      fix: 'n.knee',
      keys: [
        { t: 80, h: 78, a: [93, 96, 91, 96], l: [76, -95, 74, -95], f: [-95, -95], b: 2 },
        { t: 82, h: 80, a: [94, 96, 92, 96], l: [76, -95, 74, -95], f: [-95, -95], b: 3.5 },
      ],
    },
  }),
  E('quad_stretch', {
    name: 'Standing quad stretch',
    pattern: 'mobility', role: 'cooldown', mode: 'time', secs: 30, each: true, met: 2.3,
    muscles: { quads: 1 }, tempo: 5,
    cues: ['Hold a wall or chair.', 'Bring one heel to your bum and hold the ankle.', 'Knees together, tuck the tail under.'],
    mistakes: ['Arching the back.', 'Letting the knee drift out to the side.'],
    swaps: ['hip_flexor_stretch'],
    anim: {
      fix: 'f.ankle',
      keys: [
        { t: 180, a: [-12, -11, 80, 86], l: [-5, -170, 0, 0], f: [-150, 90] },
        { t: 178, a: [-14, -12, 80, 86], l: [-9, -172, 0, 0], f: [-150, 90] },
      ],
      props: [{ k: 'wall', at: 'f.wrist', dx: 2 }],
    },
  }),

  // ------------------------------------------------------------ bodyweight
  E('bw_squat', {
    name: 'Bodyweight squat',
    pattern: 'squat', role: 'main', reps: [10, 15], met: 6, flags: ['knee'],
    muscles: { quads: 1, glutes: 1, core: 2 }, tempo: 3,
    easier: 'chair_squat', harder: 'goblet_squat', swaps: ['chair_squat', 'glute_bridge', 'step_up'],
    cues: ['Feet shoulder-width, toes turned out a little.', 'Sit back and down, knees following the toes.', 'Push the floor away to stand; arms forward for balance.'],
    mistakes: ['Heels lifting: sit back more.', 'Knees caving in: push them out over the toes.'],
    anim: {
      keys: [
        { t: 180, a: [5, 5, -3, -3], l: [0, 0, 0, 0] },
        { t: 138, h: 150, a: [86, 88, 80, 86], l: [80, -34, 78, -34] },
      ],
    },
  }),
  E('chair_squat', {
    name: 'Sit-to-stand (chair squat)',
    pattern: 'squat', role: 'main', kit: ['chair'], reps: [8, 12], met: 4.5,
    muscles: { quads: 1, glutes: 1 }, tempo: 3.5,
    harder: 'bw_squat', swaps: ['bw_squat', 'glute_bridge', 'wall_sit'],
    cues: ['Stand just in front of a sturdy chair.', 'Sit down slowly, barely touching the seat.', 'Lean forward a little and stand up without using your hands.'],
    mistakes: ['Dropping onto the chair.', 'Pushing off the knees with your hands.'],
    anim: {
      keys: [
        { t: 180, a: ARMS_CROSSED, l: [0, 0, 0, 0] },
        { t: 148, h: 158, a: [-18, 112, -18, 112], l: [90, 2, 88, 2] },
      ],
      props: [{ k: 'chair', at: 'hip', key: 1, w: 18, back: true }],
    },
  }),
  E('reverse_lunge', {
    name: 'Reverse lunge',
    pattern: 'lunge', role: 'main', reps: [8, 12], each: true, met: 6, level: 2, flags: ['knee'],
    muscles: { quads: 1, glutes: 1, hamstrings: 2 }, tempo: 3.5,
    easier: 'step_up', harder: 'db_reverse_lunge', swaps: ['step_up', 'bw_squat', 'glute_bridge'],
    cues: ['Step one foot back and lower the back knee towards the floor.', 'Front shin stays fairly upright.', 'Push through the front heel to come back.'],
    mistakes: ['Front knee shooting forward past the toes.', 'Wobbling: hold a wall until balance improves.'],
    anim: {
      keys: [
        { t: 180, a: ON_HIPS, l: [0, 0, 0, 0] },
        { t: 176, a: ON_HIPS, l: [86, 0, -24, -100], f: [90, 22] },
      ],
    },
  }),
  E('step_up', {
    name: 'Step-up',
    pattern: 'lunge', role: 'main', kit: ['chair'], reps: [8, 12], each: true, met: 6.5,
    muscles: { quads: 1, glutes: 1, calves: 2 }, tempo: 3,
    harder: 'reverse_lunge', swaps: ['reverse_lunge', 'bw_squat'],
    cues: ['Use the bottom stair or a low, solid step.', 'Whole foot on the step, push through that heel.', 'Stand tall at the top, then step down slowly.'],
    mistakes: ['Pushing off the back foot instead of the front.', 'Using a wobbly chair: it must be solid.'],
    anim: {
      fixY: -12,
      keys: [
        { t: 172, a: [20, 60, -20, 40], l: [70, -20, 10, -35] },
        { t: 180, a: [-22, 40, 32, 95], l: [0, 0, 76, -4] },
      ],
      props: [{ k: 'step', at: 'n.ankle', dx: 2, w: 24, h: 10 }],
    },
  }),
  E('glute_bridge', {
    name: 'Glute bridge',
    pattern: 'hinge', role: 'main', reps: [12, 15], met: 4, flags: ['floor'],
    muscles: { glutes: 1, hamstrings: 2, core: 2 }, tempo: 3,
    harder: 'db_rdl', swaps: ['bw_squat', 'hinge_drill'],
    cues: ['Lie on your back, knees bent, feet flat near your bum.', 'Squeeze your glutes and lift the hips until knees, hips and shoulders line up.', 'Pause at the top, lower slowly.'],
    mistakes: ['Arching the lower back: lift with the glutes.', 'Feet too far away: you’ll feel it in the hamstrings.'],
    anim: {
      keys: [
        { ...SUPINE_KNEES },
        { t: -62, h: -88, a: [104, 98, 104, 98], l: [104, 26, 102, 26] },
      ],
    },
  }),
  E('wall_sit', {
    name: 'Wall sit',
    pattern: 'squat', role: 'accessory', mode: 'time', secs: 30, met: 4, flags: ['hold', 'knee'],
    muscles: { quads: 1, glutes: 2 }, tempo: 4,
    easier: 'chair_squat', swaps: ['chair_squat', 'glute_bridge'],
    cues: ['Back flat on the wall, walk the feet out.', 'Slide down until the thighs are close to level.', 'Knees over ankles. Breathe the whole time.'],
    mistakes: ['Holding your breath.', 'Knees in front of the toes: walk the feet further out.'],
    anim: {
      keys: [
        { t: 180, a: [5, 5, -3, -3], l: [90, 0, 88, 0] },
        { t: 180, a: [7, 7, -1, -1], l: [90, 0, 88, 0], b: 0.6 },
      ],
      props: [{ k: 'wall', at: 'hip', dx: -4.6 }],
    },
  }),
  E('calf_raise', {
    name: 'Calf raise',
    pattern: 'calf', role: 'accessory', reps: [12, 20], met: 3.5,
    muscles: { calves: 1 }, tempo: 2.4,
    swaps: ['march'],
    cues: ['Hold a wall or chair lightly.', 'Rise onto the balls of the feet as high as you can.', 'Lower slowly all the way.'],
    mistakes: ['Bouncing at the bottom.', 'Rolling onto the outside of the feet.'],
    anim: {
      fix: 'n.toe',
      keys: [
        { t: 180, a: [72, 82, 66, 82], l: [0, 0, 0, 0] },
        { t: 180, a: [72, 82, 66, 82], l: [0, 0, 0, 0], f: [32, 32] },
      ],
      props: [{ k: 'wall', at: 'n.wrist', dx: 2 }],
    },
  }),
  E('pushup', {
    name: 'Push-up',
    pattern: 'push', role: 'main', reps: [6, 12], met: 6.5, level: 2, flags: ['floor', 'wrist'],
    muscles: { chest: 1, triceps: 1, shoulders: 2, core: 2 }, tempo: 2.6,
    easier: 'knee_pushup', swaps: ['knee_pushup', 'incline_pushup', 'db_floor_press'],
    cues: ['Hands just wider than shoulders, body in one straight line.', 'Lower the chest towards the floor, elbows angled back.', 'Push the floor away; keep the hips in line.'],
    mistakes: ['Hips sagging or piking up.', 'Elbows flared straight out to the sides.'],
    anim: {
      fix: 'n.toe', plant: ['n.wrist', 'f.wrist'],
      keys: [
        { t: 108, h: 104, a: [2, 0, 4, 2], l: [-72, -72, -72, -72], f: [5, 5] },
        { t: 91, h: 88, a: [-105, 45, -103, 47], l: [-89, -89, -89, -89], f: [5, 5] },
      ],
    },
  }),
  E('knee_pushup', {
    name: 'Knee push-up',
    pattern: 'push', role: 'main', reps: [8, 12], met: 5, flags: ['floor', 'wrist'],
    muscles: { chest: 1, triceps: 1, shoulders: 2 }, tempo: 2.6,
    easier: 'incline_pushup', harder: 'pushup', swaps: ['incline_pushup', 'pushup'],
    cues: ['Knees on a towel, body straight from knees to head.', 'Lower the chest between the hands.', 'Press back up, squeezing the chest.'],
    mistakes: ['Bending at the hips (bum in the air).', 'Only moving the head down.'],
    anim: {
      fix: 'n.knee', plant: ['n.wrist', 'f.wrist'],
      keys: [
        { t: 125, h: 120, a: [2, 0, 4, 2], l: [-55, -140, -55, -140], f: [-150, -150] },
        { t: 98, h: 94, a: [-100, 45, -98, 47], l: [-82, -140, -82, -140], f: [-150, -150] },
      ],
    },
  }),
  E('incline_pushup', {
    name: 'Incline push-up (counter)',
    pattern: 'push', role: 'main', reps: [8, 15], met: 4.5, flags: [],
    muscles: { chest: 1, triceps: 1, shoulders: 2 }, tempo: 2.6,
    harder: 'knee_pushup', swaps: ['knee_pushup', 'chest_press'],
    cues: ['Hands on a kitchen counter or sturdy table edge.', 'Walk the feet back until the body is a straight slope.', 'Bring the chest to the edge, then push away.'],
    mistakes: ['Using something that can slide or tip.', 'Letting the hips drop.'],
    anim: {
      fix: 'n.toe', plant: ['n.wrist', 'f.wrist'],
      keys: [
        { t: 130, h: 128, a: [40, 40, 42, 42], l: [-50, -50, -50, -50], f: [20, 20] },
        { t: 123, h: 120, a: [-2, 90, 0, 92], l: [-57, -57, -57, -57], f: [20, 20] },
      ],
      props: [{ k: 'counter', at: 'n.wrist' }],
    },
  }),
  E('chair_dip', {
    name: 'Chair dip',
    pattern: 'push', role: 'accessory', kit: ['chair'], reps: [6, 12], met: 5, level: 2, flags: ['shoulder', 'wrist'],
    muscles: { triceps: 1, chest: 2, shoulders: 2 }, tempo: 2.6,
    swaps: ['db_kickback', 'cable_pushdown', 'knee_pushup'],
    cues: ['Hands on the front edge of a solid chair, fingers forward.', 'Bend the elbows straight back to lower the hips.', 'Press up; keep the shoulders down away from the ears.'],
    mistakes: ['Going too deep: stop when the upper arms are level.', 'Elbows flaring out.'],
    anim: {
      fix: 'n.wrist', fixY: -20, plant: ['n.ankle', 'f.ankle'],
      keys: [
        { t: 180, a: [0, 0, 2, 2], l: [80, 10, 78, 10] },
        { t: 178, a: [-80, 6, -78, 8], l: [100, 20, 98, 20] },
      ],
      props: [{ k: 'chair', at: 'n.wrist', dx: -5, w: 18, h: 18, back: true }],
    },
  }),
  E('plank', {
    name: 'Forearm plank',
    pattern: 'core', role: 'core', mode: 'time', secs: 30, met: 4, flags: ['floor', 'hold'],
    muscles: { core: 1, shoulders: 2, glutes: 2 }, tempo: 4,
    easier: 'dead_bug', harder: 'side_plank', swaps: ['dead_bug', 'bird_dog'],
    cues: ['Elbows under shoulders, forearms on the floor.', 'Squeeze glutes and brace as if about to be poked in the belly.', 'Breathe steadily; stop before the hips sag.'],
    mistakes: ['Hips sagging or high in the air.', 'Holding your breath.'],
    anim: {
      fix: 'n.toe', plant: ['n.wrist', 'f.wrist'],
      keys: [
        { t: 100, h: 98, a: [0, 90, 2, 92], l: [-80, -80, -80, -80], f: [5, 5] },
        { t: 101, h: 98, a: [0, 90, 2, 92], l: [-79, -79, -79, -79], f: [5, 5], b: 0.6 },
      ],
    },
  }),
  E('side_plank', {
    name: 'Side plank',
    pattern: 'core', role: 'core', mode: 'time', secs: 20, each: true, met: 4, level: 2, flags: ['floor', 'hold'],
    muscles: { core: 1, shoulders: 2, glutes: 2 }, tempo: 4,
    easier: 'plank', swaps: ['plank', 'dead_bug'],
    cues: ['Lie on your side, elbow under the shoulder.', 'Lift the hips so the body is straight.', 'Bend the bottom knee to make it easier.'],
    mistakes: ['Hips dropping back.', 'Shoulder creeping up to the ear.'],
    anim: {
      fix: 'n.toe', plant: ['n.wrist'],
      keys: [
        { t: 107, h: 104, a: [2, [90, 0.35], 178, 178], l: [-73, -73, -73, -73], f: [5, 5] },
        { t: 106, h: 104, a: [2, [90, 0.35], 176, 176], l: [-74, -74, -74, -74], f: [5, 5] },
      ],
    },
  }),
  E('dead_bug', {
    name: 'Dead bug',
    pattern: 'core', role: 'core', reps: [6, 10], each: true, met: 3.5, flags: ['floor'],
    muscles: { core: 1 }, tempo: 4,
    harder: 'plank', swaps: ['bird_dog', 'plank'],
    cues: ['On your back, arms to the ceiling, knees above hips.', 'Lower one arm and the opposite leg slowly.', 'Keep the lower back pressed into the floor; breathe out as you reach.'],
    mistakes: ['Back arching off the floor.', 'Moving fast: slow is harder and better.'],
    anim: {
      fix: 'hip', loop: true,
      keys: [
        { t: -90, h: -96, a: [178, 178, 176, 176], l: [178, 90, 176, 90] },
        { t: -90, h: -96, a: [-96, -96, 176, 176], l: [178, 90, 102, 96] },
        { t: -90, h: -96, a: [178, 178, 176, 176], l: [178, 90, 176, 90] },
        { t: -90, h: -96, a: [178, 178, -96, -96], l: [102, 96, 176, 90] },
        { t: -90, h: -96, a: [178, 178, 176, 176], l: [178, 90, 176, 90] },
      ],
    },
  }),
  E('bird_dog', {
    name: 'Bird dog',
    pattern: 'core', role: 'core', reps: [6, 10], each: true, met: 3, flags: ['floor', 'wrist'],
    muscles: { core: 1, lower_back: 1, glutes: 2 }, tempo: 4,
    swaps: ['dead_bug', 'plank'],
    cues: ['On all fours, back flat.', 'Reach one arm forward and the opposite leg back.', 'Hold a breath’s length, keep the hips level, swap sides.'],
    mistakes: ['Lifting the leg too high and arching.', 'Hips twisting open.'],
    anim: {
      fix: 'hip', loop: true,
      keys: [
        { ...FOURS },
        { ...FOURS, a: [100, 98, 2, 2], l: [0, -90, -92, -92], f: [-90, -100] },
        { ...FOURS },
        { ...FOURS, a: [0, 0, 100, 98], l: [-92, -92, 2, -90], f: [-100, -90] },
        { ...FOURS },
      ],
    },
  }),
  E('prone_y_raise', {
    name: 'Lying Y raise',
    pattern: 'pull', role: 'accessory', reps: [10, 12], met: 3.5, flags: ['floor'],
    muscles: { back: 1, shoulders: 2, lower_back: 2 }, tempo: 3,
    swaps: ['db_row', 'low_row'],
    cues: ['Lie face down, arms overhead in a Y, thumbs up.', 'Squeeze the shoulder blades and lift the arms and chest a little.', 'Hold a second, lower slowly.'],
    mistakes: ['Cranking the neck up: look at the floor.', 'Lifting too high with the lower back.'],
    anim: {
      fix: 'hip',
      keys: [
        { t: 90, h: 92, a: [96, 96, 98, 98], l: [-90, -90, -90, -90], f: [-90, -90] },
        { t: 84, h: 82, a: [72, 72, 74, 74], l: [-90, -90, -90, -90], f: [-90, -90] },
      ],
    },
  }),

  // ------------------------------------------------------------ cardio
  E('mountain_climber', {
    name: 'Mountain climbers',
    pattern: 'cardio', role: 'cardio', mode: 'time', secs: 30, met: 8, level: 2, flags: ['floor', 'wrist'],
    muscles: { core: 1, shoulders: 2, quads: 2 }, tempo: 0.9,
    easier: 'march', swaps: ['march', 'step_jack'],
    cues: ['High plank, hands under shoulders.', 'Drive one knee towards the chest, then swap.', 'Keep the hips low and the pace steady.'],
    mistakes: ['Bum high in the air.', 'Hands creeping forward.'],
    anim: {
      fix: 'n.wrist', plant: ['n.wrist', 'f.wrist'], loop: true,
      keys: [
        { t: 106, h: 102, a: [0, 0, 2, 2], l: [55, -40, -72, -72], f: [10, 5] },
        { t: 106, h: 102, a: [0, 0, 2, 2], l: [-72, -72, 55, -40], f: [5, 10] },
        { t: 106, h: 102, a: [0, 0, 2, 2], l: [55, -40, -72, -72], f: [10, 5] },
      ],
    },
  }),
  E('jumping_jack', {
    name: 'Jumping jacks',
    pattern: 'cardio', role: 'cardio', mode: 'time', secs: 30, met: 8, flags: ['jump'],
    muscles: { calves: 1, shoulders: 2 }, tempo: 1,
    easier: 'step_jack', swaps: ['step_jack', 'march', 'shadow_boxing'],
    cues: ['Jump the feet out as the arms go up.', 'Jump back in as the arms come down.', 'Stay light on the balls of the feet.'],
    mistakes: ['Landing flat-footed and heavy.', 'Locking the knees.'],
    anim: {
      view: 'front', fix: 'hip',
      keys: [
        { t: 180, a: [8, 8, 8, 8], l: [2, 2, 2, 2], f: [90, 90] },
        { t: 180, a: [168, 175, 168, 175], l: [22, 22, 22, 22], f: [90, 90], y: 2 },
      ],
    },
  }),
  E('step_jack', {
    name: 'Step jacks (no jumping)',
    pattern: 'cardio', role: 'cardio', mode: 'time', secs: 30, met: 5,
    muscles: { calves: 1, shoulders: 2 }, tempo: 2,
    harder: 'jumping_jack', swaps: ['march', 'shadow_boxing'],
    cues: ['Step one foot out to the side as both arms go up.', 'Bring it back, then the other side.', 'Keep a brisk rhythm: quiet but still puffing.'],
    mistakes: ['Half-hearted arms: reach right up.'],
    anim: {
      view: 'front', fix: 'hip', loop: true,
      keys: [
        { t: 180, a: [8, 8, 8, 8], l: [2, 2, 2, 2] },
        { t: 180, a: [160, 172, 160, 172], l: [24, 24, 2, 2] },
        { t: 180, a: [8, 8, 8, 8], l: [2, 2, 2, 2] },
        { t: 180, a: [160, 172, 160, 172], l: [2, 2, 24, 24] },
        { t: 180, a: [8, 8, 8, 8], l: [2, 2, 2, 2] },
      ],
    },
  }),
  E('high_knees', {
    name: 'High knees',
    pattern: 'cardio', role: 'cardio', mode: 'time', secs: 30, met: 8, level: 2, flags: ['jump'],
    muscles: { quads: 1, calves: 2, core: 2 }, tempo: 0.8,
    easier: 'march', swaps: ['march', 'step_jack'],
    cues: ['Run on the spot, knees to hip height.', 'Pump the arms.', 'Stay on the balls of the feet.'],
    mistakes: ['Leaning back.', 'Landing heavily.'],
    anim: {
      fix: 'hip', loop: true,
      keys: [
        { t: 178, a: [-35, 50, 45, 125], l: [95, -5, -6, -10], f: [90, 40], y: 1.5 },
        { t: 178, a: [45, 125, -35, 50], l: [-6, -10, 95, -5], f: [40, 90], y: 1.5 },
        { t: 178, a: [-35, 50, 45, 125], l: [95, -5, -6, -10], f: [90, 40], y: 1.5 },
      ],
    },
  }),
  E('burpee', {
    name: 'Burpee',
    pattern: 'cardio', role: 'cardio', mode: 'reps', reps: [6, 10], met: 8, level: 3, flags: ['jump', 'floor', 'wrist', 'knee'],
    muscles: { quads: 1, chest: 1, core: 2, shoulders: 2 }, tempo: 3,
    easier: 'mountain_climber', swaps: ['squat_jump', 'mountain_climber', 'step_jack'],
    cues: ['Squat, hands on the floor.', 'Step or jump the feet back to a plank, then back in.', 'Stand and jump, arms up.'],
    mistakes: ['Collapsing the hips in the plank.', 'Landing heavily from the jump.'],
    anim: {
      loop: true,
      keys: [
        { t: 180, a: ARMS_DOWN, l: [0, 0, 0, 0] },
        { t: 110, h: 120, a: [2, 0, 4, 2], l: [92, -40, 90, -40] },
        { t: 108, h: 104, a: [2, 0, 4, 2], l: [-72, -72, -72, -72], f: [5, 5], pin: 'n.wrist' },
        { t: 110, h: 120, a: [2, 0, 4, 2], l: [92, -40, 90, -40], pin: 'n.wrist' },
        { t: 180, a: [170, 175, 168, 175], l: [-4, -4, -4, -4], f: [30, 30], y: 7 },
        { t: 180, a: ARMS_DOWN, l: [0, 0, 0, 0] },
      ],
    },
  }),
  E('squat_jump', {
    name: 'Squat jump',
    pattern: 'cardio', role: 'cardio', reps: [8, 12], met: 8, level: 2, flags: ['jump', 'knee'],
    muscles: { quads: 1, glutes: 1, calves: 2 }, tempo: 1.6,
    easier: 'bw_squat', swaps: ['bw_squat', 'step_jack'],
    cues: ['Squat down, arms back.', 'Jump up, swinging the arms.', 'Land softly back into the squat.'],
    mistakes: ['Stiff-legged landings.', 'Knees caving in on landing.'],
    anim: {
      keys: [
        { t: 138, h: 150, a: [-40, -30, -44, -34], l: [78, -34, 76, -34] },
        { t: 180, a: [150, 165, 146, 162], l: [-3, -3, -3, -3], f: [28, 28], y: 9 },
      ],
    },
  }),
  E('shadow_boxing', {
    name: 'Shadow boxing',
    pattern: 'cardio', role: 'cardio', mode: 'time', secs: 40, met: 5.5,
    muscles: { shoulders: 1, core: 2 }, tempo: 1.4,
    swaps: ['step_jack', 'march'],
    cues: ['Feet staggered, hands up by your chin.', 'Punch straight out, turning the hip, and snap back to guard.', 'Keep moving on light feet.'],
    mistakes: ['Locking the elbow hard on each punch.', 'Dropping the hands between punches.'],
    anim: {
      fix: 'hip', loop: true,
      keys: [
        { t: 180, a: GUARD, l: [16, 0, -16, -6] },
        { t: 176, a: [86, 88, 34, 152], l: [16, 0, -16, -6] },
        { t: 180, a: GUARD, l: [16, 0, -16, -6] },
        { t: 174, a: [40, 150, 86, 88], l: [16, 0, -16, -6] },
        { t: 180, a: GUARD, l: [16, 0, -16, -6] },
      ],
    },
  }),
  E('skipping', {
    name: 'Skipping (jump rope)',
    pattern: 'cardio', role: 'cardio', kit: ['rope'], mode: 'time', secs: 40, met: 11, level: 2, flags: ['jump'],
    muscles: { calves: 1, shoulders: 2 }, tempo: 0.7,
    easier: 'step_jack', swaps: ['jumping_jack', 'step_jack'],
    cues: ['Elbows in, turn the rope from the wrists.', 'Small, quick hops on the balls of the feet.', 'Start with short bursts and rest.'],
    mistakes: ['Jumping too high.', 'Swinging from the shoulders.'],
    anim: {
      view: 'front', fix: 'hip', loop: true,
      keys: [
        { t: 180, a: [22, 40, 22, 40], l: [2, 2, 2, 2], y: 0 },
        { t: 180, a: [22, 40, 22, 40], l: [2, 2, 2, 2], y: 3 },
        { t: 180, a: [22, 40, 22, 40], l: [2, 2, 2, 2], y: 0 },
      ],
      props: [{ k: 'rope' }],
    },
  }),

  // ------------------------------------------------------------ dumbbells
  E('goblet_squat', {
    name: 'Goblet squat',
    pattern: 'squat', role: 'main', kit: ['dumbbells'], load: 'db', reps: [8, 12], met: 7, flags: ['knee'],
    muscles: { quads: 1, glutes: 1, core: 2 }, tempo: 3,
    easier: 'bw_squat', swaps: ['bw_squat', 'leg_press', 'db_reverse_lunge'],
    cues: ['Hold one dumbbell upright at your chest, elbows down.', 'Sit down between your knees, chest up.', 'Drive up through the whole foot.'],
    mistakes: ['Letting the weight pull the chest forward.', 'Heels lifting.'],
    anim: {
      keys: [
        { t: 180, a: [16, 160, 14, 160], l: [0, 0, 0, 0] },
        { t: 140, h: 152, a: [40, 165, 38, 165], l: [80, -34, 78, -34] },
      ],
      props: [{ k: 'db', to: 'goblet' }],
    },
  }),
  E('db_rdl', {
    name: 'Dumbbell Romanian deadlift',
    pattern: 'hinge', role: 'main', kit: ['dumbbells'], load: 'db', reps: [8, 12], met: 7, level: 2, flags: ['back'],
    muscles: { hamstrings: 1, glutes: 1, lower_back: 2 }, tempo: 3.5,
    easier: 'glute_bridge', swaps: ['glute_bridge', 'leg_curl', 'hinge_drill'],
    cues: ['Dumbbells in front of the thighs, soft knees.', 'Push the hips back and slide the weights down the legs.', 'Stop at mid-shin with a flat back, squeeze the glutes to stand.'],
    mistakes: ['Rounding the back to reach the floor.', 'Squatting instead of hinging.'],
    anim: {
      keys: [
        { t: 180, a: [2, 2, -2, -2], l: [0, 0, 0, 0] },
        { t: 124, h: 116, a: [2, 0, -2, -2], l: [44, -6, 42, -6] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_row', {
    name: 'One-arm dumbbell row',
    pattern: 'pull', role: 'main', kit: ['dumbbells', 'chair'], load: 'db', reps: [8, 12], each: true, met: 6,
    muscles: { back: 1, biceps: 2, shoulders: 2 }, tempo: 2.8,
    swaps: ['low_row', 'lat_pulldown', 'prone_y_raise'],
    cues: ['One hand on a chair or bench, back flat.', 'Pull the dumbbell towards your hip, elbow close to the body.', 'Lower all the way with control.'],
    mistakes: ['Twisting the body to swing the weight up.', 'Shrugging towards the ear.'],
    anim: {
      fix: 'f.ankle', plant: ['f.wrist'],
      keys: [
        { t: 106, h: 104, a: [0, 0, 24, 6], l: [30, -10, -22, -6] },
        { t: 106, h: 104, a: [-118, 4, 24, 6], l: [30, -10, -22, -6] },
      ],
      props: [{ k: 'bench', at: 'f.wrist', w: 20, h: 22 }, { k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_floor_press', {
    name: 'Dumbbell floor press',
    pattern: 'push', role: 'main', kit: ['dumbbells'], load: 'db', reps: [8, 12], met: 6, flags: ['floor'],
    muscles: { chest: 1, triceps: 1, shoulders: 2 }, tempo: 2.8,
    swaps: ['chest_press', 'pushup', 'knee_pushup'],
    cues: ['Lie on your back, knees bent, a dumbbell in each hand.', 'Elbows on the floor at about 45° from your sides.', 'Press straight up over the chest, lower until the elbows touch.'],
    mistakes: ['Bouncing the elbows off the floor.', 'Elbows flared straight out.'],
    anim: {
      fix: 'n.ankle',
      keys: [
        { ...SUPINE_KNEES, a: [64, 178, 66, 178] },
        { ...SUPINE_KNEES, a: [180, 180, 178, 178] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_shoulder_press', {
    name: 'Dumbbell shoulder press',
    pattern: 'push_v', role: 'main', kit: ['dumbbells'], load: 'db', reps: [8, 12], met: 6, flags: ['overhead'],
    muscles: { shoulders: 1, triceps: 2, core: 2 }, tempo: 2.8,
    swaps: ['db_lateral_raise', 'chest_press', 'incline_pushup'],
    cues: ['Stand or sit tall, dumbbells at shoulder height.', 'Press up until the arms are straight, weights over your head.', 'Lower to the shoulders with control.'],
    mistakes: ['Leaning back to push.', 'Shrugging up at the top.'],
    anim: {
      view: 'front', fix: 'hip',
      keys: [
        { t: 180, a: [80, 178, 80, 178], l: [4, 4, 4, 4] },
        { t: 180, a: [162, 176, 162, 176], l: [4, 4, 4, 4] },
      ],
      props: [{ k: 'db', to: ['n.wrist', 'f.wrist'] }],
    },
  }),
  E('db_lateral_raise', {
    name: 'Lateral raise',
    pattern: 'push_v', role: 'accessory', kit: ['dumbbells'], load: 'db', reps: [10, 15], met: 4.5,
    muscles: { shoulders: 1 }, tempo: 2.8,
    swaps: ['db_shoulder_press', 'arm_circles'],
    cues: ['Light dumbbells by your sides, slight bend in the elbows.', 'Raise the arms out to shoulder height, leading with the elbows.', 'Lower slowly; no swinging.'],
    mistakes: ['Using a weight so heavy you swing.', 'Lifting above shoulder height and shrugging.'],
    anim: {
      view: 'front', fix: 'hip',
      keys: [
        { t: 180, a: [10, 8, 10, 8], l: [4, 4, 4, 4] },
        { t: 180, a: [84, 80, 84, 80], l: [4, 4, 4, 4] },
      ],
      props: [{ k: 'db', to: ['n.wrist', 'f.wrist'] }],
    },
  }),
  E('db_curl', {
    name: 'Dumbbell curl',
    pattern: 'arms', role: 'accessory', kit: ['dumbbells'], load: 'db', reps: [10, 12], met: 4.5,
    muscles: { biceps: 1 }, tempo: 2.6,
    swaps: ['cable_curl'],
    cues: ['Stand tall, elbows by your sides.', 'Curl the weights up without moving the elbows.', 'Lower all the way down slowly.'],
    mistakes: ['Swinging the body.', 'Elbows drifting forward.'],
    anim: {
      keys: [
        { t: 180, a: [2, 4, -2, 2], l: [0, 0, 0, 0] },
        { t: 180, a: [6, 150, 2, 146], l: [0, 0, 0, 0] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_kickback', {
    name: 'Triceps kickback',
    pattern: 'arms', role: 'accessory', kit: ['dumbbells'], load: 'db', reps: [10, 12], each: true, met: 4.5, flags: ['back'],
    muscles: { triceps: 1 }, tempo: 2.6,
    swaps: ['cable_pushdown', 'chair_dip'],
    cues: ['Lean forward, a hand on your knee or a chair, back flat.', 'Upper arm along your side, elbow bent.', 'Straighten the arm back, squeeze, and return.'],
    mistakes: ['Swinging the upper arm.', 'Rounding the back.'],
    anim: {
      keys: [
        { t: 118, h: 112, a: [-62, 2, 40, 12], l: [22, -6, -10, -4] },
        { t: 118, h: 112, a: [-62, -62, 40, 12], l: [22, -6, -10, -4] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_reverse_lunge', {
    name: 'Dumbbell reverse lunge',
    pattern: 'lunge', role: 'main', kit: ['dumbbells'], load: 'db', reps: [8, 10], each: true, met: 7, level: 2, flags: ['knee'],
    muscles: { quads: 1, glutes: 1, hamstrings: 2 }, tempo: 3.5,
    easier: 'reverse_lunge', swaps: ['reverse_lunge', 'step_up', 'goblet_squat'],
    cues: ['A dumbbell in each hand by your sides.', 'Step back and lower the back knee towards the floor.', 'Push through the front heel to return.'],
    mistakes: ['Front knee caving in.', 'Leaning far forward.'],
    anim: {
      keys: [
        { t: 180, a: [2, 2, -2, -2], l: [0, 0, 0, 0] },
        { t: 176, a: [4, 4, 0, 0], l: [86, 0, -24, -100], f: [90, 22] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),
  E('db_thruster', {
    name: 'Dumbbell thruster',
    pattern: 'squat', role: 'cardio', kit: ['dumbbells'], load: 'db', reps: [8, 12], met: 8, level: 2, flags: ['overhead', 'knee'],
    muscles: { quads: 1, shoulders: 1, glutes: 2, core: 2 }, tempo: 2.6,
    easier: 'goblet_squat', swaps: ['goblet_squat', 'db_shoulder_press'],
    cues: ['Dumbbells at your shoulders.', 'Squat down, then drive up and press the weights overhead in one move.', 'Lower them back to the shoulders as you squat again.'],
    mistakes: ['Pressing with bent, wobbly wrists.', 'Rushing so the back arches.'],
    anim: {
      keys: [
        { t: 140, h: 152, a: [40, 170, 36, 170], l: [80, -34, 78, -34] },
        { t: 180, a: [174, 178, 172, 178], l: [0, 0, 0, 0] },
      ],
      props: [{ k: 'db', to: ['n.wrist'] }],
    },
  }),

  // ------------------------------------------------------------ home multi-gym
  E('lat_pulldown', {
    name: 'Lat pulldown',
    pattern: 'pull_v', role: 'main', kit: ['high_pulley'], load: 'stack', reps: [8, 12], met: 6, flags: ['overhead'],
    muscles: { back: 1, biceps: 2 }, tempo: 2.8,
    swaps: ['low_row', 'db_row', 'prone_y_raise'],
    cues: ['Thighs under the pads, hands a bit wider than shoulders.', 'Lean back slightly and pull the bar to your upper chest.', 'Let it rise slowly until the arms are straight.'],
    mistakes: ['Pulling behind the neck.', 'Swinging the body to move the weight.'],
    anim: {
      fix: 'hip', fixY: -24,
      keys: [
        { t: 174, a: [168, 172, 166, 172], l: [86, 4, 84, 4] },
        { t: 170, a: [-18, 162, -20, 162], l: [86, 4, 84, 4] },
      ],
      props: [{ k: 'seat', at: 'hip', w: 16 }, { k: 'pulley', at: 'shoulder', dx: 3, dy: -62, to: 'n.wrist' }],
    },
  }),
  E('low_row', {
    name: 'Seated cable row',
    pattern: 'pull', role: 'main', kit: ['low_pulley'], load: 'stack', reps: [8, 12], met: 6,
    muscles: { back: 1, biceps: 2, lower_back: 2 }, tempo: 2.8,
    swaps: ['db_row', 'lat_pulldown', 'prone_y_raise'],
    cues: ['Sit tall, feet braced, knees slightly bent.', 'Pull the handle to your belly, elbows close.', 'Squeeze the shoulder blades, then let the arms go long.'],
    mistakes: ['Rocking back and forth.', 'Rounding forward at the start.'],
    anim: {
      fix: 'hip',
      keys: [
        { t: 172, h: 176, a: [84, 88, 82, 88], l: [84, 98, 82, 98], f: [170, 170] },
        { t: 182, a: [-28, 86, -30, 86], l: [84, 98, 82, 98], f: [170, 170] },
      ],
      props: [{ k: 'pulley', at: 'n.ankle', dx: 10, dy: -2, to: 'n.wrist' }, { k: 'frame', at: 'n.ankle', dx: 10 }],
    },
  }),
  E('chest_press', {
    name: 'Machine chest press',
    pattern: 'push', role: 'main', kit: ['chest_press'], load: 'stack', reps: [8, 12], met: 6,
    muscles: { chest: 1, triceps: 1, shoulders: 2 }, tempo: 2.8,
    swaps: ['db_floor_press', 'pushup', 'incline_pushup'],
    cues: ['Seat set so the handles line up with mid-chest.', 'Press forward until the arms are nearly straight.', 'Come back slowly until you feel a stretch across the chest.'],
    mistakes: ['Locking the elbows hard.', 'Shoulders rolling forward off the pad.'],
    anim: {
      fix: 'hip', fixY: -22,
      keys: [
        { ...SEATED, a: [-52, 90, -50, 90] },
        { ...SEATED, a: [88, 88, 86, 88] },
      ],
      props: [{ k: 'seat', at: 'hip', w: 16 }, { k: 'back', on: true }, { k: 'lever', at: 'shoulder', dx: -2, dy: -26, to: 'n.wrist' }],
    },
  }),
  E('pec_deck', {
    name: 'Pec deck (butterfly)',
    pattern: 'push', role: 'accessory', kit: ['pec_deck'], load: 'stack', reps: [10, 15], met: 5,
    muscles: { chest: 1, shoulders: 2 }, tempo: 2.8,
    swaps: ['chest_press', 'db_floor_press'],
    cues: ['Back flat on the pad, forearms or hands on the arms.', 'Bring the arms together in front of your chest.', 'Open slowly to a comfortable stretch.'],
    mistakes: ['Letting the weight yank the arms back.', 'Shrugging.'],
    anim: {
      view: 'front', fix: 'hip', fixY: -22,
      keys: [
        { t: 180, a: [86, 176, 86, 176], l: [[0, 0.3], 0, [0, 0.3], 0] },
        { t: 180, a: [[84, 0.3], 176, [84, 0.3], 176], l: [[0, 0.3], 0, [0, 0.3], 0] },
      ],
      props: [{ k: 'seat', at: 'hip', w: 24 }],
    },
  }),
  E('leg_extension', {
    name: 'Leg extension',
    pattern: 'squat', role: 'accessory', kit: ['leg_ext'], load: 'stack', reps: [10, 15], met: 5,
    muscles: { quads: 1 }, tempo: 2.8,
    swaps: ['bw_squat', 'wall_sit', 'leg_press'],
    cues: ['Knees at the edge of the seat, pad on the front of the ankles.', 'Straighten the legs, squeezing the thighs.', 'Lower with control; don’t let the stack bang.'],
    mistakes: ['Kicking the weight up.', 'Lifting the bum off the seat.'],
    anim: {
      fix: 'hip', fixY: -27,
      keys: [
        { t: 176, a: [12, 40, 8, 40], l: [90, 2, 88, 2] },
        { t: 176, a: [12, 40, 8, 40], l: [90, 84, 88, 84] },
      ],
      props: [{ k: 'seat', at: 'hip', w: 20 }, { k: 'back', on: true }, { k: 'arm', at: 'n.knee', dx: 1, to: 'n.ankle' }],
    },
  }),
  E('leg_curl', {
    name: 'Leg curl',
    pattern: 'hinge', role: 'accessory', kit: ['leg_curl'], load: 'stack', reps: [10, 15], met: 5,
    muscles: { hamstrings: 1, calves: 2 }, tempo: 2.8,
    swaps: ['glute_bridge', 'db_rdl'],
    cues: ['Lying or standing, depending on your machine: pad just above the heels.', 'Curl the heels towards your bum.', 'Lower slowly all the way.'],
    mistakes: ['Hips lifting off the bench.', 'Jerking the weight.'],
    anim: {
      fix: 'hip', fixY: -24,
      keys: [
        { t: 90, h: 92, a: [20, 4, 22, 4], l: [-90, -90, -90, -90], f: [-90, -90] },
        { t: 90, h: 92, a: [20, 4, 22, 4], l: [-90, 160, -90, 160], f: [-120, -120] },
      ],
      props: [{ k: 'bench', at: 'hip', dx: 6, w: 40 }, { k: 'arm', at: 'n.knee', dx: -1, dy: 2, to: 'n.ankle' }],
    },
  }),
  E('cable_pushdown', {
    name: 'Triceps pushdown',
    pattern: 'arms', role: 'accessory', kit: ['high_pulley'], load: 'stack', reps: [10, 15], met: 4.5,
    muscles: { triceps: 1 }, tempo: 2.6,
    swaps: ['db_kickback', 'chair_dip'],
    cues: ['Face the high pulley, elbows tucked at your sides.', 'Push the bar down until the arms are straight.', 'Let it rise to chest height without moving the elbows.'],
    mistakes: ['Elbows drifting forward.', 'Leaning over the bar to push with bodyweight.'],
    anim: {
      keys: [
        { t: 172, a: [4, 140, 2, 138], l: [0, 0, 0, 0] },
        { t: 172, a: [4, 6, 2, 4], l: [0, 0, 0, 0] },
      ],
      props: [{ k: 'pulley', at: 'shoulder', dx: 15, dy: -32, to: 'n.wrist' }, { k: 'frame', at: 'shoulder', dx: 17 }],
    },
  }),
  E('cable_curl', {
    name: 'Cable curl',
    pattern: 'arms', role: 'accessory', kit: ['low_pulley'], load: 'stack', reps: [10, 15], met: 4.5,
    muscles: { biceps: 1 }, tempo: 2.6,
    swaps: ['db_curl'],
    cues: ['Face the low pulley, elbows by your sides.', 'Curl the handle up towards your shoulders.', 'Lower all the way slowly.'],
    mistakes: ['Leaning back to lift it.', 'Elbows moving forward.'],
    anim: {
      keys: [
        { t: 180, a: [4, 14, 2, 12], l: [0, 0, 0, 0] },
        { t: 180, a: [8, 150, 6, 148], l: [0, 0, 0, 0] },
      ],
      props: [{ k: 'pulley', at: 'n.ankle', dx: 18, dy: -2, to: 'n.wrist' }, { k: 'frame', at: 'n.ankle', dx: 20 }],
    },
  }),
  E('leg_press', {
    name: 'Leg press',
    pattern: 'squat', role: 'main', kit: ['leg_press'], load: 'stack', reps: [10, 12], met: 7, flags: ['knee'],
    muscles: { quads: 1, glutes: 1, hamstrings: 2 }, tempo: 3,
    swaps: ['goblet_squat', 'bw_squat', 'leg_extension'],
    cues: ['Back flat on the pad, feet hip-width on the plate.', 'Lower until the knees are bent to about 90°.', 'Press through the heels without locking the knees.'],
    mistakes: ['Lower back lifting off the pad at the bottom.', 'Knees caving in.'],
    anim: {
      fix: 'hip', fixY: -16,
      keys: [
        { t: -140, h: -145, a: [40, 70, 38, 70], l: [150, 40, 148, 40], f: [160, 160] },
        { t: -140, h: -145, a: [40, 70, 38, 70], l: [112, 112, 110, 110], f: [200, 200] },
      ],
      props: [{ k: 'seat', at: 'hip', w: 14 }, { k: 'back', on: true, off: 5 }, { k: 'plate', to: 'n.ankle', to2: 'n.toe' }],
    },
  }),
]

export const EXERCISE_BY_ID = Object.fromEntries(EXERCISES.map((x) => [x.id, x]))

export const exerciseById = (id) => EXERCISE_BY_ID[id] || null

/** Does the user's kit cover this exercise? kit: the keys they have. */
export function hasKit(ex, kit = []) {
  return (ex.kit || []).every((k) => kit.includes(k))
}

// Ready-made sessions (the Workouts sheet's presets, now guided). `circuit`
// runs the moves round by round instead of all sets of one move first.
export const GUIDED_PRESETS = [
  {
    id: 'station_circuit',
    name: '15-min station circuit',
    circuit: true,
    items: [
      { ex: 'bw_squat', sets: 3, reps: [12, 12], rest: 20 },
      { ex: 'knee_pushup', sets: 3, reps: [8, 10], rest: 20 },
      { ex: 'reverse_lunge', sets: 3, reps: [10, 10], rest: 20 },
      { ex: 'plank', sets: 3, secs: 30, rest: 20 },
      { ex: 'jumping_jack', sets: 3, secs: 30, rest: 45 },
    ],
  },
  {
    id: 'full_body_bw',
    name: '20-min full body, no equipment',
    circuit: true,
    items: [
      { ex: 'bw_squat', sets: 4, reps: [15, 15], rest: 20 },
      { ex: 'pushup', sets: 4, reps: [10, 10], rest: 20 },
      { ex: 'glute_bridge', sets: 4, reps: [12, 12], rest: 20 },
      { ex: 'burpee', sets: 4, reps: [8, 8], rest: 20 },
      { ex: 'mountain_climber', sets: 4, secs: 30, rest: 45 },
    ],
  },
  {
    id: 'db_strength',
    name: 'Dumbbell strength',
    items: [
      { ex: 'goblet_squat', sets: 3, reps: [10, 10], rest: 75 },
      { ex: 'db_row', sets: 3, reps: [10, 10], rest: 60 },
      { ex: 'db_floor_press', sets: 3, reps: [10, 10], rest: 75 },
      { ex: 'db_rdl', sets: 3, reps: [10, 10], rest: 75 },
      { ex: 'db_shoulder_press', sets: 3, reps: [12, 12], rest: 60 },
    ],
  },
  {
    id: 'hiit_12',
    name: 'HIIT 12 minutes',
    circuit: true,
    items: [
      { ex: 'burpee', sets: 3, secs: 40, rest: 20 },
      { ex: 'high_knees', sets: 3, secs: 40, rest: 20 },
      { ex: 'squat_jump', sets: 3, secs: 40, rest: 20 },
      { ex: 'mountain_climber', sets: 3, secs: 40, rest: 20 },
    ],
  },
  {
    id: 'skipping',
    name: 'Skipping intervals',
    items: [{ ex: 'skipping', sets: 10, secs: 30, rest: 40 }],
  },
  {
    id: 'mobility_10',
    name: '10-min evening mobility',
    items: [
      { ex: 'cat_cow', sets: 1, reps: [10, 10], rest: 10 },
      { ex: 'hip_flexor_stretch', sets: 1, secs: 45, rest: 10 },
      { ex: 'hamstring_stretch', sets: 1, secs: 45, rest: 10 },
      { ex: 'quad_stretch', sets: 1, secs: 30, rest: 10 },
      { ex: 'childs_pose', sets: 1, secs: 60, rest: 0 },
    ],
  },
]
