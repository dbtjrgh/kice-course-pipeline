// 공개본용으로 새로 씀 (원본 net-fail-fake.mjs 는 fetch 만 바꿨는데, 공개본 점검기 중에는 fetch 를 안 부르는 것이 있어 시작하자마자 끝나게 함)
// 시험 전용: net-retry.ts 가 CP_FAKE_NETFAIL 일 때만 하위 도구에 --import 로 붙인다. 평소에는 붙지 않음.
//   하위 도구가 진짜 꼴의 「TypeError: fetch failed (cause ECONNRESET)」 를 내고 끝 코드 1 로 끝난 것처럼 흉내 낸다.
globalThis.fetch = async () => {
  throw new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', errno: -4077, syscall: 'read' }) });
};
console.error('TypeError: fetch failed — cause: read ECONNRESET (시험용 가짜 네트워크 실패)');
process.exit(1);
