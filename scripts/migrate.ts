/** Creates the tables in DATABASE_URL. `--sample` also loads the sample group into an empty database. */
import { migrate, openPostgres } from "../src/db/client.ts";
import { seedErp } from "../src/db/sample-erp.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL이 없습니다.");
const db = await openPostgres(url);
try {
  console.log("적용한 마이그레이션:", (await migrate(db)).join(", ") || "없음");
  if (process.argv.includes("--sample")) console.log((await seedErp(db)) ? "샘플 그룹을 넣었습니다." : "이미 자료가 있어 샘플을 넣지 않았습니다.");
} finally {
  await db.close();
}
