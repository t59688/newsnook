import assert from 'node:assert/strict'
import {startVisiblePoll} from '../src/lib/visiblePoll'
const visibility = Object.assign(new EventTarget(), {hidden:false})
let next=1
const timers = new Map<number,()=>void>()
const schedule=(f:()=>void,_ms:number)=>{const id=next++;timers.set(id,f);return id}
const cancel=(id:number)=>{timers.delete(id)}
let polls=0
let done!:()=>void
const stop=startVisiblePoll(()=>{polls++;return new Promise<void>(r=>done=r)},1500,visibility,schedule,cancel)
assert.equal(polls,1);assert.equal(timers.size,0,'slow native request must not overlap')
visibility.hidden=true;visibility.dispatchEvent(new Event('visibilitychange'));done();await Promise.resolve();await Promise.resolve()
assert.equal(timers.size,0,'no wakeups while hidden')
visibility.hidden=false;visibility.dispatchEvent(new Event('visibilitychange'));assert.equal(polls,2)
done();await Promise.resolve();await Promise.resolve();assert.equal(timers.size,1)
visibility.hidden=true;visibility.dispatchEvent(new Event('visibilitychange'));assert.equal(timers.size,0)
stop();visibility.hidden=false;visibility.dispatchEvent(new Event('visibilitychange'));assert.equal(polls,2)
console.log('DLNA status: no hidden timers, no overlapping requests, one immediate refresh on resume')
