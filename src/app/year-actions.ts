"use server";
import { cookies } from "next/headers";
import { database } from "../db/client.ts";
import * as books from "../db/years.ts";
import { change, type FormState, number } from "./change.ts";
import { YEAR_COOKIE, years } from "./data.ts";

export async function selectYear(year: number) {
  if ((await years()).some((y) => y.year === year)) (await cookies()).set(YEAR_COOKIE, String(year), { sameSite: "lax", httpOnly: true, path: "/" });
}
export async function openNextYear(): Promise<FormState> {
  return change(async () => {
    const year = await books.openNextYear(await database());
    await selectYear(year);
    return `${year}년을 열었습니다.`;
  });
}
export async function closeYear(_: FormState, f: FormData) {
  return change(async () => {
    const year = number(f, "year", "연도");
    await books.closeYear(await database(), year);
    return `${year}년을 마감했습니다.`;
  });
}
export async function reopenYear(_: FormState, f: FormData) {
  return change(async () => {
    const year = number(f, "year", "연도");
    await books.reopenYear(await database(), year);
    return `${year}년 마감을 취소했습니다.`;
  });
}
