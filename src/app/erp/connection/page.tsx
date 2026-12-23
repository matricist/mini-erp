import { Fragment } from "react";
import { database } from "../../../db/client.ts";
import { loadConnection, unknownTags } from "../../../db/erp.ts";
import { P2_CODES } from "../../../lib/erp/codes.ts";
import { PRESETS } from "../../../lib/erp/presets.ts";
import { SHEETS } from "../../../lib/erp/spec.ts";
import { saveConnection } from "../../erp-actions.ts";
import { ActionForm } from "../../forms.tsx";
import { Head } from "../../ui.tsx";
import { Tags } from "../tags.tsx";

const SPARE = 3, codes = P2_CODES.map(({ code, name }) => ({ code, name }));

/** Where a company says what it calls the columns and the tags of the interface. */
export default async function Names() {
  const db = await database(), [c, unknown] = [await loadConnection(db), await unknownTags(db)], preset = c.preset ? PRESETS[c.preset] : undefined;
  const tags: [value: string, code: string, lines?: number][] = [...unknown.map((u): [string, string, number] => [u.value, "", u.lines]), ...Object.entries(c.tags), ...Array.from({ length: SPARE }, (): [string, string] => ["", ""])];
  return (
    <>
      <Head title="이름 연결">회사가 쓰는 열 이름과 태그 값을 인터페이스의 것에 연결합니다. ERP를 인터페이스에 맞춰 고치지 않아도 됩니다. 인터페이스 이름을 그대로 쓰면 비워 두세요.</Head>
      <ActionForm action={saveConnection} submit="저장" className="stack">
        <Fragment key={JSON.stringify([c, unknown])}>
        <section>
          <h2>태그 값 {unknown.length > 0 && <span className="count">{unknown.length}</span>}</h2>
          <p className="soft">회사가 이미 쓰는 값이 있으면 어느 태그인지 고릅니다. 한 값이 태그 둘을 뜻해도 됩니다. 저장하면 이미 가져온 줄에도 적용하고, 회계가 화면에서 직접 고른 태그는 바꾸지 않습니다. 지우려면 값을 비웁니다.</p>
          <div className="scroll"><table>
            <thead><tr><th>회사의 값</th><th>필라2 태그</th><th /></tr></thead>
            <tbody>{tags.map(([value, code, lines], i) => (
              <tr key={i}><td><input name={`value.${i}`} aria-label={`회사의 값 ${i + 1}`} defaultValue={value} maxLength={60} /></td>
                <td style={{ minWidth: 260 }}><Tags name={`tag.${i}`} label={`필라2 태그 ${i + 1}`} value={code} codes={codes} none={lines ? "나중에" : "선택"} /></td>
                <td className="small" style={{ color: "var(--warn)" }}>{lines && `연결하지 않은 값, ${lines}줄`}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
        <section>
          <h2>열 이름</h2>
          <label className="field">기본으로 읽을 이름<select name="preset" defaultValue={c.preset ?? ""}><option value="">인터페이스 이름</option>{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select><span className="small">예시를 골라도 인터페이스 이름은 함께 읽습니다.</span></label>
          {SHEETS.map((s) => (
            <details key={s.kind} open={s.kind === "balances" || Object.keys(c.columns[s.kind] ?? {}).length > 0} style={{ marginTop: 12 }}><summary>{s.name}</summary><div className="scroll"><table>
              <thead><tr><th>인터페이스</th><th>이름</th>{preset && <th>{preset.name}</th>}<th>회사의 열 이름</th></tr></thead>
              <tbody>{s.columns.map((x) => <tr key={x.key}><td><code>{x.field}</code></td><td className="name">{x.label}{x.required && " (필수)"}</td>{preset && <td>{preset.columns[s.kind][x.key]?.names.join(", ")}</td>}
                <td><input name={`column.${s.kind}.${x.key}`} aria-label={`${s.name} ${x.label}`} defaultValue={c.columns[s.kind]?.[x.key] ?? ""} maxLength={80} /></td></tr>)}</tbody>
            </table></div></details>
          ))}
        </section>
        </Fragment>
      </ActionForm>
    </>
  );
}
