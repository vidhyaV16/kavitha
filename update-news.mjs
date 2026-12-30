// Writes news.json: today's headlines (Tamil and English) and 8 days of weather.
// GitHub runs this by itself every day: see .github/workflows/daily-news.yml. It needs no password or key.
import { readFile, writeFile } from 'node:fs/promises';

// l: 0 = shown in Tamil, 1 = shown in English. If one feed is down, the others still fill the list.
const FEEDS = [
  { l: 0, s: 'ஒன்இந்தியா தமிழ்', u: 'https://tamil.oneindia.com/rss/feeds/tamil-news-fb.xml', host: 'oneindia.com' },
  { l: 0, s: 'BBC தமிழ்', u: 'https://feeds.bbci.co.uk/tamil/rss.xml', host: 'bbc.com' },
  { l: 1, s: 'Oneindia', u: 'https://www.oneindia.com/rss/feeds/oneindia-fb.xml', host: 'oneindia.com' },
];
const EACH = 8, PER_KIND = 3, HOURS = 48;
const KINDS = [
  [/tamil-?nadu|chennai|coimbatore|madurai/, ['தமிழ்நாடு', 'Tamil Nadu']],
  [/sports|cricket/, ['விளையாட்டு', 'Sports']],
  [/business/, ['வணிகம்', 'Business']],
  [/entertainment|movies|cinema/, ['சினிமா', 'Cinema']],
  [/international|world/, ['உலகம்', 'World']],
  [/india|bengaluru|mumbai|delhi/, ['இந்தியா', 'India']],
];
// advertising, and distressing stories that do not belong on a family home page
const ADS = /partner-content|spotlight|in-news|in-the-news|sponsored/;
const SKIP = /கொலை|படுகொலை|பலாத்கார|பாலியல்|தற்கொலை|ஆபாச|கள்ளக்காதல்|murder|rape|suicide|sexual|molest|behead|obscene|porn/i;
const TOWNS = [
  [['சென்னை', 'Chennai'], 13.08, 80.27], [['கோவை', 'Coimbatore'], 11.02, 76.96],
  [['மதுரை', 'Madurai'], 9.93, 78.12], [['வாணியம்பாடி', 'Vaniyambadi'], 12.68, 78.62],
];

const today = new Date(Date.now() + 198e5).toISOString().slice(0, 10); // the date in India
const get = async u => {
  const r = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'family-news-page/1.0 (RSS reader)' } });
  if (!r.ok) throw new Error(r.status + ' ' + u);
  return r;
};
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const text = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] != '#' ? ENT[e.toLowerCase()] ?? m
    : String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(/^#x/i.test(e) ? 2 : 1), /^#x/i.test(e) ? 16 : 10) || 32)))
  .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, t) => text((x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')) || [])[1] || '');

async function headlines(f) {
  const xml = await (await get(f.u)).text(), out = [];
  for (const [, x] of xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)) {
    const t = tag(x, 'title'), link = tag(x, 'link'), when = Date.parse(tag(x, 'pubDate'));
    let url; try { url = new URL(link); } catch { continue; }
    const h = url.hostname;
    if (url.protocol != 'https:' || !(h == f.host || h.endsWith('.' + f.host))) continue;
    const place = url.pathname.toLowerCase();
    if (t.length < 8 || SKIP.test(t) || ADS.test(place) || !(Date.now() - when < HOURS * 36e5)) continue;
    const k = (KINDS.find(([re]) => re.test(place.split('/').slice(1, -1).join('/'))) || [, ['செய்தி', 'News']])[1];
    out.push({ l: f.l, k, t: [t.slice(0, 160), t.slice(0, 160)],
      x: [`முழுச் செய்தியை ${f.s} தளத்தில் படிக்கலாம்.`, `Read the full story on ${f.s}.`], s: f.s, u: url.href, when });
  }
  return out;
}
function choose(list) {
  const seen = new Set(), n = {}, out = [];
  for (const i of list.sort((a, b) => b.when - a.when)) {
    const key = i.t[0].toLowerCase();
    if (seen.has(key) || (n[i.k[1]] || 0) >= PER_KIND) continue;
    seen.add(key); n[i.k[1]] = (n[i.k[1]] || 0) + 1; out.push(i);
  }
  const first = ['Tamil Nadu', 'India'], rank = i => { const p = first.indexOf(i.k[1]); return p < 0 ? 9 : p; };
  return out.slice(0, EACH).sort((a, b) => rank(a) - rank(b) || b.when - a.when).map(({ when, ...i }) => i);
}
const sky = c => c == 0 || c == 1 ? 'clear' : c == 2 ? 'partly_cloudy' : c == 3 ? 'cloudy' : c == 45 || c == 48 ? 'fog'
  : c >= 95 ? 'thunder' : (c >= 51 && c <= 57) || c == 61 || c == 80 ? 'drizzle' : c >= 61 ? 'rain' : 'partly_cloudy';
async function weather() {
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + TOWNS.map(t => t[1]) + '&longitude=' + TOWNS.map(t => t[2])
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=8';
  const all = await (await get(u)).json();
  if (!Array.isArray(all) || all.length != TOWNS.length) throw new Error('unexpected weather reply');
  return all.map(({ daily: d }, i) => ({ city: TOWNS[i][0], days: d.time.map((x, n) => ({ d: x, c: sky(d.weather_code[n]),
    hi: Math.round(d.temperature_2m_max[n]), lo: Math.round(d.temperature_2m_min[n]), r: Math.round(d.precipitation_probability_max[n] ?? 0) })) }));
}

const old = JSON.parse(await readFile('news.json', 'utf8').catch(() => '{}'));
const got = await Promise.allSettled(FEEDS.map(headlines)), wx = await weather().catch(e => (console.log('weather:', e.message), null));
got.forEach((g, i) => console.log(FEEDS[i].s + ':', g.status == 'fulfilled' ? g.value.length + ' headlines' : g.reason.message));
const fresh = got.flatMap(g => g.value || []), items = [0, 1].flatMap(l => choose(fresh.filter(i => i.l == l)));
// with no Tamil headlines, keep yesterday's list and its date; the page then shows newspaper links once it is 3 days old
const good = items.some(i => i.l == 0);
if (!good && !wx) { console.log('Nothing could be read today; news.json is unchanged.'); process.exit(1); }
const next = { date: good ? today : old.date, items: good ? items : old.items, weather: wx || old.weather };
await writeFile('news.json', JSON.stringify(next, null, 1) + '\n');
console.log(`news.json: ${next.date}, ${next.items?.length ?? 0} headlines, weather ${wx ? 'updated' : 'kept'}`);
