import { venueDateISO } from "./reservation-date";

/**
 * A small, recurring Christmas accent for the home page. Use the venue's
 * calendar, and include both 25 December and Ethiopian Christmas on 7 January.
 * The decorations appear from 25 November through 8 January, inclusive.
 */
export function isChristmasSeason(now: Date = new Date()): boolean {
  const monthDay = venueDateISO(now).slice(5);
  return monthDay >= "11-25" || monthDay <= "01-08";
}
