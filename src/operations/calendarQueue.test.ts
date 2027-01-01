import test from 'node:test';
import assert from 'node:assert/strict';
import type { Post } from '../types';
import { calendarDestination, calendarStage, mergeCalendarPost } from './calendarQueue';

const draft = {id:'item',workspaceId:'a',status:'draft',scheduledAt:'2027-01-05T12:00:00Z'} as Post;
const scheduled:Post = {...draft,status:'scheduled',scheduledPublicationId:'job'};
test('review date does not override a rescheduled or published post',()=>{
  const review = {status:'approved' as const,scheduledAt:'2027-01-04T12:00:00Z'};
  assert.equal(calendarStage(scheduled,review),scheduled);
  assert.equal(calendarStage({...draft,status:'published'},review).status,'published');
  assert.equal(calendarStage(draft,review).status,'approved');
  assert.equal(calendarStage(draft,review).scheduledAt,review.scheduledAt);
});
test('planning without OAuth never grants scheduling rights',()=>{
  const accounts = [{id:'a',platform:'instagram'}];
  assert.equal(calendarDestination(false,['instagram'],[],[]),undefined);
  assert.ok(calendarDestination(false,[],[],[]));
  assert.ok(calendarDestination(true,['instagram'],[],accounts));
  assert.ok(calendarDestination(true,['facebook'],['a'],accounts));
  assert.ok(calendarDestination(true,['instagram','facebook'],['a'],accounts));
  assert.equal(calendarDestination(true,['instagram'],['a'],accounts),undefined);
});
test('a delayed confirmation cannot duplicate, overwrite another workspace or rewind a completed job',()=>{
  const other = {...draft,workspaceId:'b'};
  const first = mergeCalendarPost([other,draft],scheduled);
  assert.deepEqual(mergeCalendarPost(first,scheduled),[other,scheduled]);
  const done = {...scheduled,status:'published' as const};
  assert.deepEqual(mergeCalendarPost([done],scheduled),[done]);
  assert.deepEqual(mergeCalendarPost([scheduled],draft),[scheduled]);
});
