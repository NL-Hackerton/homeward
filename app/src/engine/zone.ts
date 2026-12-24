/** Times are read and shown as a clock at the scene would show them, which need not be the clock of this device. */
export const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const ZONES: string[] = [...new Set([HERE, ...Intl.supportedValuesOf("timeZone")])];

/** A date whose fields on this device read like the clock in `zone` at `real`. */
export function toScene(real: Date, zone: string): Date {
  return zone === HERE ? real : new Date(real.toLocaleString("en-US", { timeZone: zone }));
}

/** The moment at which the clock in `zone` shows the fields of `shown`. */
export function fromScene(shown: Date, zone: string): Date {
  if (zone === HERE) return shown;
  let real = shown;
  for (let i = 0; i < 2; i++) real = new Date(real.getTime() + shown.getTime() - toScene(real, zone).getTime());
  return real;
}
