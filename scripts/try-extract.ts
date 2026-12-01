import { extractArticle } from '../src/server/extract/extractor.ts';
const url = process.argv[2];
if (!url) throw new Error('usage: node scripts/try-extract.ts <url>');
const before = process.memoryUsage().rss;
const r = await extractArticle({ url });
console.log(JSON.stringify({ ...r, content: r.content?.slice(0, 600) }, null, 2));
console.log('rss MB', Math.round(before / 1e6), '->', Math.round(process.memoryUsage().rss / 1e6));
