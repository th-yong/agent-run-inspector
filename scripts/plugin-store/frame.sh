# frame.sh <id> <out.png>: one frame of compose.html at DPR 2 x zoom .75 -> 2400x1500
S=$(cd "$(dirname "$0")" && pwd); ID=$1; OUT=$S/$2
timeout 170 aside repl "const fp = await openTab('http://127.0.0.1:7461/compose.html#$ID'); await fp.waitForTimeout(2000);
const fi = await fp.evaluate(async () => { document.querySelectorAll('[id^=immersive-translate]').forEach((e) => e.remove()); await Promise.all([...document.images].map((i) => i.decode().catch(() => null))); const b = document.getElementById('$ID').getBoundingClientRect(); return { dpr: devicePixelRatio, w: b.width, h: b.height, x: b.left, y: b.top, popup: !!document.querySelector('[id^=immersive-translate]'), broken: [...document.images].filter((i) => !i.naturalWidth).length } });
console.log('INFO', JSON.stringify(fi)); const fb = await fp.screenshot({ clip: { x: fi.x, y: fi.y, width: fi.w, height: fi.h } }); console.log('B64', Buffer.from(fb).toString('base64')); await closeTab(fp)" > "$OUT.txt" 2>&1
grep -E "INFO|rror" "$OUT.txt" | cut -c1-500; grep '^B64' "$OUT.txt" | cut -c5- | base64 -d > "$OUT"; rm "$OUT.txt"; sips -g pixelWidth -g pixelHeight "$OUT" | tail -2 | awk '{printf "%s ", $2}'; echo
