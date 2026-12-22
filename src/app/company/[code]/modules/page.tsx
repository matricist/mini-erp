import { AREAS, MODULES, modulesFor } from "../../../../lib/events/types.ts";
import { saveModules } from "../../../actions.ts";
import { company, modulesOf } from "../../../data.ts";
import { ActionForm } from "../../../forms.tsx";
import { Head } from "../../../ui.tsx";

export default async function Modules({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params), on = await modulesOf(c.id);
  return (
    <>
      <Head title="모듈 관리">{c.name}에서 쓸 모듈만 켭니다. 꺼도 그동안의 거래와 전표는 남고, 입력 화면만 숨깁니다. 전표, 시산표, 별도재무제표는 항상 켜져 있습니다.</Head>
      <ActionForm action={saveModules} submit="모듈 저장" className="stack">
        <input type="hidden" name="entity" value={c.id} />
        {AREAS.map((area) => (
          <fieldset className="card" key={area}>
            <legend>{area}</legend>
            {modulesFor(c.legalForm).filter((k) => MODULES[k].area === area).map((k) => (
              <label className="switch" key={k}><input type="checkbox" name="module" value={k} defaultChecked={on.includes(k)} /><b>{MODULES[k].name}</b> <span className="soft">{MODULES[k].note}</span></label>
            ))}
          </fieldset>
        ))}
      </ActionForm>
    </>
  );
}
