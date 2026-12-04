#!/usr/bin/env node
/* 微信读书 → 随笔
 * ---------------------------------------------------------------------------
 * 同步「想法 / 点评」以及它所依附的那段原文（review.abstract）。
 * 想法是自己写的，原文是划线，两者一起放进同一条随笔的书籍模块里：
 *   书封 + 书名 / 作者 / 章节 + 原文摘录，下面是自己的想法。
 *
 * 取数走官网的 Agent API（Bearer key 绑定账号，不用抓 cookie）：
 *   /user/notebooks     哪些书有想法 + 书名作者封面
 *   /review/list/mine   每本书里的想法正文、原文摘录、时间、章节、星级
 *
 * 写入走博客自己的 Function（?action=memo_new），带 source=weread、ref=想法 id，
 * 库里有 (source, ref) 唯一索引：新想法插入，改过的想法就地更新，
 * 所以这个脚本可以放心地反复跑。
 *
 * 最后一轮是「对账」：把这次在微信读书里能看到的全部想法 id 发给 ?action=memo_prune，
 * 网站上有、微信读书里已经没有的，就删掉 —— 删想法、删书、改成私密都会同步下来。
 * 只要有一本书没拉成功，就跳过对账，绝不在数据不全的时候删东西。
 *
 * 用法：
 *   node tools/sync-weread.mjs --dry     只看会写什么，不落库
 *   node tools/sync-weread.mjs           真写
 *   node tools/sync-weread.mjs --no-prune   只增改，不删
 *
 * 环境变量：WEREAD_API_KEY、ADMIN_TOKEN，可选 API_URL（默认线上函数地址）
 * ------------------------------------------------------------------------- */
import process from 'node:process';

const KEY = process.env.WEREAD_API_KEY || '';
const TOKEN = process.env.ADMIN_TOKEN || '';
const API = process.env.API_URL ||
  'https://netlify-starter-jysx.netlify.app/.netlify/functions/comment';
const GATEWAY = 'https://i.weread.qq.com/api/agent/gateway';
const SKILL_VERSION = '1.0.3';
const DRY = process.argv.includes('--dry');
const NO_PRUNE = process.argv.includes('--no-prune');

if (!KEY) {
  console.error('缺少 WEREAD_API_KEY');
  process.exit(1);
}
if (!TOKEN && !DRY) {
  console.error('缺少 ADMIN_TOKEN');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wr(apiName, params) {
  const res = await fetch(GATEWAY, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ api_name: apiName, ...params, skill_version: SKILL_VERSION }),
  });
  const data = await res.json();
  if (data.errcode) {
    throw new Error(`${apiName} 失败：${data.errcode} ${data.errmsg || ''}`);
  }
  return data;
}

/* 有笔记的书（游标分页，不能用 offset） */
async function listBooks() {
  const out = [];
  let lastSort = undefined;
  for (let page = 0; page < 20; page++) {
    const d = await wr('/user/notebooks', lastSort ? { count: 50, lastSort } : { count: 50 });
    out.push(...(d.books || []));
    if (!d.hasMore) break;
    const last = out[out.length - 1];
    if (!last || !last.sort) break;
    lastSort = last.sort;
    await sleep(200);
  }
  return out;
}

/* 单本书的个人想法（含章节点评与整本书评，也带出划线原文 abstract） */
async function listReviews(bookId) {
  const out = [];
  let synckey = 0;
  for (let page = 0; page < 10; page++) {
    const d = await wr('/review/list/mine', {
      bookid: bookId,
      count: 50,
      ...(synckey ? { synckey } : {}),
    });
    out.push(...(d.reviews || []));
    if (!d.hasMore) break;
    synckey = d.synckey;
    if (!synckey) break;
    await sleep(200);
  }
  return out;
}

const iso = (sec) => new Date(sec * 1000).toISOString();

/* 想法里自带的封面常是 s_ 小图（70px），首页那张相片卡会糊；
   换成同名的 t6_ 大图（约 300px），换不到就保持原样 */
const hiResCover = (u) => String(u || '').replace(/\/s_([^/]+)$/, '/t6_$1');

