const off = async () => { throw new Error('Mimi’s AI is switched off in this trial copy.') }
export async function streamCoach({ onText }) {
  const text = 'This is a trial copy, so I can’t think for real here. In your own app I’d answer from your log.'
  onText?.(text)
  return text
}
export const estimateMeal = off
export const requestCheckin = off
export const requestGoalEstimate = off
export const requestWorkoutPlan = off
export const searchFoodDatabases = async () => ({ foods: [], results: [] })
export const photoToBase64 = off
