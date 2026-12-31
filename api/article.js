// 아티클 페이지의 원본 HTML을 대신 받아온다. 본문만 골라내는 일은 앱(브라우저)에서 한다.
const dns = require('dns').promises, net = require('net');
const MAX = 4e6;
const bad = ip => {
  if (net.isIPv6(ip)) { const m = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? bad(m[1]) : !/^[23]/.test(ip); }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b > 15 && b < 32) || (a === 192 && b === 168) || (a === 100 && b > 63 && b < 128) || (a === 198 && (b === 18 || b === 19));
};
async function check(u) {
  if (!/^https?:$/.test(u.protocol) || u.username || (u.port && !['80', '443'].includes(u.port))) throw Error('bad');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(h) ? [h] : (await dns.lookup(h, { all: true })).map(x => x.address);
  if (!ips.length || ips.some(bad)) throw Error('bad');
}
const HDR = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'ko,en;q=0.8' };
async function get(u, ms = 9000) {
  u = new URL(u);
  let r;
  for (let i = 0; ; i++) {
    await check(u);
    r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(ms), headers: HDR });
    const to = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!to) break;
    if (i > 5) throw Error('loop');
    u = new URL(to, u);
  }
  if (!r.ok) throw Object.assign(Error('blocked'), { status: r.status });
  const type = r.headers.get('content-type') || '', parts = []; let size = 0;
  if (!/html|xml|rss|atom/i.test(type)) throw Error('type');
  for await (const c of r.body) { size += c.length; if (size > MAX) break; parts.push(Buffer.from(c)); }
  const buf = Buffer.concat(parts);
  const cs = (type.match(/charset=["']?([\w-]+)/i) || buf.subarray(0, 3000).toString('latin1').match(/(?:charset|encoding)=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  let text; try { text = new TextDecoder(cs).decode(buf); } catch { text = buf.toString('utf8'); }
  return { url: u.href, text };
}
const slim = h => h.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<svg\b[\s\S]*?<\/svg>|<!--[\s\S]*?-->/gi, '');
const isFeed = t => /<(rss|feed|rdf:RDF)[\s>]/i.test(t.slice(0, 2000)) && /<(item|entry)[\s>]/i.test(t);
// 사이트의 새 글 목록(RSS)을 찾는다: 알려진 주소 → 페이지에 적힌 주소 → 흔한 주소
async function site(u) {
  const h = u.hostname.replace(/^(www|m)\./, ''), seg = u.pathname.split('/').filter(Boolean), known = [];
  if (h === 'hbr.org' && !seg.length) known.push('http://feeds.harvardbusiness.org/harvardbusiness/', 'http://feeds.hbr.org/harvardbusiness/');
  if (h === 'blog.naver.com' && seg[0]) known.push(`https://rss.blog.naver.com/${encodeURIComponent(seg[0])}.xml`);
  if (h === 'medium.com' && seg[0]) known.push(`https://medium.com/feed/${seg[0]}`);
  if (h === 'velog.io' && seg[0]) known.push(`https://v2.velog.io/rss/${seg[0].replace(/^@/, '')}`);
  const tryAll = async list => { const r = await Promise.all(list.map(x => get(x, 7000).then(d => isFeed(d.text) ? d : null, () => null))); return r.find(Boolean) || null; };
  const [page, k] = await Promise.all([get(u).catch(e => ({ err: e })), known.length ? tryAll(known) : null]);
  if (page.text && isFeed(page.text)) return { url: page.url, feed: page.text, html: '' };
  let feed = k;
  const base = page.url || u.href;
  if (!feed && page.text) {
    const links = (page.text.match(/<link\b[^>]*>/gi) || []).filter(l => /application\/(rss|atom)\+xml/i.test(l) && !/comment/i.test(l)).map(l => (l.match(/href=["']([^"']+)/i) || [])[1]).filter(Boolean).slice(0, 4).map(x => { try { return new URL(x.replace(/&amp;/g, '&'), base).href; } catch { return ''; } }).filter(Boolean);
    if (links.length) feed = await tryAll(links);
  }
  if (!feed) {
    const o = new URL(base).origin, p = new URL(base).pathname.replace(/\/$/, '');
    feed = await tryAll([...new Set([p + '/feed', p + '/rss', ...(p && page.text ? [] : ['/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'])])].map(x => o + x));
  }
  if (!feed && !page.text) throw page.err;
  return { url: base, feed: feed ? feed.text : '', html: page.text ? slim(page.text) : '' };
}
module.exports = async (req, res) => {
  const from = req.headers && req.headers['sec-fetch-site'];
  if (from && from !== 'same-origin') return res.status(403).json({ error: 'not allowed' });
  let u;
  try {
    u = new URL(String(req.query.u || ''));
    // 네이버 블로그는 본문이 모바일 주소에 바로 들어 있다
    const n = u.hostname === 'blog.naver.com' && (u.pathname.match(/^\/([\w-]+)\/(\d+)/) || (u.searchParams.get('logNo') && [0, u.searchParams.get('blogId'), u.searchParams.get('logNo')]));
    if (n) u = new URL(`https://m.blog.naver.com/${encodeURIComponent(n[1])}/${encodeURIComponent(n[2])}`);
  } catch { return res.status(400).json({ error: 'bad link' }); }
  try {
    if (req.query.feed) { const d = await site(u); res.setHeader('Cache-Control', 's-maxage=600'); return res.status(200).json(d); }
    const d = await get(u);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ url: d.url, html: slim(d.text) });
  } catch (e) {
    const m = e.message;
    res.status(m === 'bad' ? 400 : m === 'type' ? 415 : 502).json({ error: m === 'bad' ? 'bad link' : m === 'type' ? 'not a page' : m === 'blocked' ? 'blocked' : 'unreachable', status: e.status });
  }
};
