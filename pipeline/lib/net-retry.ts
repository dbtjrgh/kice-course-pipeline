// 원본: 사내 저장소 remake_site/server/scripts/lib/net-retry.ts (공개본에 맞게 줄임)
// 네트워크 한 번 끊김 다시 하기
//   finish 가 하위 점검을 부를 때 로컬 서버 요청이 `TypeError: fetch failed … ECONNRESET` 로 한 번 끊기면,
//   예전에는 그것이 「내용 멈춤」처럼 찍혔다(바로 따로 돌리면 통과). 일시 장애가 진짜 멈춤처럼 보이지 않게 한다.
//
//   netRetrySpawn(spawnSync) — make.ts 가 하위 점검을 부를 때 쓰는 spawnSync 대신. 읽기만 하는 점검 도구(CHECKS)의 출력에
//     fetch failed·ECONNRESET·ETIMEDOUT·socket hang up·0xC0000142 가 있고 실패(끝 코드 ≠ 0 또는 "ok":false)면 그 단계만 10초 뒤 2번까지 다시.
//     그래도 안 되면 「네트워크 실패(점검 못 함)」 한 줄을 찍고 끝=1(내용 멈춤 문구로 찍지 않음). 쓰기 도구는 다시 하지 않음.
//     spawnSync 자체의 timeout(r.error ETIMEDOUT — 시간 제한에 걸린 점검)은 다시 하지 않음.
//   fetchRetry(url, init) — 읽기만 하는 fetch 를 연결 오류면 10초 뒤 2번까지 다시. HTTP 응답(429 포함)은 그대로 돌려줌.
//
//   시험(정답 아는 확인): CP_FAKE_NETFAIL=1 → 그 단계(CP_FAKE_NETFAIL_STEP, 기본 nar-josa-check) 첫 번째만 하위 도구를
//     진짜 꼴의 「fetch failed … ECONNRESET」로 끝나게 함(net-fail-fake.mjs) → 다시 해서 통과해야 함. =always → 매번 → 「네트워크 실패」 끝=1.
//     fetchRetry 도 같은 값이면 첫 요청(always 면 모두)을 실패시킴. 기다림은 CP_NET_RETRY_WAIT_MS 로 줄여 시험.
import type { SpawnSyncReturns } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

export const NET_FAIL_RE = /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|0xC0000142/i;
const WIN_DLL_INIT = new Set([3221225794, -1073741502]); // 0xC0000142(STATUS_DLL_INIT_FAILED — 창 많이 띄울 때 node 가 못 뜸)
const TRIES = 3;
const WAIT_MS = Number(process.env.CP_NET_RETRY_WAIT_MS ?? 10_000);
// 0xC0000142 는 네트워크가 아니라 PC 에 프로세스·창이 많아 node 가 못 뜬 것(일꾼 여럿·브라우저·압축이 겹칠 때) — 더 오래 기다리고 더 여러 번
const DLL_TRIES = 6;
const DLL_WAIT_MS = Number(process.env.CP_DLL_RETRY_WAIT_MS ?? 45_000);
const isDll = (why: string) => why.includes('0xC0000142');
// 다시 해도 되는(읽기만 하는) 점검 도구
const CHECKS = /(nar-josa-check|sound-stt-check|text-mark-check|wrap-check|wrong-dim-check|click-smoke|preview-check|solve-walk|fig-pixel-check)\.(m?ts|mjs|cjs|js)$/;
const FAKE = process.env.CP_FAKE_NETFAIL ?? '';
const FAKE_STEP = process.env.CP_FAKE_NETFAIL_STEP || 'nar-josa-check';
const FAKE_URL = pathToFileURL(path.join(import.meta.dirname, 'net-fail-fake.mjs')).href;

