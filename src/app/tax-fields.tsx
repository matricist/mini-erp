import { INDUSTRIES, type IndustryKey, REGIMES, type Regime } from "../lib/tax/profile.ts";

export const RegimeField = ({ value = "general" }: { value?: Regime }) => (
  <label className="field">부가가치세 과세 유형<select name="regime" defaultValue={value}>{Object.entries(REGIMES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
);
export const IndustryField = ({ value = "" }: { value?: IndustryKey | "" }) => (
  <label className="field">업종<select name="industry" required defaultValue={value}><option value="">선택</option>{Object.entries(INDUSTRIES).map(([k, i]) => <option key={k} value={k}>{i.name}</option>)}</select></label>
);
