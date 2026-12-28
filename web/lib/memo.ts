// 這次打開網站讀過的資料，換頁再回來時先拿來顯示（背後還是會重讀最新的）。
// 只放在記憶體：關掉分頁、重新整理就不見；登出時 forgetAll()，共用的電腦不會看到上一個人的資料。
const kept = new Map<string, unknown>();

export const remember = (key: string, value: unknown) => { kept.set(key, value); };
export const recall = <T>(key: string): T | null => (kept.get(key) as T | undefined) ?? null;
export const forgetAll = () => { kept.clear(); };
