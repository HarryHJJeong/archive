// 유튜브 영상의 제목과 채널 이름을 가져온다 (API 키 필요 없음)
module.exports = async (req, res) => {
  const v = String(req.query.v || '');
  if (!/^[\w-]{11}$/.test(v)) return res.status(400).json({ error: 'bad id' });
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + v));
    if (!r.ok) return res.status(404).json({ error: 'not found' });
    const d = await r.json();
    res.setHeader('Cache-Control', 's-maxage=86400');
    res.status(200).json({ title: d.title, author_name: d.author_name });
  } catch { res.status(502).json({ error: 'fetch failed' }); }
};