function sleep(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
/** 점검 도구 이름(다시 할 것이 아니면 '') */
function checkName(args: readonly string[]): string {
  const f = args.find((a) => /\.(m?ts|mjs|cjs|js)$/.test(a) && !a.startsWith('file:'));
  if (!f) return '';
  const base = path.basename(f);
  return CHECKS.test(base) ? base : '';
}
/** 일시 네트워크 실패면 그 증거 한 줄(아니면 '') */
export function netFailOf(r: SpawnSyncReturns<string | Buffer>): string {
  if (r.status != null && WIN_DLL_INIT.has(r.status)) return `끝 코드 0xC0000142`;
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const failed = r.status !== 0 || /"ok"\s*:\s*false/.test(out);
  if (!failed) return '';
  const m = NET_FAIL_RE.exec(out);
  return m ? m[0] : '';
}

type Spawn = (cmd: string, args?: readonly string[], opts?: any) => SpawnSyncReturns<any>;
/** spawnSync 를 감싼 것 — 같은 꼴로 부름 */
export function netRetrySpawn(raw: Spawn): Spawn {
  let fakeDone = false;
  return function spawnSync(cmd: string, args: readonly string[] = [], opts?: any) {
    const name = cmd === process.execPath ? checkName(args) : '';
    if (!name) return raw(cmd, args, opts);
    const fakeHere = !!FAKE && name.startsWith(FAKE_STEP) && !fakeDone;
    let r: SpawnSyncReturns<any> | undefined;
    let why = '';
    let tries = TRIES;
    for (let i = 1; i <= tries; i++) {
      const fake = fakeHere && (FAKE === 'always' || i === 1);
      r = raw(cmd, fake ? ['--import', FAKE_URL, ...args] : args, opts);
      why = netFailOf(r);
      if (!why) {
        if (i > 1) console.log(`  ↻ ${name} — 실패 뒤 ${i}번째에 됨`);
        break;
      }
      if (isDll(why)) tries = Math.max(tries, DLL_TRIES);
      if (i < tries) {
        const w = isDll(why) ? DLL_WAIT_MS : WAIT_MS;
        console.log(`  ↻ ${name} — ${isDll(why) ? 'PC 바쁨(프로세스 못 뜸, 네트워크 아님)' : '네트워크 실패'}(${why}), ${w / 1000}초 뒤 다시(${i + 1}/${tries})`);
        sleep(w);
      }
    }
    if (fakeHere) fakeDone = true;
    if (why) {
      if (isDll(why)) console.log(`  !! 마무리 멈춤(PC 바쁨 — 점검 도구가 ${tries}번 모두 못 뜸, 네트워크·내용 문제 아님): ${name}. 도는 일·브라우저 창이 줄면 finish 를 다시`);
      else console.log(`  !! 마무리 멈춤(네트워크 실패 — 점검 못 함, 내용 멈춤 아님): ${name} 가 ${tries}번 모두 ${why}. 미리보기 서버·인터넷을 확인하고 finish 를 다시`);
      process.exit(1);
    }
    return r!;
  };
}

/** 연결 오류(응답 없음)면 10초 뒤 2번까지 다시 — 읽기 요청에만. HTTP 응답(429·4xx·5xx)은 그대로 돌려줌 */
let fetchFakeN = 0;
export async function fetchRetry(url: string, init?: RequestInit): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      if (FAKE && (FAKE === 'always' || fetchFakeN++ === 0)) throw new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
      return await fetch(url, init);
    } catch (e: any) {
      const why = `${e?.message ?? e} ${e?.cause?.code ?? e?.cause?.message ?? ''}`;
      if (i >= TRIES || !NET_FAIL_RE.test(why)) {
        if (NET_FAIL_RE.test(why)) throw new Error(`네트워크 실패(${TRIES}번 모두 ${why.trim()}) — ${url.split('?')[0]}`, { cause: e });
        throw e;
      }
      console.error(`  ↻ 네트워크 실패(${why.trim()}), ${WAIT_MS / 1000}초 뒤 다시(${i + 1}/${TRIES}) — ${url.split('?')[0]}`);
      await new Promise((r) => setTimeout(r, WAIT_MS));
    }
  }
}
