/** Whole seconds split into minutes and seconds. */
export function splitDuration(totalSeconds: number): { minutes: number; seconds: number } {
  const whole = Math.round(totalSeconds);
  return { minutes: Math.floor(whole / 60), seconds: whole % 60 };
}
