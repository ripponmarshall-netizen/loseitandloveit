export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack']
export const MEAL_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }
// Parts of one day's calories, so shades of the calorie ink rather than four colours.
const ink = (pct) => `color-mix(in srgb, var(--kcal) ${pct}%, var(--card))`
export const MEAL_COLOR = { breakfast: ink(100), lunch: ink(68), dinner: ink(42), snack: ink(22) }
// Icon names in components/ui.jsx: sunrise, midday sun, moon and a star, an apple.
export const MEAL_ICON = { breakfast: 'sunrise', lunch: 'sun', dinner: 'moonStar', snack: 'apple' }
