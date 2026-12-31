// 귀가 계산(고속버스·열차·지하철). 시각은 모두 "공연일 0시부터 센 분"(1440 이상은 다음 날).
// 앞으로 계산(fwd)과 거꾸로 계산(leaveBy)은 같은 함수(fwd)를 쓴다. 그래서 거꾸로 구한 시각에 나서면 앞으로 계산해도 그 차를 탄다.
(function (g) {
  const EXIT = { small: 10, mid: 20, arena: 30 };  // 사용자가 정한 추정값. 아레나는 화면에 25~30분으로 보이고 계산은 30분
  const BOARD = 5;      // 차 출발 5분 전까지 터미널·역에 도착해야 탈 수 있다
  const EASY = 20;      // 추천 편은 터미널에 20분 이상 일찍 도착
  const WINDOW = 480;   // 거꾸로 계산은 차 출발 전 480분 안에서만 찾는다(공연장 이동은 이보다 짧음)
  // 출발지 이름 → 귀가 허브 키(ROUTES.hubs 키). 고속버스 출발지와 역 이름
  const HUB = { "서울경부": "강남", "센트럴시티(서울)": "강남", "동서울": "동서울", "서울남부": "서울남부", "고양백석": "고양백석",
    "수원": "수원터미널", "인천": "인천", "안산": "안산", "성남(분당)": "성남분당", "용인": "용인",
    "서울역": "서울역", "용산역": "용산역", "영등포역": "영등포역", "수서역": "수서역", "청량리역": "청량리역",
    "상봉역": "상봉역", "광명역": "광명역", "수원역": "수원역", "동탄역": "동탄역" };
  // 갈아타지 않고 전철로 바로 가는 수도권 밖 도시: [노선, 내리는 역, 타는 역들]. 시각은 subway.js(17시 이후, 완행만). 구간을 바꾸면 subway-build.js도 바꾼다
  const LINE1 = ["청량리", "서울", "용산", "영등포", "수원"];
  const METRO = { "강원 춘천": ["경춘선", "춘천", ["청량리", "상봉"]], "충남 천안": ["1호선", "천안", LINE1], "충남 아산": ["1호선", "온양온천", LINE1] };
  // 공휴일(지하철 일·공휴일 시각표를 쓰고, 결과에 버스·열차 시각 확인 안내를 붙인다).
  // 출처: 한국천문연구원 2027년 달력 자료(astro.kasi.re.kr/kor/life/post/calendarData?year=2027, 2026-12-31 확인). 해가 바뀌면 목록과 HOLIDAYS_TO, FEAST를 늘린다
  const HOLIDAYS_TO = "2027-12-31";
  const HOLIDAYS = new Set(["2026-12-25", "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13",
    "2027-06-06", "2027-07-17", "2027-07-19", "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27"]);

  // 막차를 계산하는 마지막 날 = 고속버스 시간표의 마지막 날 + 6주. 뒤 날짜는 공연 정보만 보인다. 새 시간표를 받으면 저절로 늦춰진다
  // 명절 연휴는 버스·열차가 평소 시간표와 달라 계산하지 않는다
  const AHEAD = 42, FEAST = new Set(["2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-09-14", "2027-09-15", "2027-09-16"]);
  const calcTo = TT => new Date(Date.parse(TT.to + "T00:00:00Z") + AHEAD * 864e5).toISOString().slice(0, 10);
  const canCalc = (date, TT) => date <= calcTo(TT) && !FEAST.has(date);

  // 객석 수로 퇴장 시간(분)을 정한다. 객석 null(모름)은 여유 있게 대형으로 본다. mins는 계산값, text는 화면 표시
  function exitOf(seats) {
    if (seats != null && seats < 3000) return { mins: EXIT.small, text: "10분", label: "소형 공연장" };
    if (seats != null && seats >= 10000) return { mins: EXIT.arena, text: "25~30분", label: "아레나·스타디움급" };
    return { mins: EXIT.mid, text: "20분", label: seats == null ? "객석 수를 모르는 공연장" : "대형 공연장" };
  }
  const hubOf = from => { const h = HUB[from]; if (!h) throw new Error("모르는 출발지: " + from); return h; };
  // 0 평일, 1 토요일(지하철은 휴일 시각표 기준), 2 일요일·공휴일
  function dayKind(date) {
    const [y, m, d] = date.split("-").map(Number), w = new Date(y, m - 1, d).getDay();
    if (HOLIDAYS.has(date) || w === 0) return 2;
    return w === 6 ? 1 : 0;
  }
  // 공연장 하나의 계산 맥락: 허브별 경로(routes), 지하철 자료(sub), 요일 종류(kind)
  const ctxOf = (ROUTES, SUB, venueId, date) => ({ routes: (ROUTES.venues && ROUTES.venues[venueId]) || {}, sub: SUB, kind: dayKind(date) });
  // list는 출발 분 오름차순. t 이후 첫 열차 번호(없으면 -1)
  function firstFrom(list, t) {
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][0] < t) lo = mid + 1; else hi = mid; }
    return lo < list.length ? lo : -1;
  }
  // 문을 나선 시각 D에서 허브까지 단계별로 간다. 지하철은 도착 뒤 떠나는 열차 중 가장 빨리 도착하는 열차.
  // 시각표로 확인되지 않은 지하철 구간은 갈 수 없음(unknown). 반환: null(경로 없음), {dead:true, unknown:bool}(갈 수 없음), {arr, steps}
  function fwd(ctx, hub, D) {
    const r = ctx.routes[hub]; if (!r) return null;
    let t = D; const steps = [];
    for (const s of r.steps) {
      const k = s[0];
      if (k === "walk" || k === "transfer") { steps.push({ k, min: s[1], name: s[2] }); t += s[1]; }
      else if (k === "bus_taxi") { steps.push({ k, min: s[1], name: s[2], taxi: s[3] }); t += s[1]; }  // 시간은 버스분(택시분은 표시용)
      else if (k === "sub") {
        const [, line, a, b, , mins, dir] = s, key = line + "|" + a + "|" + b, idx = ctx.sub.segs[key] ? ctx.sub.segs[key][ctx.kind] : -1;
        const st = ctx.sub.status[key], usable = idx >= 0 && st && st[ctx.kind] === "list";
        if (!usable) return { dead: true, unknown: true, steps };
        // shortcut: 도착 뒤 출발하는 열차 중 가장 빨리 도착하는 열차(같으면 먼저 떠나는 열차). 첫 열차만 고르면 문 시각이 늦어질 때 도착이 늦어지는 경우가 생겨 앞·뒤 계산이 어긋남
        const L = ctx.sub.lists[idx], i = firstFrom(L, t);
        if (i < 0) return { dead: true, unknown: false, steps };
        let best = L[i];
        for (let j = i + 1; j < L.length && L[j][0] < best[2]; j++) if (L[j][2] < best[2]) best = L[j];
        const [dep, term, arr] = best;
        steps.push({ k, line, from: a, to: b, dir, dep, arr, terms: ctx.sub.terms[term], at: t });
        t = arr;
      }
    }
    return { arr: t, steps, dead: false };
  }
  // 차 v를 문 나선 D에 탈 수 있는가: 허브 도착 ≤ 출발 − BOARD
  function reach(ctx, v, D) { const f = fwd(ctx, v.hub, D); return f && !f.dead && f.arr <= v.dep - BOARD ? f : null; }
  // 거꾸로: 이 차를 탈 수 있는 가장 늦은 문 나선 시각(없으면 null)
  function leaveBy(ctx, v) {
    const hi = v.dep - BOARD;
    for (let D = hi; D >= hi - WINDOW; D--) if (reach(ctx, v, D)) return D;
    return null;
  }
  // 화면용 단계: D에 나서서 v를 타는 경로. 탈 수 없으면 null
  function chain(ctx, v, D) {
    const f = reach(ctx, v, D); if (!f) return null;
    return { door: D, arr: f.arr, steps: f.steps, dep: v.dep, mins: v.mins, from: v.from, to: v.to, cls: v.cls, fare: v.fare, train: v.train, hub: v.hub };
  }
  // 문 나선 시각 = 종료 + 퇴장. 결과: ok(지금 탈 수 있는 차), last(막차), best(추천), endBy(이 시각까지 끝나야 막차)
  function plan(city, end, exit, ctx) {
    const door = end + exit;
    // 고속버스 출발지는 모르면 오류. 열차 출발역은 모르면 그 열차만 뺀다(열차 자료 추가 대비)
    const vs = [];
    for (const b of city.buses) { if (!HUB[b.from] && b.train) continue; vs.push({ ...b, hub: hubOf(b.from) }); }
    let deadAtDoor = false, unknownHub = 0;   // deadAtDoor: 지하철 끊김. unknownHub: 시각표로 확인 안 된 지하철이라 갈 수 없는 차 수
    const ok = [];
    for (const v of vs) {
      v.leave = leaveBy(ctx, v);
      const f = reach(ctx, v, door);
      if (f) { v.arr = f.arr; ok.push(v); }
      else { const d = fwd(ctx, v.hub, door); if (d && d.dead) { if (d.unknown) unknownHub++; else deadAtDoor = true; } }
    }
    for (const v of ok) if (v.leave == null) v.leave = door;   // 앞 계산에서 탈 수 있으면 leaveBy는 door 이상
    // 추천: 터미널에 20분 이상 일찍 도착하는 차 중 도착이 가장 빠른 차(같으면 더 늦게 떠나는 차). 없으면 탈 수 있는 차 중에서
    const slack = ok.filter(v => v.dep - v.arr >= EASY), pool = slack.length ? slack : ok;
    // 같은 곳에서 같은 시각에 떠나면 그날 차가 가장 많이 가는 터미널(중심 터미널) 차로 안내한다. 강릉 23:00: 가톨릭관동대가 아니라 강릉터미널
    const nTo = {}; for (const v of vs) nTo[v.to] = (nTo[v.to] || 0) + 1;
    const main = v => v && lv.filter(w => w.dep === v.dep && w.from === v.from && w.train === v.train && w.leave === v.leave).reduce((a, b) => (nTo[b.to] > nTo[a.to] ? b : a), v);
    const lv = vs.filter(v => v.leave != null);
    let best = pool.reduce((a, b) => (!a || b.dep + b.mins < a.dep + a.mins || (b.dep + b.mins === a.dep + a.mins && b.dep > a.dep) ? b : a), null);
    const last = main(ok.reduce((a, b) => (!a || b.leave >= a.leave ? b : a), null));
    if (best && best.dep === last.dep && best.from === last.from && best.train === last.train) best = last;   // 막차와 같은 시각이면 중심 터미널로 맞춘다. 다른 차는 가장 빨리 도착하는 곳 그대로
    const endCar = main(lv.reduce((a, b) => (!a || b.leave >= a.leave ? b : a), null));   // 일찍 나오면 탈 수 있는 가장 늦은 차
    return {
      door, ok, last, best,
      leaveBy: last ? last.leave : null,         // 막차를 타려면 늦어도 이 시각에 문을 나서야 함
      bestBy: best ? best.leave : null,          // 추천 차를 타려면 늦어도 이 시각에 문을 나서야 함
      endBy: endCar ? endCar.leave - exit : null, endCar,   // 막차 기준으로 이 시각까지 공연이 끝나야 함
      lastDep: vs.length ? Math.max(...vs.map(v => v.dep)) : null,         // 이 날 가장 늦은 출발
      deadAtDoor, unknownHub, count: vs.length, first: city.first,
    };
  }
  function metroOn(key, date, SUB) {
    if (!METRO[key] || !SUB) return [];
    const [line, to, froms] = METRO[key], kind = dayKind(date);
    return froms.flatMap(a => { const i = (SUB.segs[`${line}|${a}|${to}`] || [])[kind]; return i >= 0 ? SUB.lists[i].map(([dep, , arr]) => ({ dep, mins: arr - dep, cls: line, fare: null, from: a + "역", to: to + "역", train: true, metro: true })) : []; });
  }
  // 장소(PLACES.list 항목)의 날짜별 차. SUB를 주면 전철 직행도 넣는다. mode: "rec"(고속버스+열차), "bus", "train". TR이 없으면 열차 없음
  const cityOn = (place, date, TT, TR, mode = "rec", SUB = null) => {
    const [y, m, d] = date.split("-").map(Number), w = new Date(y, m - 1, d).getDay();
    const day = (TT.days[place.key] || [])[w] || { buses: [], first: null };
    const tday = TR && TR.days && (TR.days[place.key] || [])[w] || null;
    const useBus = mode !== "train", useTrain = mode !== "bus" && !!tday;
    const sday = useBus && TT.suburb && (TT.suburb.days[place.key] || [])[w] || { buses: [], first: null };   // 시외버스
    const buses = useBus ? day.buses.concat(sday.buses).map(b => ({ ...b, train: false })) : [];
    const trains = useTrain ? tday.trains.map(t => ({ ...t, train: true })) : [];
    if (mode !== "bus") trains.push(...metroOn(place.key, date, SUB));
    const firsts = [useBus && day.first, sday.first, useTrain && tday.first].filter(Boolean).sort((a, b) => a.dep - b.dep);
    return { ...place, buses: buses.concat(trains).sort((a, b) => a.dep - b.dep), first: firsts[0] || null };
  };
  const clock = m => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const api = { HUB, EXIT, BOARD, EASY, exitOf, hubOf, dayKind, isHoliday: date => HOLIDAYS.has(date), isFeast: date => FEAST.has(date), HOLIDAYS_TO, calcTo, canCalc, ctxOf, fwd, leaveBy, chain, plan, cityOn, clock };
  if (typeof module !== "undefined") module.exports = api; else g.Logic = api;
})(this);
