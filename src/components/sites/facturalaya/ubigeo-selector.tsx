"use client";

import { useEffect, useState } from "react";
import "./specialized.css";

export function UbigeoSelector({ label, fieldName, codeName, initialValue, initialCode }: { label: string; fieldName: string; codeName: string; initialValue: string; initialCode: string }) {
  const [entries, setEntries] = useState<import("@/lib/ubigeo-data").UbigeoEntry[]>([]), [manual, setManual] = useState(Boolean(initialValue && !initialCode)), [manualValue, setManualValue] = useState(initialValue);
  const [department, setDepartment] = useState<string | null>(null), [province, setProvince] = useState<string | null>(null), [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void import("@/lib/ubigeo-data").then(module => { if (active) setEntries(module.UBIGEO); });
    return () => { active = false; };
  }, []);
  const saved = entries.find(entry => entry.code === initialCode);
  const selectedDepartment = department ?? saved?.department ?? "";
  const selectedProvince = province ?? saved?.province ?? "";
  const selected = entries.find(entry => entry.code === (code ?? initialCode));
  const departments = [...new Set(entries.map(entry => entry.department))].sort((a, b) => a.localeCompare(b, "es"));
  const provinces = [...new Set(entries.filter(entry => entry.department === selectedDepartment).map(entry => entry.province))].sort((a, b) => a.localeCompare(b, "es"));
  const districts = entries.filter(entry => entry.department === selectedDepartment && entry.province === selectedProvince).sort((a, b) => a.district.localeCompare(b.district, "es"));
  const textValue = manual ? manualValue : selected ? `${selected.department} / ${selected.province} / ${selected.district}` : "";
  return <div className="field spec-ubigeo-field"><span>{label}</span>
    <div className="form-grid spec-ubigeo-grid"><label>Departamento<select aria-label={`${label}: departamento`} value={manual ? "" : selectedDepartment} disabled={manual || !entries.length} onChange={event => { setDepartment(event.target.value); setProvince(""); setCode(""); }}><option value="">Selecciona…</option>{departments.map(item => <option key={item}>{item}</option>)}</select></label><label>Provincia<select aria-label={`${label}: provincia`} value={manual ? "" : selectedProvince} disabled={manual || !selectedDepartment} onChange={event => { setProvince(event.target.value); setCode(""); }}><option value="">Selecciona…</option>{provinces.map(item => <option key={item}>{item}</option>)}</select></label><label>Distrito<select aria-label={`${label}: distrito`} value={manual ? "" : selected?.code || ""} disabled={manual || !selectedProvince} onChange={event => setCode(event.target.value)}><option value="">Selecciona…</option>{districts.map(item => <option value={item.code} key={item.code}>{item.district} · {item.code}</option>)}</select></label></div>
    {manual && <input aria-label={`${label}: texto libre`} maxLength={150} value={manualValue} onChange={event => setManualValue(event.target.value)} placeholder="Escribe departamento, provincia o distrito"/>}
    <input type="hidden" name={fieldName} value={textValue}/><input type="hidden" name={codeName} value={manual ? "" : selected?.code || ""}/>
    <button className="btn small spec-ubigeo-toggle" type="button" onClick={() => setManual(value => !value)}>{manual ? "Seleccionar del catálogo" : "Distrito fuera del catálogo / datos antiguos"}</button>
  </div>;
}
