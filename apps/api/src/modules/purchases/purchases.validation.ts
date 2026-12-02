import { z } from 'zod';

/** ISO calendar date (YYYY-MM-DD), rejecting impossible dates such as 2026-02-30. */
export const isoCalendarDate = z.string().refine((value) => {
 const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
 if (!match) return false;
 const year = Number(match[1]);
 const month = Number(match[2]);
 const day = Number(match[3]);
 if (month < 1 || month > 12 || day < 1) return false;
 const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
 const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
 return day <= days[month - 1];
}, { message: 'Expected a valid ISO calendar date (YYYY-MM-DD)' });

/** Compare validated YYYY-MM-DD values without timezone conversion. */
export const isCalendarDateOnOrAfter = (date: string, minimum: string): boolean => date >= minimum;
