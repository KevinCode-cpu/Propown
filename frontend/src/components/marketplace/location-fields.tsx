import { districtsFor, states } from "@/services/locations";

export function LocationFields({ id, state, district, onChange, optional = false }: {
  id: string;
  state: string;
  district: string;
  onChange: (state: string, district: string) => void;
  optional?: boolean;
}) {
  const districts = districtsFor(state);
  const custom = district !== "" && !districts.includes(district);
  return <>
    <div className="form-field">
      <label htmlFor={`${id}-state`}>State / Union territory</label>
      <select id={`${id}-state`} value={state} required={!optional}
        onChange={(event) => onChange(event.target.value, "")}>
        <option value="">{optional ? "All states & union territories" : "Select state / union territory"}</option>
        {states.map((name) => <option key={name}>{name}</option>)}
      </select>
    </div>
    <div className="form-field">
      <label htmlFor={`${id}-district`}>District</label>
      <select id={`${id}-district`} value={custom ? "__other" : district} disabled={!state} required={!optional}
        onChange={(event) => onChange(state, event.target.value === "__other" ? " " : event.target.value)}>
        <option value="">{optional ? "All districts" : "Select district"}</option>
        {districts.map((name) => <option key={name}>{name}</option>)}
        <option value="__other">Other / newly created district</option>
      </select>
      {custom && <input className="mt-2" aria-label="Other district name" required={!optional}
        value={district.trim()} placeholder="Enter district name"
        onChange={(event) => onChange(state, event.target.value || " ")} />}
    </div>
  </>;
}