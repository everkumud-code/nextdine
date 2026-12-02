import test from 'node:test';
import assert from 'node:assert/strict';
import { isoCalendarDate, isCalendarDateOnOrAfter } from './purchases.validation';

test('ISO calendar date accepts valid dates and leap days',()=>{
 for(const value of ['2026-12-02','2000-02-29','2024-02-29','2026-04-30']){
  assert.equal(isoCalendarDate.safeParse(value).success,true,value);
 }
});

test('ISO calendar date rejects impossible dates and invalid formats',()=>{
 for(const value of ['2026-02-29','2026-02-30','2026-04-31','2026-13-01','2026-00-10','2026-01-00','26-01-01','2026/01/01','2026-1-01','']){
  assert.equal(isoCalendarDate.safeParse(value).success,false,value);
 }
});

test('ISO calendar date applies Gregorian leap-year rules',()=>{
 assert.equal(isoCalendarDate.safeParse('1900-02-29').success,false);
 assert.equal(isoCalendarDate.safeParse('2000-02-29').success,true);
});

test('calendar date ordering accepts same or later expected dates',()=>{
 assert.equal(isCalendarDateOnOrAfter('2026-12-02','2026-12-02'),true);
 assert.equal(isCalendarDateOnOrAfter('2026-12-03','2026-12-02'),true);
 assert.equal(isCalendarDateOnOrAfter('2027-01-01','2026-12-31'),true);
});

test('calendar date ordering rejects an expected date before the order date',()=>{
 assert.equal(isCalendarDateOnOrAfter('2026-12-01','2026-12-02'),false);
 assert.equal(isCalendarDateOnOrAfter('2026-02-28','2026-03-01'),false);
});
