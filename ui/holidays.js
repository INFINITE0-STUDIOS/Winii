// Holidays and the user's birthday, as calendar events that can't be edited. Ones that move are worked out for any year, so nothing has to be looked up online.
const HOLS = new Map(); // by year
const HOL_CALS = Object.fromEntries(['islamic-umalqura', 'hebrew', 'chinese'].map(c => [c, new Intl.DateTimeFormat(`en-u-ca-${c}-nu-latn`, { month: c === 'hebrew' ? 'long' : 'numeric', day: 'numeric' })]));
/// Every holiday in a year, in order, and the birthday
function holidaysIn(y) {
  const us = Seasons.inUS(), born = S.settings?.birthday || '', key = `${us}${born}`, had = HOLS.get(y); if (had?.key === key) return had.list;
  const list = [], add = (d, name, color) => { const date = calIso(d); list.push({ id: `hol-${date}-${plain(name).replace(/ /g, '')}`, name, date, time: '', remind: 0, repeat: '', color, notes: '', app: '', special: true }); };
  const on_ = (m, d, name, color) => add(new Date(y, m - 1, d, 12), name, color), nth = (m, day, n, name, color) => { const f = new Date(y, m - 1, 1).getDay(); on_(m, 1 + (day - f + 7) % 7 + (n - 1) * 7, name, color); };
  const [bm, bd] = born.split('-').map(Number); if (bd) { on_(bm, Math.min(bd, new Date(y, bm, 0).getDate()), 'Your birthday', 1); list[0].birthday = true; }
  on_(1, 1, "New Year's Day", 3); on_(2, 14, "Valentine's Day", 1); on_(3, 17, "St. Patrick's Day", 4); on_(10, 31, 'Halloween', 2); on_(12, 24, 'Christmas Eve', 4); on_(12, 25, 'Christmas Day', 4); on_(12, 31, "New Year's Eve", 3);
  const e = Seasons.easter(y); add(new Date(y, e.getMonth(), e.getDate(), 12), 'Easter', 6); add(new Date(y, e.getMonth(), e.getDate() - 2, 12), 'Good Friday', 6);
  if (us) {
    nth(1, 1, 3, 'Martin Luther King Jr. Day', 0); on_(2, 2, 'Groundhog Day', 7); nth(2, 1, 3, "Presidents' Day", 0); nth(5, 0, 2, "Mother's Day", 1); on_(6, 19, 'Juneteenth', 0); nth(6, 0, 3, "Father's Day", 0); on_(7, 4, 'Fourth of July', 0); nth(9, 1, 1, 'Labor Day', 0);
    nth(10, 1, 2, "Columbus Day and Indigenous Peoples' Day", 0); on_(11, 11, 'Veterans Day', 0); nth(11, 4, 4, 'Thanksgiving', 2); on_(12, 26, 'Kwanzaa begins', 4); const may = new Date(y, 4, 31); on_(5, 31 - (may.getDay() + 6) % 7, 'Memorial Day', 0);
  }
  const NEAR = { 2027: 6, 2030: 3 }; // February days of the Lunar New Years whose new moon is minutes from midnight in China, which the built-in calendar gets wrong
  // These follow other calendars, so each day of the year is looked up in them
  const MOVES = { 'islamic-umalqura': { '9/1': ['Ramadan begins', 5], '10/1': ['Eid al-Fitr', 5], '12/10': ['Eid al-Adha', 5] }, chinese: { '1/1': ['Lunar New Year', 2] }, hebrew: { 'Tishri/1': ['Rosh Hashanah', 0], 'Tishri/10': ['Yom Kippur', 0], 'Kislev/25': ['Hanukkah begins', 0], 'Nisan/15': ['Passover begins', 0] } };
  for (let d = new Date(y, 0, 1, 12); d.getFullYear() === y; d.setDate(d.getDate() + 1)) for (const c in MOVES) { const p = Object.fromEntries(HOL_CALS[c].formatToParts(d).map(x => [x.type, x.value])), hit = MOVES[c][`${p.month}/${p.day}`]; if (hit) add(c === 'chinese' && NEAR[y] ? new Date(y, 1, NEAR[y], 12) : d, ...hit); }
  for (let n = 17; n < 48; n++) { const p = Seasons.phase(Date.UTC(y, 9, n, 12, 10)); if (p >= 29 / 30) { on_(10, n, 'Diwali', 2); break; } } // the first evening in India without a moon
  list.sort((a, b) => a.date.localeCompare(b.date)); HOLS.set(y, { key, list }); return list;
}
const specialsOn = iso => holidaysIn(+iso.slice(0, 4)).filter(e => e.date === iso);
/// Any event by its id, whether it's the user's own or a holiday
const findEvent = id => (S.events || []).find(e => e.id === id) || (id?.startsWith('hol-') ? holidaysIn(+id.slice(4, 8)).find(e => e.id === id) : null);
// A notification on the day, from 9 in the morning. The program remembers which day it last gave them for
if (ROLE === 'main') setInterval(() => {
  const now = new Date(), today = calIso(now); if (!loaded || booting || now.getHours() < 9 || S.settings.holidayTold === today) return; const l = specialsOn(today); if (l.length) send('holiday', { date: today, list: l.map(e => ({ id: e.id, title: e.birthday ? 'Happy birthday!' : e.name, text: e.birthday ? 'It\'s your birthday today' : 'Today' })) });
}, 5000);
