import "server-only";
import { revalidatePath } from "next/cache";

export interface FormState { error?: string; done?: string }

/** Runs a change and turns a failure into a message on the form. */
export async function change(run: () => Promise<string | void>): Promise<FormState> {
  if (process.env.DEMO_READONLY === "1") return { error: "공개 데모에서는 바꿀 수 없습니다. 내려받아 실행하면 모두 써 볼 수 있습니다." };
  try {
    const done = await run();
    revalidatePath("/", "layout");
    return { done: done ?? "저장했습니다." };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return { error: "이미 등록된 값입니다." };
    if (code === "23503") return { error: "연결된 자료가 없습니다. 회계연도와 회사를 확인해 주세요." };
    if (code === "23514") return { error: "입력한 값의 조합이 허용되지 않습니다." };
    if (code === "22003") return { error: "숫자가 너무 큽니다." };
    return { error: e instanceof Error ? e.message : "저장하지 못했습니다." };
  }
}

export const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const optional = (f: FormData, k: string) => (text(f, k) ? Number(text(f, k).replaceAll(",", "")) : null);
export const number = (f: FormData, k: string, label: string) => {
  const n = optional(f, k);
  if (n === null || !Number.isFinite(n)) throw new Error(`${label}을(를) 숫자로 입력해 주세요.`);
  return n;
};
