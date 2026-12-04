#!/usr/bin/env node
/* 微信读书 → 随笔
 * ---------------------------------------------------------------------------
 * 只同步「想法 / 点评」，不同步划线原文 —— 划线是原书内容，想法才是自己写的。
 *
 * 取数走官网的 Agent API（Bearer key 绑定账号，不用抓 cookie）：
 *   /user/notebooks     哪些书有想法 + 书名作者封面
 *   /review/list/mine   每本书里的想法正文、时间、章节、星级
 *
 * 写入走博客自己的 Function（?action=memo_new），带 source=weread、ref=想法 id，
 * 靠库里的 (source, ref) 唯一索引去重，所以这个脚本可以放心地反复跑。
 *
 * 用法：
 *   node tools/sync-weread.mjs --dry     只看会写什么，不落库
 *   node tools/sync-weread.mjs           真写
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

/* 单本书的个人想法（含章节点评与整本书评，不含划线原文） */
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

async function main() {
  console.log(`== 微信读书 → 随笔${DRY ? '（演练，不写库）' : ''}`);

  const books = await listBooks();
  const withNotes = books.filter((b) => Number(b.reviewCount) > 0);
  console.log(`有笔记的书 ${books.length} 本，其中有想法的 ${withNotes.length} 本`);

  const items = [];
  for (const b of withNotes) {
    const id = b.book.bookId;
    let rows = [];
    try {
      rows = await listReviews(id);
    } catch (e) {
      console.warn(`  跳过 ${b.book.title}：${e.message}`);
      continue;
    }
    for (const r of rows) {
      const rv = r.review || {};
      const text = String(rv.content || '').trim();
      if (!text) continue;                     /* 只有划线没有想法的，不要 */
      if (rv.isPrivate) continue;              /* 自己设了私密的不外发 */
      items.push({
        ref: rv.reviewId || r.reviewId,
        text,
        at: iso(rv.createTime),
        book: b.book.title || '',
        author: b.book.author || '',
        cover: b.book.cover || '',
        link: b.book.deepLink || b.book.readerLink || '',
        chapter: rv.chapterName || '',
        star: typeof rv.star === 'number' && rv.star >= 0 ? Math.round(rv.star / 20) : null,
        isReview: rv.isFinish === 1,
      });
    }
    await sleep(250);
  }

  items.sort((a, b) => (a.at < b.at ? -1 : 1));
  console.log(`共取到想法 ${items.length} 条`);

  let added = 0;
  let dup = 0;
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
      },
    };

    if (DRY) {
      console.log(`  ${it.at.slice(0, 10)} ${it.book.slice(0, 12)} · ${it.text.slice(0, 36)}`);
      continue;
    }

    try {
      const res = await fetch(`${API}?action=memo_new`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.skipped) dup++;
      else if (data.errno === 0 && data.data) added++;
      else {
        failed++;
        console.warn(`  写入失败 #${it.ref}：${data.errmsg || res.status}`);
      }
    } catch (e) {
      failed++;
      console.warn(`  请求失败 #${it.ref}：${e.message}`);
    }
    await sleep(320);          /* 别把免费额度和限流撞坏 */
  }

  if (!DRY) console.log(`新增 ${added}，已存在跳过 ${dup}，失败 ${failed}`);
  else console.log('（演练结束，没有写任何东西）');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
