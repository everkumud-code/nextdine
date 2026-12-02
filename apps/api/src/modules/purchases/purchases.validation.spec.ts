import test from 'node:test';
import assert from 'node:assert/strict';
import { isoCalendarDate } from './purchases.validation';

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