async function main() {
  console.log(`== 微信读书 → 随笔${DRY ? '（演练，不写库）' : ''}`);

  const books = await listBooks();
  const withNotes = books.filter((b) => Number(b.reviewCount) > 0);
  console.log(`有笔记的书 ${books.length} 本，其中有想法的 ${withNotes.length} 本`);

  const items = [];
  const alive = new Set();      /* 这次在微信读书里仍然存在的想法 id */
  let broken = 0;               /* 拉失败的书，> 0 就不做对账 */

  for (const b of withNotes) {
    const id = b.book.bookId;
    let rows = [];
    try {
      rows = await listReviews(id);
    } catch (e) {
      broken++;
      console.warn(`  跳过《${b.book.title}》：${e.message}`);
      continue;
    }

    for (const r of rows) {
      const rv = r.review || {};
      const ref = rv.reviewId || r.reviewId;
      if (!ref) continue;

      /* 私密想法不进 alive：之前公开、后来改成私密的，会被对账撤下来 */
      if (rv.isPrivate) continue;

      const abstract = String(rv.abstract || '').replace(/\s+/g, ' ').trim();
      const text = String(rv.content || '').trim();
      if (!text) continue;                     /* 只有划线没有想法的不发 */

      alive.add(ref);
      items.push({
        ref,
        text,
        abstract,
        at: iso(rv.createTime),
        book: b.book.title || '',
        author: b.book.author || '',
        cover: b.book.cover || hiResCover(rv.book && rv.book.cover) || '',
        link: b.book.deepLink || b.book.readerLink || '',
        chapter: rv.chapterName || '',
        star: typeof rv.star === 'number' && rv.star >= 0 ? Math.round(rv.star / 20) : null,
        isReview: rv.isFinish === 1,
      });
    }
    await sleep(250);
  }

  items.sort((a, b) => (a.at < b.at ? -1 : 1));
  const booksOut = new Set(items.map((x) => x.book)).size;
  console.log(`共取到想法 ${items.length} 条，涉及 ${booksOut} 本书，带原文摘录 ${items.filter((x) => x.abstract).length} 条`);

  let added = 0;
  let updated = 0;
  let failed = 0;

  for (const it of items) {
    const payload = {
      token: TOKEN,
      body: it.text,
      tags: '读书',
      at: it.at,
      source: 'weread',
      ref: it.ref,
      meta: {
        book: it.book,
        author: it.author,
        chapter: it.chapter,
        star: it.star,
        cover: it.cover,
        link: it.link,
        kind: it.isReview ? 'review' : 'note',
        abstract: it.abstract,
      },
    };

    if (DRY) {
      const tail = it.abstract ? `  〔原文 ${it.abstract.slice(0, 18)}…〕` : '';
      console.log(`  ${it.at.slice(0, 10)} ${it.book.slice(0, 12)} · ${it.text.slice(0, 32)}${tail}`);
      continue;
    }

    try {
      const res = await fetch(`${API}?action=memo_new`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.errno === 0 && data.data) {
        if (data.inserted) added++;
        else updated++;
      } else {
        failed++;
        console.warn(`  写入失败 #${it.ref}：${data.errmsg || res.status}`);
      }
    } catch (e) {
      failed++;
      console.warn(`  请求失败 #${it.ref}：${e.message}`);
    }
    await sleep(320);          /* 别把免费额度和限流撞坏 */
  }

  if (!DRY) console.log(`新增 ${added}，更新 ${updated}，失败 ${failed}`);

  /* ---- 对账：删掉微信读书里已经不存在的 ---- */
  if (DRY || NO_PRUNE) {
    console.log(DRY ? '（演练结束，没有写任何东西）' : '（--no-prune，跳过删除对账）');
    return;
  }
  if (broken) {
    console.warn(`有 ${broken} 本书没拉到，数据不完整，这次跳过删除对账`);
    return;
  }
  if (!alive.size) {
    console.warn('一条想法都没拉到，跳过删除对账');
    return;
  }

  try {
    const res = await fetch(`${API}?action=memo_prune`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: TOKEN, source: 'weread', refs: [...alive] }),
    });
    const data = await res.json();
    if (data.errno === 0) {
      const d = data.data || {};
      console.log(`对账完成：撤下 ${d.removed || 0} 条已删除的想法` +
        (d.books && d.books.length ? `（${d.books.slice(0, 3).join('、')}${d.books.length > 3 ? ' 等' : ''}）` : ''));
    } else {
      console.warn(`对账跳过：${data.errmsg || res.status}`);
    }
  } catch (e) {
    console.warn(`对账失败：${e.message}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
