// Firefox가 WSL 폴더를 직접 열지 못할 때 확장 파일을 Windows 폴더로 복사한다.
// 사용법: npm run extension:export -- /mnt/c/Users/<이름>/TripPlanner-extension
import fs from "node:fs";
import path from "node:path";

const dest = process.argv[2];
if (!dest) {
  console.error("복사할 폴더를 지정하세요. 예: npm run extension:export -- /mnt/c/Users/me/TripPlanner-extension");
  process.exit(1);
}
const src = path.join(import.meta.dirname, "..", "extension");
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });
console.log(`복사 완료: ${src} → ${dest}`);
console.log("Firefox about:debugging#/runtime/this-firefox → '임시 부가 기능 로드…' → 이 폴더의 manifest.json 선택");
