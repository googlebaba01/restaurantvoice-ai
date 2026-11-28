// IST time helpers and the demo clock.
// By default the demo clock starts at 19:30 IST today (evening shift, after a
// full lunch service), so a judge sees the same realistic state at any hour.
// DEMO_CLOCK=off uses the real time instead.

const IST = 330 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

let clock = { realStart: Date.now(), demoStart: Date.now() };

export function initClock({ demo = true, hour = 19, minute = 30 } = {}) {
  const real = Date.now();
  clock = demo
    ? { realStart: real, demoStart: istDayStart(real) + (hour * 60 + minute) * 60 * 1000 }
    : { realStart: real, demoStart: real };
}

export function now() {
  return clock.demoStart + (Date.now() - clock.realStart);
}

export function istDayStart(ms) {
  const shifted = ms + IST;
  return shifted - (((shifted % DAY) + DAY) % DAY) - IST;
}

export function dateKey(ms) {
  return new Date(ms + IST).toISOString().slice(0, 10);
}

export function istHour(ms) {
  return new Date(ms + IST).getUTCHours();
}

export function istWeekday(ms) {
  return new Date(ms + IST).getUTCDay();
}

export function shiftOf(ms) {
  return istHour(ms) < 16 ? 'morning' : 'evening';
}

export function shiftStart(ms) {
  return istDayStart(ms) + (shiftOf(ms) === 'morning' ? 10 : 16) * 60 * 60 * 1000;
}

export function formatTime(ms) {
  const d = new Date(ms + IST);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

export { DAY };
