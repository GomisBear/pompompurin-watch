// 호텔 뉴 오타니 하카타 폼폼푸린 콜라보 객실(1~2월 플랜 15081384)
// 2027-02-20(토) 체크인 1박 예약 가능 여부를 확인해 status.json에 기록한다.
// 읽기 전용: 페이지를 열어 글자만 읽고, 예약 버튼은 누르지 않는다.
import { chromium } from 'playwright';
import fs from 'node:fs';

const CHECK_URL =
  'https://bw3.pages.dev/booking/result?code=e0cfac7025c95be45ea8a0e67f5eedd2' +
  '&adults=1&room_count=1&checkin=2027/02/20&checkout=2027/02/21&type=rooms' +
  '&order=recommended&is_including_occupied=true&is_day_use=false' +
  '&hotel_plan_codes=15081384&uri=https://concierge.tripla.ai/book';

const ROOM_NAMES = ['ポムポムプリンがいっぱいルーム', 'かわいいを発明！ラボルーム'];

function kstNow() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' KST';
}

let prev = {};
try { prev = JSON.parse(fs.readFileSync('status.json', 'utf8')); } catch {}

let status = 'error';
let detail = '';
let rooms = [];

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  await page.goto(CHECK_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // 객실명 또는 '빈방 없음' 문구가 나올 때까지 기다린다.
  await page.waitForFunction(
    (names) => {
      const t = document.querySelector('main')?.innerText || '';
      return names.some((n) => t.includes(n)) || t.includes('空室が見つかりませんでした');
    },
    ROOM_NAMES,
    { timeout: 45000 }
  );
  await page.waitForTimeout(3000);
  const text = await page.$eval('main', (m) => m.innerText);

  if (text.includes('空室が見つかりませんでした')) {
    status = 'none';
    detail = '空室が見つかりませんでした';
  } else {
    // 객실명이 나온 위치부터 다음 객실명 전까지를 한 객실 구간으로 본다.
    const found = ROOM_NAMES.map((n) => ({ n, i: text.indexOf(n) }))
      .filter((r) => r.i >= 0)
      .sort((a, b) => a.i - b.i);
    rooms = found.map((r, k) => {
      const end = k + 1 < found.length ? found[k + 1].i : text.length;
      const block = text.slice(r.i, end);
      const blocked = block.includes('予約不可');
      const price = (block.match(/[¥￥₩$]\s?[\d,]+/) || [''])[0];
      return { name: r.n, bookable: !blocked, price };
    });
    if (rooms.length === 0) {
      status = 'error';
      detail = 'room names not found';
    } else if (rooms.some((r) => r.bookable)) {
      status = 'available';
    } else {
      status = 'none';
    }
  }
} catch (e) {
  status = 'error';
  detail = String(e).slice(0, 300);
} finally {
  await browser.close();
}

const out = {
  status,
  checked_at: kstNow(),
  checked_at_epoch: Math.floor(Date.now() / 1000),
  rooms,
  detail,
  consecutive_errors: status === 'error' ? (prev.consecutive_errors || 0) + 1 : 0,
};
// 운영 점검용: 최근 확인 기록 36개(약 3일치)를 남긴다.
out.history = [`${out.checked_at.slice(0, 16)} ${status}`, ...(prev.history || [])].slice(0, 36);
fs.writeFileSync('status.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
fs.appendFileSync(process.env.GITHUB_OUTPUT || '/dev/null', `status=${status}\n`);
