import rows from "../data/ubigeo.json";

export interface UbigeoEntry { code: string; department: string; province: string; district: string }

export const UBIGEO = rows as UbigeoEntry[];
export const findUbigeo = (code: string) => UBIGEO.find(entry => entry.code === code);
