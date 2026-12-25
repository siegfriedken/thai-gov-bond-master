// Observational evidence only. One record per five-minute slot; manual or push
// checks cannot start the trial or count as automatic coverage.
const slotMs=5*60_000, slotsRequired=72*60/5;
export function recordSoak(previous, {now,runId,automatic,healthy,deep,production,sourceErrors,restricted,publishedRevision}) {
  const time=+new Date(now);
  if (!Number.isFinite(time)) throw Error('Invalid observation clock');
  const slot=Math.floor(time/slotMs);
  const state=structuredClone(previous??{schema:1,phase:'V4.3-observation',startedAt:null,endsAt:null,slots:{}});
  if (!automatic || !/^\d+$/.test(runId??'')) return state;
  if (!state.startedAt) {
    if (!healthy) return state;
    state.startedAt=new Date(time).toISOString();
    state.endsAt=new Date(time+72*60*60_000).toISOString();
    state.startSlot=slot;
  }
  if (time>=Date.parse(state.endsAt)) {
    if (!state.completedAt) {
      state.completedAt=new Date(time).toISOString();
      const counts=state.summary??{expected:slotsRequired,observed:0,healthy:0,failed:0,deepHealthy:0};
      state.summary={...counts,missing:slotsRequired-counts.observed,
        coverageRate:counts.healthy/slotsRequired,
        coveragePass:counts.healthy>=Math.ceil(slotsRequired*0.99)};
    }
    return state;
  }
  if(slot<state.startSlot)return state;
  // Start slot is partial; the 72-hour window has 864 full-length equivalent slots.
  if(slot>=state.startSlot+slotsRequired)return state;
  const obs={runId,checkedAt:new Date(time).toISOString(),healthy:!!healthy,deep:!!deep,
    production,sourceErrors,restricted,publishedRevision};
  // Do not let a second successful run erase evidence of a failure in the same slot.
  const prior=state.slots[slot];
  if(!prior||prior.healthy&&!obs.healthy)state.slots[slot]=obs;
  const values=Object.values(state.slots);
  state.summary={expected:slotsRequired,observed:values.length,healthy:values.filter(x=>x.healthy).length,
    failed:values.filter(x=>!x.healthy).length,deepHealthy:values.filter(x=>x.deep&&x.healthy).length,
    lastObservedAt:new Date(time).toISOString()};
  return state;
}


// Recovery must preserve the previous record and start only after a deep,
// successful automatic observation. The existing 864-slot gate is unchanged.
export function recordRecoverySoak(previous, original, observation) {
  if (!original?.completedAt) return previous;
  if (!previous?.startedAt && (!observation.automatic || !observation.healthy || !observation.deep)) return previous;
  return recordSoak(previous ?? {schema:1,phase:'V4.3.1-retest',startedAt:null,endsAt:null,slots:{}}, observation);
}
