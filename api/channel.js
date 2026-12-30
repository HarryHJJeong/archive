// 채널 이름, 사진, 최신 영상 목록 (API 키 없이 쓰는 기본 방법, 최신 15개까지)
const un = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const H = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36', 'accept-language': 'ko,en;q=0.8', cookie: 'SOCS=CAI' };
async function feed(q) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch('https://www.youtube.com/feeds/videos.xml?' + q, { headers: H });
      if (r.ok) {
        const x = await r.text();
        return { name: un((x.match(/<author>\s*<name>([^<]*)/) || [])[1]), v: x.split('<entry>').slice(1).map(e => ({
          id: (e.match(/<yt:videoId>([\w-]{11})</) || [])[1], t: un((e.match(/<title>([^<]*)/) || [])[1]),
          at: Date.parse((e.match(/<published>([^<]*)/) || [])[1]) || 0, sh: /youtube\.com\/shorts\//.test(e) ? 1 : 0 })).filter(v => v.id) };
      }
    } catch {}
  }
  return null;
}
module.exports = async (req, res) => {
  const k = String(req.query.k || '');
  if (!/^(UC[\w-]{22}|@[^\s\/?#&"'<>]{2,60}|(c|user)\/[^\s\/?#&"'<>]{1,80})$/.test(k)) return res.status(400).json({ error: 'bad channel' });
  let id = k.startsWith('UC') ? k : '', name = '', img = '';
  try {
    const path = id ? 'channel/' + id : k.split('/').map(p => p[0] === '@' ? '@' + encodeURIComponent(p.slice(1)) : encodeURIComponent(p)).join('/');
    const h = await (await fetch('https://www.youtube.com/' + path, { headers: H })).text();
    id = id || (h.match(/"externalId":"(UC[\w-]{22})"/) || h.match(/youtube\.com\/channel\/(UC[\w-]{22})/) || [])[1] || '';
    name = un((h.match(/<meta property="og:title" content="([^"]*)"/) || [])[1]);
    img = un((h.match(/<meta property="og:image" content="([^"]*)"/) || [])[1]);
  } catch {}
  if (!id) return res.status(404).json({ error: 'channel not found' });
  let [a, b] = await Promise.all([feed('playlist_id=UULF' + id.slice(2)), feed('playlist_id=UUSH' + id.slice(2))]);
  if (!a) { const all = await feed('channel_id=' + id); if (all) { a = { name: all.name, v: all.v.filter(v => !v.sh) }; b = b || { v: all.v.filter(v => v.sh) }; } }
  if (!a && !b) return res.status(502).json({ error: 'feed unavailable', id, name, img });
  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
  res.status(200).json({ id, name: name || (a && a.name) || '', img, videos: a ? a.v : [], shorts: b ? b.v : [] });
};
